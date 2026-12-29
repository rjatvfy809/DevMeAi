import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { Entry } from '@/types'
import { choice } from '@/shared/composables/usePreferences'
import { pushErrorToast } from '@/shared/composables/useToast'
import { reportError } from '@/shared/lib/errorReport'
import { ACCESS_REFUSED } from '@/shared/lib/gate'
import { indexFiles, readCachedEntries } from '../services/indexer'
import { build, prepareModel } from '../services/engine'
import { ensureReadPermission, folderId, getFolderById, scan } from '../services/folder'

type PickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>
}

const AUTO_INDEX_SCROLL_DELTA = 48
const LAST_INDEX_STORAGE_KEY = 'devmeai-last-index-v1'

interface SavedIndexMeta {
  namespace: string
  folderName: string
}

function canPersistIndex(): boolean {
  return choice.value !== 'essential'
}

function readSavedIndexMeta(): SavedIndexMeta | null {
  try {
    const raw = localStorage.getItem(LAST_INDEX_STORAGE_KEY)
    const parsed = JSON.parse(raw || 'null') as Partial<SavedIndexMeta> | null
    if (parsed && typeof parsed.namespace === 'string' && typeof parsed.folderName === 'string') {
      return { namespace: parsed.namespace, folderName: parsed.folderName }
    }
  } catch {
    // Ignore storage errors.
  }
  return null
}

function writeSavedIndexMeta(meta: SavedIndexMeta): void {
  try {
    localStorage.setItem(LAST_INDEX_STORAGE_KEY, JSON.stringify(meta))
  } catch {
    // Ignore storage errors.
  }
}

export function useRepositoryIndex() {
  const entries = shallowRef<Entry[]>([])
  const directory = shallowRef<FileSystemDirectoryHandle>()
  const folderName = ref('')
  const statusText = ref('')
  const busy = ref(false)
  const pending = ref(false)
  const error = ref('')
  const failedFiles = ref<string[]>([])

  watch(error, (msg) => {
    if (msg) pushErrorToast(msg)
  })

  let scrollTriggerY = Infinity

  const setStatus = (message: string) => {
    statusText.value = message
  }

  async function runExclusive(action: () => Promise<void>) {
    busy.value = true
    error.value = ''
    const previousStatus = statusText.value
    try {
      await action()
    } catch (err) {
      reportError('index', err)
      statusText.value = previousStatus
      error.value =
        err instanceof DOMException && err.message !== ACCESS_REFUSED
          ? 'Не удалось открыть или сохранить индекс в браузере.'
          : err instanceof Error
            ? err.message
            : String(err)
    } finally {
      busy.value = false
    }
  }

  function handleScrollStart() {
    if (window.scrollY >= scrollTriggerY + AUTO_INDEX_SCROLL_DELTA) {
      void startIndex()
    }
  }

  async function restoreCachedIndex() {
    if (!canPersistIndex()) return
    const saved = readSavedIndexMeta()
    if (!saved) return

    try {
      const cached = await readCachedEntries(saved.namespace)
      if (!cached.length) return
      entries.value = cached
      folderName.value = saved.folderName
      pending.value = false
      setStatus(`В индексе: ${cached.length} · Восстановлено из кеша`)
      const handle = await getFolderById(saved.namespace).catch(() => undefined)
      if (handle) {
        directory.value = handle
      }
    } catch {
      // Ignore IDB errors on startup.
    }
  }

  onMounted(() => {
    window.addEventListener('scroll', handleScrollStart, { passive: true })
    void restoreCachedIndex()
  })
  onUnmounted(() => window.removeEventListener('scroll', handleScrollStart))

  async function selectDirectory() {
    const picker = (window as PickerWindow).showDirectoryPicker
    if (!picker) {
      error.value =
        'Для подключения папки откройте сайт в Chrome или Edge на компьютере через HTTPS или localhost.'
      return
    }

    try {
      const root = await picker({ mode: 'read' })
      entries.value = []
      directory.value = root
      folderName.value = root.name
      failedFiles.value = []
      error.value = ''
      setStatus('Подключено · Только чтение')
      pending.value = true
      scrollTriggerY = window.scrollY
    } catch (err) {
      reportError('index', err)
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        error.value = 'Нет доступа к папке. Проверьте разрешения браузера.'
      }
    }
  }

  async function startIndex() {
    const root = directory.value
    if (busy.value || !root) return

    scrollTriggerY = Infinity
    await runExclusive(async () => {
      const allowed = await ensureReadPermission(root).catch(() => false)
      if (!allowed) {
        throw new Error('Нет доступа к папке. Подключите её заново.')
      }

      setStatus('Чтение списка файлов…')
      const { paths, skipped } = await scan(root).catch(() => {
        throw new Error('Не удалось прочитать папку. Подключите её заново.')
      })

      const shouldPersist = canPersistIndex()
      const namespace = shouldPersist ? await folderId(root) : ''
      if (paths.size > 0) {
        await prepareModel(setStatus)
      }

      const result = await indexFiles(
        [...paths.keys()],
        (file) => build(file, setStatus),
        (current, file) => setStatus(`${current} / ${paths.size} · ${file.name}`),
        paths,
        `${namespace}/`,
        () => shouldPersist,
      )

      entries.value = result.entries
      pending.value = false
      failedFiles.value = [...skipped, ...result.failed]
      if (shouldPersist && namespace && result.entries.length > 0) {
        writeSavedIndexMeta({ namespace, folderName: root.name })
      }
      setStatus(
        paths.size === 0
          ? 'Нет доступных файлов TXT, MD или PDF'
          : `В индексе: ${result.entries.length} · Из кеша: ${result.reused}`,
      )
    })
  }

  return {
    entries,
    directory,
    folderName,
    statusText,
    busy,
    pending,
    error,
    failedFiles,
    selectDirectory,
    startIndex,
  }
}
