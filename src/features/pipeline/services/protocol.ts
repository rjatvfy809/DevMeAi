import type {
  FileChange,
  MonitoringReport,
  PlannedTask,
  QaCheck,
  ReleasePlan,
  RequirementItem,
  ReviewVerdict,
} from '../types.ts'

export function extractJsonBlock(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1]!.trim() : text.trim()

  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1))
    }
    throw new Error('Не удалось разобрать структурированный JSON-ответ модели.')
  }
}

export function buildArchitectPrompt(userPrompt: string): string {
  return [
    `Задача пользователя:\n${userPrompt}`,
    'Верни СТРОГО один JSON-блок в формате ```json ... ``` без лишнего текста:',
    `{
  "requirements": ["Проверяемое требование 1", "Требование 2"],
  "tasks": [
    { "id": "T1", "title": "Короткое название задачи", "description": "Что именно сделать разработчику", "files": ["src/example.ts"] }
  ],
  "qaChecks": [
    { "id": "QA1", "title": "Название проверки", "criteria": "Given / When / Then критерий" }
  ]
}`,
  ].join('\n\n')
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

export function buildDeveloperPrompt(
  tasks: PlannedTask[],
  requirements: RequirementItem[],
  feedback?: string[],
): string {
  const parts = [
    'Реализуй утверждённые задачи с учётом приложенных фрагментов репозитория.',
    'Требования:\n' + requirements.map((r) => `- [${r.id}] ${r.text}`).join('\n'),
    'Задачи:\n' +
      tasks
        .map(
          (t) =>
            `- [${t.id}] ${t.title}: ${t.description}${t.files.length ? ` (файлы: ${t.files.join(', ')})` : ''}`,
        )
        .join('\n'),
  ]

  if (feedback?.length) {
    parts.push('Замечания с предыдущей проверки (обязательно исправь):\n' + feedback.map((f) => `- ${f}`).join('\n'))
  }

  parts.push(
    'Верни СТРОГО один JSON-блок ```json ... ```:',
    `{
  "changes": [
    {
      "taskId": "T1",
      "path": "src/example.ts",
      "summary": "Краткое описание изменения",
      "diff": "@@ -1,3 +1,4 @@\\n unchanged\\n-old line\\n+new line",
      "content": "обязательно: полное содержимое обновлённого файла для прямой записи"
    }
  ]
}`,
  )

  return parts.join('\n\n')
}

export function parseDeveloperOutput(text: string, fallbackTaskId?: string): FileChange[] {
  try {
    const parsed = extractJsonBlock(text) as {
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

export function buildReviewerPrompt(tasks: PlannedTask[], changes: FileChange[]): string {
  return [
    'Проведи код-ревью изменений разработчика на ошибки, безопасность и соответствие задачам.',
    'Задачи:\n' + tasks.map((t) => `- [${t.id}] ${t.title}: ${t.description}`).join('\n'),
    'Изменения:\n' + changes.map((c) => `### ${c.path} (${c.summary})\n${c.diff}`).join('\n\n'),
    'Верни СТРОГО JSON ```json ... ```:\n{ "approved": true, "summary": "Краткий итог", "issues": ["Блокирующее замечание, если approved=false"] }',
  ].join('\n\n')
}

export function buildQaPrompt(qaChecks: QaCheck[], changes: FileChange[]): string {
  return [
    'Проверь изменения по утверждённому списку проверок QA.',
    'Проверки QA:\n' + qaChecks.map((q) => `- [${q.id}] ${q.title}: ${q.criteria}`).join('\n'),
    'Изменения:\n' + changes.map((c) => `### ${c.path} (${c.summary})\n${c.diff}`).join('\n\n'),
    'Верни СТРОГО JSON ```json ... ```:\n{ "approved": true, "summary": "Отчёт QA", "issues": ["Найденный дефект, если approved=false"] }',
  ].join('\n\n')
}

export function buildAcceptancePrompt(
  requirements: RequirementItem[],
  tasks: PlannedTask[],
  changes: FileChange[],
  qaVerdict?: ReviewVerdict,
): string {
  return [
    'Выполни приёмку результата по требованиям и отчёту QA.',
    'Требования:\n' + requirements.map((r) => `- [${r.id}] ${r.text}`).join('\n'),
    'Задачи:\n' + tasks.map((t) => `- [${t.id}] ${t.title}`).join('\n'),
    'Изменения:\n' + changes.map((c) => `- ${c.path}: ${c.summary}`).join('\n'),
    qaVerdict ? `Отчёт QA: ${qaVerdict.summary}` : '',
    'Верни СТРОГО JSON ```json ... ```:\n{ "approved": true, "summary": "Решение о приёмке", "issues": [] }',
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function parseVerdict(text: string): ReviewVerdict {
  try {
    const parsed = extractJsonBlock(text) as {
      approved?: boolean
      summary?: string
      issues?: string[]
    }
    const issues = Array.isArray(parsed.issues)
      ? parsed.issues.map(String).filter((s) => s.trim().length > 0)
      : []
    return {
      approved: typeof parsed.approved === 'boolean' ? parsed.approved : issues.length === 0,
      summary: (parsed.summary || text.trim()).trim(),
      issues,
    }
  } catch {
    const hasBlocker = /REQUEST CHANGES|FAIL|\[MUST FIX\]|КРИТИЧ|БЛОКЕР/i.test(text)
    return {
      approved: !hasBlocker,
      summary: text.trim(),
      issues: hasBlocker ? [text.trim()] : [],
    }
  }
}

export function buildDevOpsPrompt(
  tasks: PlannedTask[],
  changes: FileChange[],
  commitSummary: string,
): string {
  return [
    'Подготовь план локального релиза и проверки сборки после коммита.',
    `Коммит: ${commitSummary}`,
    'Выполненные задачи:\n' + tasks.map((t) => `- ${t.title}`).join('\n'),
    'Затронутые файлы:\n' + changes.map((c) => `- ${c.path}`).join('\n'),
    'Верни СТРОГО JSON ```json ... ``` со списком безопасных локальных команд (например npm test, npm run build, git status):',
    `{
  "summary": "Описание шагов релиза",
  "commands": ["npm test", "npm run build"],
  "rollback": "git revert HEAD"
}`,
  ].join('\n\n')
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

export function buildMonitoringPrompt(logsText: string): string {
  return [
    'Проанализируй логи / сообщение об ошибке с учётом приложенных фрагментов кода репозитория (RAG).',
    `Логи / проблема:\n${logsText}`,
    'Верни СТРОГО JSON ```json ... ```:',
    `{
  "severity": "P2 · High",
  "rootCause": "Техническая причина ошибки со ссылкой на файлы",
  "files": ["src/example.ts"],
  "workaround": "Временный обход проблемы (если есть)",
  "followUpTask": "Чёткая постановка задачи для этапа 01 (Архитектор) на исправление"
}`,
  ].join('\n\n')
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
