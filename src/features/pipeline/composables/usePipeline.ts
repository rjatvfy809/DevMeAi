import { computed, ref, watch } from 'vue'
import type { ChatRole, Entry, RoleKind } from '@/types'
import { persistent, preferences } from '@/shared/composables/usePreferences'
import { pushErrorToast } from '@/shared/composables/useToast'
import { explainError } from '@/shared/lib/error'
import { reportError } from '@/shared/lib/errorReport'
import { ensureAccess } from '@/shared/lib/gate'
import { embed } from '@/features/indexing/services/engine'
import { rank } from '@/features/indexing/services/indexer'
import { authorize, connected, sendPolza } from '@/features/chat/services/polza'
import { modelFor, sendChat } from '@/features/chat/services/puter'
import { createRoleData } from '@/features/team/data/roles'
import type {
  BridgeHealth,
  CommandRunResult,
  CommitResult,
  CycleLimits,
  FileChange,
  MonitoringReport,
  PipelineStage,
  PlannedTask,
  QaCheck,
  ReleasePlan,
  RequirementItem,
  ReviewVerdict,
} from '../types'
import { checkBridgeHealth, commitViaBridge, readViaBridge, runDevOpsCommand } from '../services/bridgeClient'
import {
  CHECKPOINT_STORAGE_KEY,
  downloadSnapshot,
  parseSnapshot,
  serializeSnapshot,
  type PipelineSnapshot,
} from '../services/checkpoint'
import { downloadPatch } from '../services/diff'
import {
  parseArchitectPlan,
  parseDeveloperOutput,
  parseMonitoringReport,
  parseReleasePlan,
  parseVerdict,
} from '../services/protocol'
import {
  loadSources,
  normalizePath,
  resolveChanges,
  sourceExcerpts,
  verifyTargets,
  type Workspace,
} from '../services/sources'
import { applyChangesToDirectory, readFromDirectory } from '../services/workspaceWriter'

const RAG_MIN_SCORE = 0.65
const RAG_MAX_EXCERPTS = 5
const RAG_MAX_QUERY_CHARS = 500
const ROLE_CALL_TIMEOUT_MS = 90_000

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
  onTimeout?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message))
      onTimeout?.()
    }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

export interface UsePipelineOptions {
  roles: () => ChatRole[]
  entries: () => Entry[]
  directory: () => FileSystemDirectoryHandle | undefined
  acceptanceAI: () => boolean
  cycleLimits: () => CycleLimits
}

export function usePipeline(options: UsePipelineOptions) {
  const stage = ref<PipelineStage>('idle')
  const busy = ref(false)
  const status = ref('')
  const error = ref('')

  watch(error, (msg) => {
    if (msg) pushErrorToast(msg)
  })

  const userPrompt = ref('')
  const requirements = ref<RequirementItem[]>([])
  const tasks = ref<PlannedTask[]>([])
  const qaChecks = ref<QaCheck[]>([])
  const changes = ref<FileChange[]>([])
  const reviewVerdict = ref<ReviewVerdict>()
  const qaVerdict = ref<ReviewVerdict>()
  const reviewCycle = ref(0)
  const qaCycle = ref(0)

  const commitMessage = ref('')
  const commitResult = ref<CommitResult>()
  const releasePlan = ref<ReleasePlan>()
  const releaseLogs = ref<CommandRunResult[]>([])

  const monitoringInput = ref('')
  const monitoringReport = ref<MonitoringReport>()
  const bridge = ref<BridgeHealth>({ online: false })
  const restoredNotice = ref('')

  let puterClient: typeof import('@heyputer/puter.js').puter | undefined

  function createSnapshot(): PipelineSnapshot {
    return {
      version: 1,
      savedAt: Date.now(),
      stage: stage.value,
      userPrompt: userPrompt.value,
      requirements: requirements.value,
      tasks: tasks.value,
      qaChecks: qaChecks.value,
      changes: changes.value,
      reviewVerdict: reviewVerdict.value,
      qaVerdict: qaVerdict.value,
      reviewCycle: reviewCycle.value,
      qaCycle: qaCycle.value,
      commitMessage: commitMessage.value,
      commitResult: commitResult.value,
      releasePlan: releasePlan.value,
      releaseLogs: releaseLogs.value,
      monitoringInput: monitoringInput.value,
      monitoringReport: monitoringReport.value,
    }
  }

  function applySnapshot(snapshot: PipelineSnapshot, sourceLabel: string) {
    stage.value = snapshot.stage
    userPrompt.value = snapshot.userPrompt
    requirements.value = snapshot.requirements
    tasks.value = snapshot.tasks
    qaChecks.value = snapshot.qaChecks
    changes.value = snapshot.changes
    reviewVerdict.value = snapshot.reviewVerdict
    qaVerdict.value = snapshot.qaVerdict
    reviewCycle.value = snapshot.reviewCycle
    qaCycle.value = snapshot.qaCycle
    commitMessage.value = snapshot.commitMessage
    commitResult.value = snapshot.commitResult
    releasePlan.value = snapshot.releasePlan
    releaseLogs.value = snapshot.releaseLogs
    monitoringInput.value = snapshot.monitoringInput
    monitoringReport.value = snapshot.monitoringReport
    error.value = ''

    const interruptedHint = snapshot.interruptedStage
      ? ' Прерванный запрос безопасно возвращён к последнему подтверждённому шагу.'
      : ''
    restoredNotice.value = `${sourceLabel}.${interruptedHint}`
  }

  function persistCheckpoint() {
    const hasProgress = stage.value !== 'idle' || userPrompt.value.trim().length > 0
    if (!hasProgress) {
      try {
        sessionStorage.removeItem(CHECKPOINT_STORAGE_KEY)
        if (persistent()) localStorage.removeItem(CHECKPOINT_STORAGE_KEY)
      } catch {
        // Ignore storage errors in restricted browsers.
      }
      return
    }

    const serialized = serializeSnapshot(createSnapshot())
    try {
      sessionStorage.setItem(CHECKPOINT_STORAGE_KEY, serialized)
      preferences.setItem(CHECKPOINT_STORAGE_KEY, serialized)
    } catch {
      // Ignore quota errors.
    }
  }

  function restoreFromStorage() {
    try {
      const raw =
        sessionStorage.getItem(CHECKPOINT_STORAGE_KEY) ??
        preferences.getItem(CHECKPOINT_STORAGE_KEY)
      if (!raw) return
      const snapshot = parseSnapshot(raw)
      if (snapshot && (snapshot.stage !== 'idle' || snapshot.userPrompt.trim())) {
        applySnapshot(snapshot, 'Восстановлен сохранённый прогресс конвейера')
      }
    } catch {
      // Ignore corrupt or blocked storage.
    }
  }

  restoreFromStorage()

  watch(
    [
      stage,
      userPrompt,
      requirements,
      tasks,
      qaChecks,
      changes,
      reviewVerdict,
      qaVerdict,
      reviewCycle,
      qaCycle,
      commitMessage,
      commitResult,
      releasePlan,
      releaseLogs,
      monitoringInput,
      monitoringReport,
    ],
    persistCheckpoint,
    { deep: true },
  )

  function exportCheckpoint() {
    downloadSnapshot(createSnapshot())
  }

  async function importCheckpoint(file: File) {
    try {
      const snapshot = parseSnapshot(await file.text())
      if (!snapshot) {
        throw new Error('Файл не содержит корректного чекпоинта DevMeAi.')
      }
      applySnapshot(snapshot, `Загружен прогресс из ${file.name}`)
      if (snapshot.stage === 'acceptance' || snapshot.stage === 'releasing') {
        void refreshBridge()
      }
    } catch (err) {
      reportError('pipeline', err)
      error.value = explainError(err, 'Не удалось загрузить файл прогресса.')
    }
  }

  const activeTasks = computed(() => tasks.value.filter((task) => task.selected))
  const activeQaChecks = computed(() => qaChecks.value.filter((check) => check.selected))

  function resolveRole(kind: RoleKind): ChatRole {
    const existing = options.roles().find((role) => role.kind === kind)
    if (existing) return existing
    const fallback = createRoleData(kind)
    return {
      id: `fallback-${kind}`,
      kind,
      name: fallback.name,
      instructions: fallback.instructions,
      model: fallback.model,
    }
  }

  function findDirectFileExcerpts(requestedPaths: string[]): string[] {
    const entries = options.entries()
    if (!entries.length || !requestedPaths.length) return []

    const normalizedRequests = requestedPaths
      .map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase())
      .filter(Boolean)

    const matched: string[] = []
    for (const entry of entries) {
      const normalizedPath = entry.path.replace(/\\/g, '/').toLowerCase()
      const isMatch = normalizedRequests.some(
        (req) => normalizedPath === req || normalizedPath.endsWith(`/${req}`) || normalizedPath.endsWith(req),
      )
      if (isMatch) {
        const text = entry.chunks.map((chunk) => chunk.text).join('\n')
        matched.push(`${entry.path}\n${text.slice(0, 6000)}`)
      }
    }
    return matched.slice(0, 5)
  }

  async function findRagExcerpts(query: string, requestedPaths: string[] = []): Promise<string[]> {
    const entries = options.entries()
    const direct = findDirectFileExcerpts(requestedPaths)
    const trimmed = query.trim().slice(0, RAG_MAX_QUERY_CHARS)
    if (!entries.length || !trimmed) return direct

    const startedAt = performance.now()
    console.info('[DevMeAi Pipeline] RAG search start', {
      entries: entries.length,
      directMatches: direct.length,
      chars: trimmed.length,
    })
    status.value = 'Векторный поиск по проекту…'
    const vector = await embed(`query: ${trimmed}`, (msg) => {
      status.value = msg
    })

    const semantic = rank(entries, vector)
      .filter((match) => match.score >= RAG_MIN_SCORE)
      .slice(0, RAG_MAX_EXCERPTS)
      .map((match) => `${match.path}\n${match.text}`)

    const merged = [...direct]
    for (const item of semantic) {
      const pathHeader = item.split('\n')[0]
      if (!merged.some((existing) => existing.startsWith(`${pathHeader}\n`))) {
        merged.push(item)
      }
    }

    console.info('[DevMeAi Pipeline] RAG search done', {
      direct: direct.length,
      semantic: semantic.length,
      total: merged.length,
      ms: Math.round(performance.now() - startedAt),
    })
    return merged.slice(0, 8)
  }

  // Тексты ролей на выложенном сайте отдаются только после входа, поэтому грузятся по требованию.
  async function loadPrompts() {
    await ensureAccess()
    return import('../services/prompts')
  }

  async function callRole(kind: RoleKind, prompt: string, excerpts: string[] = []): Promise<string> {
    const role = resolveRole(kind)
    const resolvedModel = modelFor(role)
    if (!resolvedModel) {
      throw new Error(`Для роли «${role.name}» выбрана недоступная модель.`)
    }

    const startedAt = performance.now()
    const providerName = role.model.startsWith('polza:') ? 'Polza.ai' : 'Puter'
    console.info('[DevMeAi Pipeline] Calling role', {
      role: role.name,
      provider: providerName,
      model: resolvedModel,
      promptChars: prompt.length,
      excerpts: excerpts.length,
    })

    if (role.model.startsWith('polza:')) {
      if (!connected()) {
        status.value = 'Вход в Polza.ai…'
        await authorize()
      }
      status.value = `Модель: ${resolvedModel}`
      const request = new AbortController()
      const text = await withTimeout(
        sendPolza(role, [], prompt, [], excerpts, request.signal),
        ROLE_CALL_TIMEOUT_MS,
        `Превышено время ожидания ответа от ${role.name} (${resolvedModel}).`,
        () => request.abort(),
      )
      console.info('[DevMeAi Pipeline] Role replied', {
        role: role.name,
        chars: text.length,
        ms: Math.round(performance.now() - startedAt),
      })
      return text
    }

    puterClient ??= (await import('@heyputer/puter.js')).puter
    if (!puterClient.auth.isSignedIn()) {
      status.value = 'Вход в Puter…'
      await puterClient.auth.signIn()
      if (!puterClient.auth.isSignedIn()) {
        throw new Error('Вход в Puter не завершён.')
      }
    }

    status.value = `Модель: ${resolvedModel}`
    // Puter SDK не умеет отменять запрос: по таймауту ответ только отбрасывается.
    const text = await withTimeout(
      sendChat(puterClient, role, [], prompt, [], excerpts),
      ROLE_CALL_TIMEOUT_MS,
      `Превышено время ожидания ответа от ${role.name} (${resolvedModel}).`,
    )
    console.info('[DevMeAi Pipeline] Role replied', {
      role: role.name,
      chars: text.length,
      ms: Math.round(performance.now() - startedAt),
    })
    return text
  }

  async function refreshBridge() {
    bridge.value = await checkBridgeHealth()
    return bridge.value
  }

  function resetRun(keepPrompt = false) {
    stage.value = 'idle'
    error.value = ''
    status.value = ''
    restoredNotice.value = ''
    if (!keepPrompt) userPrompt.value = ''
    requirements.value = []
    tasks.value = []
    qaChecks.value = []
    changes.value = []
    reviewVerdict.value = undefined
    qaVerdict.value = undefined
    reviewCycle.value = 0
    qaCycle.value = 0
    commitMessage.value = ''
    commitResult.value = undefined
    releasePlan.value = undefined
    releaseLogs.value = []
    monitoringReport.value = undefined
  }

  async function startPlanning(promptText?: string) {
    const query = (promptText ?? userPrompt.value).trim()
    if (!query || busy.value) return

    resetRun(true)
    userPrompt.value = query
    busy.value = true
    stage.value = 'planning'

    try {
      const { buildArchitectPrompt } = await loadPrompts()
      const excerpts = await findRagExcerpts(query)
      const answer = await callRole('Архитектор', buildArchitectPrompt(query), excerpts)
      const plan = parseArchitectPlan(answer)
      requirements.value = plan.requirements
      tasks.value = plan.tasks
      qaChecks.value = plan.qaChecks
      commitMessage.value = `feat: ${plan.tasks[0]?.title || query.slice(0, 60)}`
      stage.value = 'plan_review'
    } catch (err) {
      reportError('pipeline', err)
      error.value = explainError(err)
      stage.value = 'idle'
    } finally {
      busy.value = false
      status.value = ''
    }
  }

  function workspaceAccess(health: BridgeHealth): Workspace | null {
    const dir = options.directory()
    const rootNames = [dir?.name, health.cwd?.split(/[\\/]/).filter(Boolean).at(-1)].filter(
      (name): name is string => Boolean(name),
    )
    if (health.online && health.authorized) {
      return {
        rootNames,
        read: async (path) => {
          const [file] = await readViaBridge([path])
          if (!file || file.error) throw new Error(file?.error ?? 'Bridge не вернул файл.')
          return file.content ?? null
        },
      }
    }
    return dir ? { rootNames, read: (path) => readFromDirectory(dir, path) } : null
  }

  async function runDeveloper(excerpts: string[], feedback?: string[]): Promise<FileChange[]> {
    const { buildDeveloperPrompt } = await loadPrompts()
    const access = workspaceAccess(await refreshBridge())
    const prompt = buildDeveloperPrompt(activeTasks.value, requirements.value, feedback)
    const sources = new Map<string, string>()

    if (access) {
      const requested = activeTasks.value.flatMap((t) => t.files).map(normalizePath)
      const indexed = options
        .entries()
        .map((entry) => entry.path)
        .filter((path) => requested.some((file) => path === file || path.endsWith(`/${file}`)))
      await loadSources([...requested, ...indexed], access, sources)
    }

    const ask = async () => {
      // обрывки индекса уже приложенных файлов только путают: пробелы в них схлопнуты
      const fragments = excerpts.filter((excerpt) => {
        const path = excerpt.split('\n')[0]!
        return ![...sources.keys()].some((file) => path === file || path.endsWith(`/${file}`))
      })
      const answer = await callRole('Разработчик', prompt, [...sourceExcerpts(sources), ...fragments])
      return parseDeveloperOutput(answer, activeTasks.value[0]?.id)
    }

    const proposed = await ask()
    if (!access) return proposed

    const first = await resolveChanges(proposed, access, sources)
    const known = sources.size
    await loadSources(first.missing, access, sources)
    if (sources.size === known) return first.changes

    status.value = 'Разработчику досылаются полные файлы…'
    return (await resolveChanges(await ask(), access, sources)).changes
  }

  async function approvePlanAndExecute() {
    if (busy.value || !activeTasks.value.length) return
    busy.value = true
    error.value = ''
    reviewCycle.value = 0
    qaCycle.value = 0

    try {
      // Вход спрашиваем до смены этапа: после отмены план остаётся на экране.
      const { buildReviewerPrompt, buildQaPrompt, buildAcceptancePrompt } = await loadPrompts()
      stage.value = 'developing'
      const limits = options.cycleLimits()
      const taskQuery = activeTasks.value
        .map((t) => `${t.title} ${t.files.join(' ')}`)
        .join('\n')
      const requestedFiles = activeTasks.value.flatMap((t) => t.files)
      const excerpts = await findRagExcerpts(taskQuery, requestedFiles)

      let feedback: string[] | undefined
      let done = false

      while (!done) {
        // Stage 03: Developer (fresh dialog with approved tasks + vector search excerpts)
        stage.value = 'developing'
        changes.value = await runDeveloper(excerpts, feedback)

        // Stage 04: Code Review
        stage.value = 'reviewing'
        const reviewAnswer = await callRole(
          'Ревьюер',
          buildReviewerPrompt(activeTasks.value, changes.value),
        )
        reviewVerdict.value = parseVerdict(reviewAnswer)

        if (!reviewVerdict.value.approved && reviewCycle.value < limits.review) {
          reviewCycle.value++
          feedback = reviewVerdict.value.issues.length
            ? reviewVerdict.value.issues
            : [reviewVerdict.value.summary]
          continue
        }

        // Stage 05: QA Testing
        stage.value = 'testing'
        const qaAnswer = await callRole(
          'Тестировщик',
          buildQaPrompt(activeQaChecks.value, changes.value),
        )
        qaVerdict.value = parseVerdict(qaAnswer)

        if (!qaVerdict.value.approved && qaCycle.value < limits.testing) {
          qaCycle.value++
          feedback = qaVerdict.value.issues.length
            ? qaVerdict.value.issues
            : [qaVerdict.value.summary]
          continue
        }

        done = true
      }

      // Stage 06: Acceptance
      stage.value = 'acceptance'
      await refreshBridge()

      const rejected = [
        reviewVerdict.value?.approved ? '' : 'код-ревью',
        qaVerdict.value?.approved ? '' : 'QA',
      ].filter(Boolean)

      if (rejected.length) {
        error.value = `Лимит доработок исчерпан, а ${rejected.join(' и ')} не одобрили изменения. ИИ-приёмка и коммит пропущены — решите вручную.`
      } else if (options.acceptanceAI()) {
        const pmAnswer = await callRole(
          'Менеджер продукта',
          buildAcceptancePrompt(requirements.value, activeTasks.value, changes.value, qaVerdict.value),
        )
        const pmVerdict = parseVerdict(pmAnswer)
        if (pmVerdict.approved) {
          await commitAccepted()
        } else {
          error.value = `ИИ-приёмка отклонила релиз: ${pmVerdict.summary}`
        }
      }
    } catch (err) {
      reportError('pipeline', err)
      error.value = explainError(err)
    } finally {
      busy.value = false
      status.value = ''
    }
  }

  async function commitAccepted() {
    // Повторное нажатие заменило бы результат с хешем коммита на «Нет новых изменений»
    // и ещё раз вызвало бы DevOps-модель.
    if (stage.value === 'releasing' || stage.value === 'monitoring') {
      throw new Error('Эти изменения уже приняты и повторно не записываются. Результат — в блоке DevOps-инженера.')
    }
    // До записи файлов: без доступа нельзя оставлять коммит без плана выпуска.
    const { buildDevOpsPrompt } = await loadPrompts()
    const msg = commitMessage.value.trim() || 'feat: apply AI pipeline changes'
    const health = await refreshBridge()

    if (!changes.value.length) throw new Error('Нет файлов для применения.')
    if ((health.online || options.directory()) && changes.value.some(change => !change.path || typeof change.content !== 'string')) {
      const reasons = changes.value
        .filter((change) => change.blocked)
        .map((change) => ` ${change.path}: ${change.blocked}`)
        .join('')
      if (changes.value.every(change => change.diff.trim())) {
        downloadPatch(changes.value)
        throw new Error(`Скачан патч для ручной проверки. Не хватает полного содержимого файлов. Изменения не применены.${reasons}`)
      }
      throw new Error(`Для записи запросите у разработчика полное содержимое каждого файла.${reasons}`)
    }
    if (health.online && !health.authorized) {
      throw new Error('Bridge запущен, но не подключён: введите токен из его консоли. Изменения не применены.')
    }
    if (
      !health.online &&
      !options.directory() &&
      changes.value.some((c) => !c.diff.trim() && (c.content === undefined || c.content !== c.original))
    ) {
      throw new Error('Патч собрать не из чего: не у всех файлов есть diff. Подключите папку проекта или bridge.')
    }
    const access = workspaceAccess(health)
    if (access) changes.value = await verifyTargets(changes.value, access)

    if (health.online) {
      status.value = 'Выполняется локальный git commit через bridge…'
      const res = await commitViaBridge(msg, changes.value)
      commitResult.value = { mode: 'bridge', hash: res.hash, summary: res.summary }
    } else {
      const dir = options.directory()
      if (dir) {
        status.value = 'Запись файлов через File System Access API…'
        const { written } = await applyChangesToDirectory(dir, changes.value)
        if (written.length > 0) {
          commitResult.value = {
            mode: 'browser-fs',
            summary: `Записано файлов в локальную папку: ${written.length}. Для git commit запустите локальный bridge (npm run bridge) или выполните git commit -am "${msg}".`,
          }
        } else {
          downloadPatch(changes.value)
          commitResult.value = {
            mode: 'patch',
            summary: `Скачан патч devmeai-changes.patch. Примените локально: git apply devmeai-changes.patch && git commit -am "${msg}".`,
          }
        }
      } else {
        downloadPatch(changes.value)
        commitResult.value = {
          mode: 'patch',
          summary: `Скачан патч devmeai-changes.patch. Примените локально: git apply devmeai-changes.patch && git commit -am "${msg}".`,
        }
      }
    }

    // Stage 07: DevOps Release Plan
    stage.value = 'releasing'
    const devOpsAnswer = await callRole(
      'DevOps-инженер',
      buildDevOpsPrompt(activeTasks.value, changes.value, commitResult.value.summary),
    )
    releasePlan.value = parseReleasePlan(devOpsAnswer)
    releaseLogs.value = []
    await refreshBridge()
  }

  async function acceptAndCommit() {
    if (busy.value) return
    busy.value = true
    error.value = ''

    try {
      await commitAccepted()
    } catch (err) {
      reportError('pipeline', err)
      error.value = explainError(err)
    } finally {
      busy.value = false
      status.value = ''
    }
  }

  async function executeDevOpsCommand(command: string) {
    if (busy.value || !command.trim()) return
    busy.value = true
    error.value = ''

    try {
      status.value = `Выполняется: ${command}…`
      const result = await runDevOpsCommand(command)
      releaseLogs.value.push(result)
    } catch (err) {
      reportError('pipeline', err)
      error.value = explainError(err)
    } finally {
      busy.value = false
      status.value = ''
    }
  }

  function proceedToMonitoring() {
    stage.value = 'monitoring'
    error.value = ''
  }

  async function analyzeMonitoringLogs() {
    const logs = monitoringInput.value.trim()
    if (!logs || busy.value) return
    busy.value = true
    error.value = ''

    try {
      const { buildMonitoringPrompt } = await loadPrompts()
      const excerpts = await findRagExcerpts(logs)
      const answer = await callRole('Инженер поддержки', buildMonitoringPrompt(logs), excerpts)
      monitoringReport.value = parseMonitoringReport(answer)
    } catch (err) {
      reportError('pipeline', err)
      error.value = explainError(err)
    } finally {
      busy.value = false
      status.value = ''
    }
  }

  async function launchFollowUpTask() {
    const nextTask = monitoringReport.value?.followUpTask
    if (!nextTask) return
    await startPlanning(nextTask)
  }

  return {
    stage,
    busy,
    status,
    error,
    userPrompt,
    requirements,
    tasks,
    qaChecks,
    changes,
    reviewVerdict,
    qaVerdict,
    reviewCycle,
    qaCycle,
    commitMessage,
    commitResult,
    releasePlan,
    releaseLogs,
    monitoringInput,
    monitoringReport,
    bridge,
    restoredNotice,
    activeTasks,
    activeQaChecks,
    refreshBridge,
    resetRun,
    exportCheckpoint,
    importCheckpoint,
    startPlanning,
    approvePlanAndExecute,
    acceptAndCommit,
    executeDevOpsCommand,
    proceedToMonitoring,
    analyzeMonitoringLogs,
    launchFollowUpTask,
  }
}
