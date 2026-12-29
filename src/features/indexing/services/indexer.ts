import type { Entry, Passage, RankedMatch } from '../../../types/index.ts'
import { openDatabase, runTransaction } from '../../../shared/lib/idb.ts'
import { isSecretFile } from './folder.ts'

export type { Entry, Passage, RankedMatch }

const INDEX_DB_NAME = 'devmeai-e5-small-q8-v1'
const INDEX_DB_VERSION = 1
const INDEX_STORE = { name: 'files', keyPath: 'path' } as const

const MAX_CHUNK_LENGTH = 700
const MIN_SPLIT_SPACE = 500
const CHUNK_OVERLAP = 100
const MAX_RANKED_RESULTS = 20

export class ReadError extends Error {
  constructor(message = 'Failed to read file') {
    super(message)
    this.name = 'ReadError'
  }
}

function accessEntry(db: IDBDatabase, path: string, entry?: Entry): Promise<Entry | undefined> {
  return runTransaction(db, INDEX_STORE.name, entry ? 'readwrite' : 'readonly', (store) => {
    const request = entry ? store.put(entry) : store.get(path)
    return () => entry ?? (request.result as Entry | undefined)
  })
}

export async function readCachedEntries(namespace: string): Promise<Entry[]> {
  const db = await openDatabase(INDEX_DB_NAME, INDEX_DB_VERSION, INDEX_STORE)
  try {
    const all = await runTransaction<Entry[]>(db, INDEX_STORE.name, 'readonly', (store) => {
      const request = store.getAll()
      return () => request.result as Entry[]
    })
    const prefix = `${namespace}/`
    const own = all.filter((item) => item.path.startsWith(prefix))
    // Записи, сохранённые до появления фильтра секретов, удаляются и моделям не попадают.
    const secret = own.filter((item) => isSecretFile(item.path.split('/').at(-1)!))
    if (secret.length) {
      await runTransaction<void>(db, INDEX_STORE.name, 'readwrite', (store) => {
        for (const item of secret) store.delete(item.path)
        return () => undefined
      })
    }
    return own
      .filter((item) => !secret.includes(item))
      .map((item) => ({ ...item, path: item.path.slice(prefix.length) }))
  } finally {
    db.close()
  }
}

export async function indexFiles(
  files: File[],
  build: (file: File) => Promise<Entry['chunks']>,
  progress: (current: number, file: File) => void,
  paths?: Map<File, string>,
  namespace = '',
  persist: () => boolean = () => true,
): Promise<{ entries: Entry[]; failed: string[]; reused: number }> {
  const db = persist() ? await openDatabase(INDEX_DB_NAME, INDEX_DB_VERSION, INDEX_STORE) : null
  const entries: Entry[] = []
  let reused = 0
  const failed: string[] = []

  try {
    for (const [index, file] of files.entries()) {
      progress(index + 1, file)
      const path = paths?.get(file) ?? file.name
      const cacheKey = namespace + path
      const cached = db && persist() ? await accessEntry(db, cacheKey) : undefined

      if (cached && cached.modified === file.lastModified && cached.size === file.size) {
        entries.push({ ...cached, path })
        reused++
        continue
      }

      let chunks: Entry['chunks'] | undefined
      try {
        chunks = await build(file)
      } catch (error) {
        if (!(error instanceof ReadError)) throw error
      }

      if (!chunks?.length) {
        failed.push(path)
        continue
      }

      const entry: Entry = { path, size: file.size, modified: file.lastModified, chunks }
      if (db && persist()) {
        await accessEntry(db, cacheKey, { ...entry, path: cacheKey })
      }
      entries.push(entry)
    }

    return { entries, failed, reused }
  } finally {
    db?.close()
  }
}

export function split(text: string, page?: number): Passage[] {
  const chunks: Passage[] = []
  let rest = text.replace(/\s+/g, ' ').trim()

  while (rest) {
    const space = rest.lastIndexOf(' ', MAX_CHUNK_LENGTH)
    const end =
      rest.length <= MAX_CHUNK_LENGTH
        ? rest.length
        : space > MIN_SPLIT_SPACE
          ? space
          : MAX_CHUNK_LENGTH

    chunks.push({ text: rest.slice(0, end), page })
    if (end === rest.length) break
    rest = rest.slice(end - CHUNK_OVERLAP)
  }

  return chunks
}

export function rank(entries: Entry[], query: Float32Array): RankedMatch[] {
  return entries
    .map(({ path, chunks }) => {
      const bestMatch = chunks
        .map(({ text, page, vector }) => ({
          path,
          text,
          page,
          score: vector.reduce((sum, value, idx) => sum + value * query[idx]!, 0),
        }))
        .sort((a, b) => b.score - a.score)[0]!

      return bestMatch
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RANKED_RESULTS)
}
