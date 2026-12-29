import type { FileChange } from '../types.ts'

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
  const targets = writableChanges.map((change) => sanitizeRelativePath(change.path))

  const written: string[] = []
  for (const [index, change] of writableChanges.entries()) {
    const segments = targets[index]!
    let dir = root
    for (const folder of segments.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(folder, { create: true })
    }
    const fileHandle = await dir.getFileHandle(segments.at(-1)!, { create: true })
    const writable = await fileHandle.createWritable()
    await writable.write(change.content!)
    await writable.close()
    written.push(change.path)
  }

  return { written, skipped }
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
