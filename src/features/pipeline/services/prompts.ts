// Промпты ролей команды. На выложенном сайте этот модуль отдаётся только после входа (см. gate.ts),
// поэтому он подключается динамически и не должен импортироваться там, где вход не нужен.
import type {
  FileChange,
  PlannedTask,
  QaCheck,
  RequirementItem,
  ReviewVerdict,
} from '../types.ts'
import { reviewBody } from './diff.ts'

// Инструкции ролей задают свой «Strict Output Format», а конвейер разбирает только JSON.
const JSON_ONLY = 'Формат ниже заменяет любой «Strict Output Format» из инструкций роли: без разделов и пояснений.'

export function buildArchitectPrompt(userPrompt: string): string {
  return [
    `Задача пользователя:\n${userPrompt}`,
    JSON_ONLY,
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
    'Ровно одна запись на файл: content содержит полный файл со всеми правками по всем задачам. ' +
      'Существующий файл меняй, только опираясь на его полное содержимое из приложений; не сокращай и не выдумывай остальной код.',
    JSON_ONLY,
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

export function buildReviewerPrompt(tasks: PlannedTask[], changes: FileChange[]): string {
  return [
    'Проведи код-ревью изменений разработчика на ошибки, безопасность и соответствие задачам.',
    'Задачи:\n' + tasks.map((t) => `- [${t.id}] ${t.title}: ${t.description}`).join('\n'),
    'Изменения:\n' + changes.map((c) => `### ${c.path} (${c.summary})\n${reviewBody(c)}`).join('\n\n'),
    JSON_ONLY,
    'Верни СТРОГО JSON ```json ... ```:\n{ "approved": true, "summary": "Краткий итог", "issues": ["Блокирующее замечание, если approved=false"] }',
  ].join('\n\n')
}

export function buildQaPrompt(qaChecks: QaCheck[], changes: FileChange[]): string {
  return [
    'Проверь изменения по утверждённому списку проверок QA.',
    'Проверки QA:\n' + qaChecks.map((q) => `- [${q.id}] ${q.title}: ${q.criteria}`).join('\n'),
    'Изменения:\n' + changes.map((c) => `### ${c.path} (${c.summary})\n${reviewBody(c)}`).join('\n\n'),
    JSON_ONLY,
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
    JSON_ONLY,
    'Верни СТРОГО JSON ```json ... ```:\n{ "approved": true, "summary": "Решение о приёмке", "issues": [] }',
  ]
    .filter(Boolean)
    .join('\n\n')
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
    JSON_ONLY,
    'Верни СТРОГО JSON ```json ... ``` со списком безопасных локальных команд (например npm test, npm run build, git status):',
    `{
  "summary": "Описание шагов релиза",
  "commands": ["npm test", "npm run build"],
  "rollback": "git revert HEAD"
}`,
  ].join('\n\n')
}

export function buildMonitoringPrompt(logsText: string): string {
  return [
    'Проанализируй логи / сообщение об ошибке с учётом приложенных фрагментов кода репозитория (RAG).',
    `Логи / проблема:\n${logsText}`,
    JSON_ONLY,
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
