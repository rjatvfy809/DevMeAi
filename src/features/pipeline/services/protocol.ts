import type {
  FileChange,
  MonitoringReport,
  PlannedTask,
  QaCheck,
  ReleasePlan,
  RequirementItem,
  ReviewVerdict,
} from '../types.ts'

const PARSE_ERROR = 'Не удалось разобрать структурированный JSON-ответ модели.'

/** Конец объекта, начатого на start, с учётом скобок внутри строк; -1 — не закрыт. */
function objectEnd(text: string, start: number): number {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (char === '\\') i++
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return i
  }
  return -1
}

type JsonObject = Record<string, unknown>

interface Found {
  value: JsonObject
  start: number
  end: number
}

/** Все JSON-объекты верхнего уровня без опоры на ограды ```: они встречаются внутри content. */
function jsonObjects(text: string): Found[] {
  const found: Found[] = []
  for (let start = text.indexOf('{'); start >= 0; ) {
    const end = objectEnd(text, start)
    let next = start + 1
    if (end > start) {
      try {
        found.push({ value: JSON.parse(text.slice(start, end + 1)), start, end })
        next = end + 1
      } catch {
        // не JSON — пробуем со следующей скобки
      }
    }
    start = text.indexOf('{', next)
  }
  return found
}

/** С key — последний объект с этим полем, без него — самый крупный. */
export function extractJsonBlock(text: string, key?: string): unknown {
  const found = jsonObjects(text)
  const picked = key
    ? found.filter((item) => key in item.value).at(-1)
    : found.sort((a, b) => b.end - b.start - (a.end - a.start))[0]
  if (!picked) throw new Error(PARSE_ERROR)
  return picked.value
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(str).filter(Boolean) : []

const objects = (value: unknown): JsonObject[] =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []

/** Повторяющиеся id задач смешивают их изменения и ключи списков. */
function uniqueId(wanted: unknown, prefix: string, used: Set<string>): string {
  let id = str(wanted)
  for (let n = used.size + 1; !id || used.has(id); n++) id = `${prefix}${n}`
  used.add(id)
  return id
}

/** Строки из образцов в prompts.ts: модель, вернувшая их, не выполнила задачу. */
const ECHO = {
  requirements: ['Проверяемое требование 1', 'Требование 2'],
  taskTitle: 'Короткое название задачи',
  taskDescription: 'Что именно сделать разработчику',
  qaTitle: 'Название проверки',
  content: 'обязательно: полное содержимое',
  changeSummary: 'Краткое описание изменения',
  verdicts: ['Краткий итог', 'Отчёт QA', 'Решение о приёмке'],
  release: 'Описание шагов релиза',
  rootCause: 'Техническая причина ошибки со ссылкой на файлы',
}

export function parseArchitectPlan(text: string): {
  requirements: RequirementItem[]
  tasks: PlannedTask[]
  qaChecks: QaCheck[]
} {
  if (!text.trim()) throw new Error('Архитектор вернул пустой ответ. Повторите запрос.')

  let parsed: JsonObject = {}
  try {
    parsed = extractJsonBlock(text) as JsonObject
  } catch {
    // Обычный текст вместо JSON уходит в запасной план ниже: его всё равно утверждает пользователь.
  }

  const requirements: RequirementItem[] = strings(parsed.requirements)
    .filter((item) => !ECHO.requirements.includes(item))
    .map((item, idx) => ({ id: `R${idx + 1}`, text: item, met: true }))

  const listed = objects(parsed.tasks).filter((item) => str(item.title) || str(item.description))
  const real = listed.filter(
    (item) => str(item.title) !== ECHO.taskTitle && str(item.description) !== ECHO.taskDescription,
  )
  if (listed.length && !real.length) {
    throw new Error('Архитектор повторил образец ответа вместо плана. Повторите запрос или смените модель.')
  }

  const taskIds = new Set<string>()
  const tasks: PlannedTask[] = real.map((item, idx) => ({
    id: uniqueId(item.id, 'T', taskIds),
    title: str(item.title) || `Задача ${idx + 1}`,
    description: str(item.description),
    files: strings(item.files),
    selected: true,
  }))

  const qaIds = new Set<string>()
  const qaChecks: QaCheck[] = objects(parsed.qaChecks)
    .filter((item) => str(item.title) || str(item.criteria))
    .filter((item) => str(item.title) !== ECHO.qaTitle)
    .map((item, idx) => ({
      id: uniqueId(item.id, 'QA', qaIds),
      title: str(item.title) || `Проверка ${idx + 1}`,
      criteria: str(item.criteria),
      selected: true,
    }))

  if (tasks.length > 0) {
    return {
      requirements: requirements.length
        ? requirements
        : [{ id: 'R1', text: 'Выполнить утверждённые задачи без регрессий.', met: true }],
      tasks,
      qaChecks: qaChecks.length
        ? qaChecks
        : [{ id: 'QA1', title: 'Базовая проверка', criteria: 'Основной сценарий работает без ошибок.', selected: true }],
    }
  }

  return {
    requirements: [{ id: 'R1', text: 'Выполнить план архитектора', met: true }],
    tasks: [
      {
        id: 'T1',
        title: 'Реализация по ответу архитектора',
        description: text.trim(),
        files: [],
        selected: true,
      },
    ],
    qaChecks: [
      {
        id: 'QA1',
        title: 'Проверка реализации',
        criteria: 'Проверить соответствие ответу архитектора и отсутствие ошибок.',
        selected: true,
      },
    ],
  }
}

/** Изменения разработчика; пустой список — в ответе нет ни JSON с changes, ни unified diff. */
export function parseDeveloperOutput(text: string, fallbackTaskId?: string): FileChange[] {
  let parsed: JsonObject | undefined
  try {
    parsed = extractJsonBlock(text, 'changes') as JsonObject
  } catch {
    // ниже — разбор обычного diff
  }

  if (parsed) {
    return objects(parsed.changes)
      .filter((item) => str(item.path) || str(item.diff))
      .filter(
        (item) =>
          !str(item.content).startsWith(ECHO.content) &&
          !(str(item.path) === 'src/example.ts' && str(item.summary) === ECHO.changeSummary),
      )
      .map((item) => ({
        taskId: str(item.taskId) || fallbackTaskId,
        path: str(item.path) || 'changes.txt',
        summary: str(item.summary) || 'Изменения кода',
        diff: str(item.diff),
        content: typeof item.content === 'string' ? item.content : undefined,
      }))
  }

  const fenced = /```(?:diff|patch)\n([\s\S]*?)```/.exec(text)?.[1]
  const diff = (fenced ?? text).trim()
  if (!/^(diff --git |@@ .*@@|--- \S.*\n\+\+\+ )/m.test(diff)) return []

  return [
    {
      taskId: fallbackTaskId,
      path: 'proposed-changes.diff',
      summary: 'Предложенные изменения разработчика',
      diff,
    },
  ]
}

function approvals(value: unknown): unknown[] {
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, item]) =>
    key === 'approved' ? [item] : approvals(item),
  )
}

/**
 * Одобрением считается только явное approved: true. Любое другое approved в ответе — в другом блоке,
 * во вложенном объекте или в повреждённом JSON — означает отказ, как и повтор образца.
 */
export function parseVerdict(text: string): ReviewVerdict {
  const found = jsonObjects(text)
  const verdicts = found.map((item) => item.value).filter((value) => 'approved' in value)
  const picked = verdicts.filter((value) => value.approved !== true).at(-1) ?? verdicts.at(-1)

  const outside = found.reduceRight(
    (rest, item) => rest.slice(0, item.start) + rest.slice(item.end + 1),
    text,
  )
  const approved =
    verdicts.length > 0 &&
    found.flatMap((item) => approvals(item.value)).every((value) => value === true) &&
    !/approved["'»]?\s*:\s*["']?false/i.test(outside) &&
    !ECHO.verdicts.includes(str(picked?.summary))

  const issues = strings(picked?.issues)
  if (!approved && !issues.length) {
    issues.push(`Ответ без однозначного решения approved: ${text.trim().slice(0, 500)}`)
  }
  return { approved, summary: str(picked?.summary) || text.trim(), issues }
}

const DEFAULT_COMMANDS = ['npm test', 'npm run build']
const MAX_COMMANDS = 10
const MAX_COMMAND_CHARS = 200

export function parseReleasePlan(text: string): ReleasePlan {
  let parsed: JsonObject | undefined
  try {
    parsed = extractJsonBlock(text) as JsonObject
  } catch {
    // ниже — план по умолчанию с текстом ответа
  }

  // Команда становится кнопкой запуска: только короткие однострочные строки без скрытых символов.
  const commands = [...new Set(strings(parsed?.commands))]
    .filter((command) => command.length <= MAX_COMMAND_CHARS && !/\p{C}/u.test(command))
    .slice(0, MAX_COMMANDS)
  const summary = parsed ? str(parsed.summary) : text.trim()

  return {
    summary: summary && summary !== ECHO.release ? summary : 'План релиза подготовлен.',
    commands: commands.length ? commands : [...DEFAULT_COMMANDS],
    rollback: str(parsed?.rollback) || 'git revert HEAD',
  }
}

export function parseMonitoringReport(text: string): MonitoringReport {
  let parsed: JsonObject = {}
  try {
    parsed = extractJsonBlock(text, 'rootCause') as JsonObject
  } catch {
    // без rootCause отчёта нет
  }

  const rootCause = str(parsed.rootCause)
  if (!rootCause || rootCause === ECHO.rootCause) {
    throw new Error(
      `Инженер поддержки вернул ответ не по формату, повторите анализ. Начало ответа: ${text.trim().slice(0, 200)}`,
    )
  }

  return {
    severity: str(parsed.severity) || 'P3 · Medium',
    rootCause,
    files: strings(parsed.files),
    workaround: str(parsed.workaround) || 'Не требуется',
    followUpTask: str(parsed.followUpTask) || `Исправить проблему: ${rootCause.slice(0, 400)}`,
  }
}
