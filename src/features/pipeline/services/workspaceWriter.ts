import type { FileChange } from '../types.ts'
import { isAutorunPath } from './autorun.mjs'
import { fileFolderConflicts, hasUnsafeChars } from './pathRules.mjs'

type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}

// Служебный каталог Git: запись в него даёт выполнение команд через config и hooks.
const GIT_DIR_NAME = /^(\.git[. ]*|git~1)$/i

function sanitizeRelativePath(rawPath: string): string[] {
  const segments = rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)

  if (
    !segments.length ||
    hasUnsafeChars(rawPath) ||
    segments.some((segment) => segment === '.' || segment === '..' || GIT_DIR_NAME.test(segment))
  ) {
    throw new Error(`Недопустимый путь файла: ${rawPath}`)
  }
  return segments
}

async function ensureWritePermission(root: FileSystemDirectoryHandle): Promise<boolean> {
  const handle = root as PermissionCapableHandle
  if (handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
    return true
  }
  if (handle.requestPermission) {
    return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
  }
  return false
}

export async function applyChangesToDirectory(
  root: FileSystemDirectoryHandle,
  changes: FileChange[],
): Promise<{ written: string[]; skipped: string[] }> {
  const writableChanges = changes.filter((change) => typeof change.content === 'string')
  const skipped = changes
    .filter((change) => typeof change.content !== 'string')
    .map((change) => change.path)

  if (!writableChanges.length) {
    return { written: [], skipped }
  }

  const allowed = await ensureWritePermission(root)
  if (!allowed) {
    throw new Error('Браузер не выдал права на запись в подключённую папку.')
  }

  // Сначала проверяем все пути, чтобы плохой путь не оставил часть файлов записанной.
  const targets = writableChanges.map((change) => {
    if (isAutorunPath(change.path)) throw new Error(`Файл из списка автозапуска не записывается: ${change.path}`)
    return sanitizeRelativePath(change.path)
  })

  const conflict = fileFolderConflicts(targets.map((segments) => segments.join('/'))).values().next().value
  if (conflict) throw new Error(`Путь одновременно используется как файл и как папка: ${conflict}`)

  // Шаги отката: при сбое на середине проект не должен остаться наполовину изменённым.
  const undo: Array<() => Promise<void>> = []
  const written: string[] = []
  try {
    for (const [index, change] of writableChanges.entries()) {
      const segments = targets[index]!
      let dir = root
      for (const folder of segments.slice(0, -1)) {
        const parent = dir
        let next = await ifExists(() => parent.getDirectoryHandle(folder))
        if (!next) {
          next = await parent.getDirectoryHandle(folder, { create: true })
          undo.push(() => parent.removeEntry(folder))
        }
        dir = next
      }
      const name = segments.at(-1)!
      const folder = dir
      const existing = await ifExists(() => folder.getFileHandle(name))
      if (existing) {
        const before = await (await existing.getFile()).arrayBuffer()
        await writeFile(existing, change.content!)
        undo.push(() => writeFile(existing, before))
      } else {
        const created = await folder.getFileHandle(name, { create: true })
        undo.push(() => folder.removeEntry(name))
        await writeFile(created, change.content!)
      }
      written.push(change.path)
    }
  } catch (err) {
    let restored = true
    for (const step of undo.reverse()) {
      await step().catch(() => { restored = false })
    }
    const reason = err instanceof Error ? err.message : String(err)
    throw new Error(
      `Не удалось записать файлы: ${reason}. ` +
        (restored ? 'Проект возвращён в прежнее состояние.' : 'Вернуть все файлы не удалось — проверьте папку проекта.'),
    )
  }

  return { written, skipped }
}

async function ifExists<T>(open: () => Promise<T>): Promise<T | null> {
  try {
    return await open()
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return null
    throw err
  }
}

async function writeFile(handle: FileSystemFileHandle, data: string | ArrayBuffer): Promise<void> {
  const writable = await handle.createWritable()
  try {
    await writable.write(data)
    await writable.close()
  } catch (err) {
    await writable.abort().catch(() => {})
    throw err
  }
}

/** null — файла нет; исключение — прочитать нельзя. */
export async function readFromDirectory(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<string | null> {
  const segments = sanitizeRelativePath(path)
  try {
    let dir = root
    for (const folder of segments.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(folder)
    }
    const fileHandle = await dir.getFileHandle(segments.at(-1)!)
    return await (await fileHandle.getFile()).text()
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return null
    throw err
  }
}
