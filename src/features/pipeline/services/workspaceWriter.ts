import type { FileChange } from '../types.ts'

type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}

function sanitizeRelativePath(rawPath: string): string[] {
  const segments = rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)

  if (!segments.length || segments.some((segment) => segment === '.' || segment === '..')) {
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

  const written: string[] = []
  for (const change of writableChanges) {
    const segments = sanitizeRelativePath(change.path)
    // Strip root folder name if path was prefixed with it (e.g. "DevMeAi/src/...")
    if (segments[0] === root.name && segments.length > 1) {
      segments.shift()
    }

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
