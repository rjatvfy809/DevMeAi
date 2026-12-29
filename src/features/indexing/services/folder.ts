import { openDatabase, runTransaction } from '../../../shared/lib/idb.ts'

const INDEXABLE_FILE_PATTERN =
  /\.(txt|md|pdf|rst|ts|tsx|js|jsx|mjs|cjs|vue|svelte|html|css|scss|sass|less|py|go|rs|java|kt|kts|scala|cs|cpp|cc|cxx|c|h|hpp|swift|dart|rb|php|ex|exs|erl|zig|lua|sql|graphql|gql|proto|prisma|json|ya?ml|toml|ini|cfg|conf|xml|sh|bash|zsh)$/i
const INDEXABLE_EXACT_NAMES = new Set(['Dockerfile', 'Makefile', 'Containerfile'])
const IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'poetry.lock',
  'Cargo.lock',
  'composer.lock',
  'Gemfile.lock',
  'go.sum',
])
const MAX_INDEXABLE_BYTES = 512 * 1024

// Секреты не индексируются и не отправляются моделям. Конфиги и тексты отсекаются по имени,
// а исходный код (secrets.ts, CredentialsForm.vue) остаётся: без него проект не разобрать.
const SECRET_DATA_EXTENSIONS = /\.(txt|json|ya?ml|toml|ini|cfg|conf|xml|sh|bash|zsh)$/i
// *secret* (кроме secretary), *credential*, ключи сервисных аккаунтов
const SECRET_NAME_PATTERN = /secret(?!ar)|credential|service[-_.]?account.*\.json$|firebase-adminsdk/i

export function isSecretFile(name: string): boolean {
  if (/^\.env/i.test(name)) return true
  return SECRET_DATA_EXTENSIONS.test(name) && SECRET_NAME_PATTERN.test(name)
}

export function isIndexableFile(name: string): boolean {
  if (isSecretFile(name)) return false
  if (IGNORED_FILES.has(name) || name.endsWith('.min.js') || name.endsWith('.min.css')) {
    return false
  }
  return INDEXABLE_FILE_PATTERN.test(name) || INDEXABLE_EXACT_NAMES.has(name)
}
export const IGNORED_DIRECTORIES = new Set([
  // VCS & IDE
  '.git',
  '.hg',
  '.svn',
  '.idea',
  '.vscode',
  '.vs',
  '.fleet',
  // JavaScript / TypeScript / Web
  'node_modules',
  '.pnpm-store',
  '.yarn',
  '.pnp',
  'bower_components',
  'jspm_packages',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  '.turbo',
  '.parcel-cache',
  '.vite',
  '.cache',
  // Python
  '.venv',
  'venv',
  'env',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.tox',
  '.nox',
  'site-packages',
  '.eggs',
  'eggs',
  'htmlcov',
  // Go / PHP / Ruby / Elixir
  'vendor',
  '.bundle',
  '_build',
  'deps',
  // Rust / C / C++ / Zig
  'target',
  'cmake-build-debug',
  'cmake-build-release',
  'zig-cache',
  'zig-out',
  '.zig-cache',
  // Java / Kotlin / Scala / Swift / iOS
  '.gradle',
  '.m2',
  '.mvn',
  '.sbt',
  '.bsp',
  '.metals',
  'Pods',
  '.build',
  'DerivedData',
  // C# / .NET
  'bin',
  'obj',
  'packages',
  // Dart / Flutter
  '.dart_tool',
  '.pub-cache',
  // Infra
  '.terraform',
  '.serverless',
])

export function isIgnoredDirectory(name: string): boolean {
  return IGNORED_DIRECTORIES.has(name) || name.endsWith('.egg-info')
}
const FOLDERS_DB_NAME = 'devmeai-folders'
const FOLDERS_DB_VERSION = 1
const FOLDERS_STORE = { name: 'roots', keyPath: 'id' } as const

interface StoredRoot {
  id: string
  handle: FileSystemDirectoryHandle
}

export async function scan(
  root: FileSystemDirectoryHandle,
): Promise<{ paths: Map<File, string>; skipped: string[] }> {
  const paths = new Map<File, string>()
  const skipped: string[] = []

  async function visit(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    for await (const handle of dir.values()) {
      const path = `${prefix}/${handle.name}`
      try {
        if (handle.kind === 'directory') {
          if (isIgnoredDirectory(handle.name)) continue
          await visit(handle as FileSystemDirectoryHandle, path)
        } else if (isIndexableFile(handle.name)) {
          const file = await (handle as FileSystemFileHandle).getFile()
          if (file.size <= MAX_INDEXABLE_BYTES) {
            paths.set(file, path)
          }
        }
      } catch {
        skipped.push(path)
      }
    }
  }

  await visit(root, root.name)
  return { paths, skipped }
}

// Identical directory names on different drives must not share cached passages.
export async function folderId(root: FileSystemDirectoryHandle): Promise<string> {
  const db = await openDatabase(FOLDERS_DB_NAME, FOLDERS_DB_VERSION, FOLDERS_STORE)
  try {
    const roots = await runTransaction<StoredRoot[]>(db, FOLDERS_STORE.name, 'readonly', (store) => {
      const request = store.getAll()
      return () => request.result as StoredRoot[]
    })

    for (const item of roots) {
      if (await root.isSameEntry(item.handle).catch(() => false)) {
        return item.id
      }
    }

    const id = crypto.randomUUID()
    await runTransaction<void>(db, FOLDERS_STORE.name, 'readwrite', (store) => {
      store.put({ id, handle: root })
      return () => undefined
    })
    return id
  } finally {
    db.close()
  }
}

export async function getFolderById(id: string): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await openDatabase(FOLDERS_DB_NAME, FOLDERS_DB_VERSION, FOLDERS_STORE)
  try {
    const stored = await runTransaction<StoredRoot | undefined>(
      db,
      FOLDERS_STORE.name,
      'readonly',
      (store) => {
        const request = store.get(id)
        return () => request.result as StoredRoot | undefined
      },
    )
    return stored?.handle
  } finally {
    db.close()
  }
}

type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}

export async function ensureReadPermission(root: FileSystemDirectoryHandle): Promise<boolean> {
  const handle = root as PermissionHandle
  if (!handle.queryPermission || !handle.requestPermission) return true
  if ((await handle.queryPermission({ mode: 'read' })) === 'granted') return true
  return (await handle.requestPermission({ mode: 'read' })) === 'granted'
}
