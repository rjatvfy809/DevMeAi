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

/**
 * Ищет JSON-объект в ответе модели без опоры на ограды ```: они встречаются внутри content.
 * С key — последний объект с этим полем, без него — самый крупный.
 */
export function extractJsonBlock(text: string, key?: string): unknown {
  const found: Array<{ value: Record<string, unknown>; length: number }> = []
  for (let start = text.indexOf('{'); start >= 0; ) {
    const end = objectEnd(text, start)
    let next = start + 1
    if (end > start) {
      try {
        found.push({ value: JSON.parse(text.slice(start, end + 1)), length: end - start })
        next = end + 1
      } catch {
        // не JSON — пробуем со следующей скобки
      }
    }
    start = text.indexOf('{', next)
  }

  const picked = key
    ? found.filter((item) => key in item.value).at(-1)
    : found.sort((a, b) => b.length - a.length)[0]
  if (!picked) throw new Error(PARSE_ERROR)
  return picked.value
}

export function parseArchitectPlan(text: string): {
  requirements: RequirementItem[]
  tasks: PlannedTask[]
  qaChecks: QaCheck[]
} {
  try {
    const parsed = extractJsonBlock(text) as {
      requirements?: string[]
      tasks?: Array<{ id?: string; title?: string; description?: string; files?: string[] }>
      qaChecks?: Array<{ id?: string; title?: string; criteria?: string }>
    }

    const requirements: RequirementItem[] = (parsed.requirements ?? [])
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item, idx) => ({ id: `R${idx + 1}`, text: item.trim(), met: true }))

    const tasks: PlannedTask[] = (parsed.tasks ?? [])
      .filter((item) => item && (item.title || item.description))
      .map((item, idx) => ({
        id: item.id || `T${idx + 1}`,
        title: (item.title || `Задача ${idx + 1}`).trim(),
        description: (item.description || '').trim(),
        files: Array.isArray(item.files) ? item.files.map(String) : [],
        selected: true,
      }))

    const qaChecks: QaCheck[] = (parsed.qaChecks ?? [])
      .filter((item) => item && (item.title || item.criteria))
      .map((item, idx) => ({
        id: item.id || `QA${idx + 1}`,
        title: (item.title || `Проверка ${idx + 1}`).trim(),
        criteria: (item.criteria || '').trim(),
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
  } catch {
    // Fallback below if model returned plain markdown instead of JSON.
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

export function parseDeveloperOutput(text: string, fallbackTaskId?: string): FileChange[] {
  try {
    const parsed = extractJsonBlock(text, 'changes') as {
      changes?: Array<{
        taskId?: string
        path?: string
        summary?: string
        diff?: string
        content?: string
      }>
    }

    const changes = (parsed.changes ?? [])
      .filter((item) => item && (item.path || item.diff))
      .map((item) => ({
        taskId: item.taskId || fallbackTaskId,
        path: (item.path || 'changes.txt').trim(),
        summary: (item.summary || 'Изменения кода').trim(),
        diff: (item.diff || '').trim(),
        content: typeof item.content === 'string' ? item.content : undefined,
      }))

    if (changes.length > 0) return changes
  } catch {
    // Fallback to raw diff/code block.
  }

  return [
    {
      taskId: fallbackTaskId,
      path: 'proposed-changes.diff',
      summary: 'Предложенные изменения разработчика',
      diff: text.trim(),
    },
  ]
}

/** Одобрением считается только явное approved: true; всё непонятное — отказ. */
export function parseVerdict(text: string): ReviewVerdict {
  try {
    const parsed = extractJsonBlock(text, 'approved') as {
      approved?: unknown
      summary?: string
      issues?: string[]
    }
    const issues = Array.isArray(parsed.issues)
      ? parsed.issues.map(String).filter((s) => s.trim().length > 0)
      : []
    return {
      approved: parsed.approved === true,
      summary: (parsed.summary || text.trim()).trim(),
      issues,
    }
  } catch {
    return {
      approved: false,
      summary: text.trim(),
      issues: [`Ответ без решения approved: ${text.trim().slice(0, 500)}`],
    }
  }
}

export function parseReleasePlan(text: string): ReleasePlan {
  try {
    const parsed = extractJsonBlock(text) as {
      summary?: string
      commands?: string[]
      rollback?: string
    }
    return {
      summary: (parsed.summary || 'План релиза подготовлен.').trim(),
      commands:
        Array.isArray(parsed.commands) && parsed.commands.length > 0
          ? parsed.commands.map(String)
          : ['npm test', 'npm run build'],
      rollback: (parsed.rollback || 'git revert HEAD').trim(),
    }
  } catch {
    return {
      summary: text.trim() || 'План релиза подготовлен.',
      commands: ['npm test', 'npm run build'],
      rollback: 'git revert HEAD',
    }
  }
}

export function parseMonitoringReport(text: string): MonitoringReport {
  try {
    const parsed = extractJsonBlock(text) as Partial<MonitoringReport>
    return {
      severity: (parsed.severity || 'P3 · Medium').trim(),
      rootCause: (parsed.rootCause || text.trim()).trim(),
      files: Array.isArray(parsed.files) ? parsed.files.map(String) : [],
      workaround: (parsed.workaround || 'Не требуется').trim(),
      followUpTask: (parsed.followUpTask || `Исправить проблему: ${text.trim().slice(0, 200)}`).trim(),
    }
  } catch {
    return {
      severity: 'P3 · Medium',
      rootCause: text.trim(),
      files: [],
      workaround: 'Проверьте логи и воспроизведите ошибку локально.',
      followUpTask: `Исправить ошибку из мониторинга:\n${text.trim().slice(0, 400)}`,
    }
  }
}
