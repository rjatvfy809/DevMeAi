import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseArchitectPlan,
  parseDeveloperOutput,
  parseMonitoringReport,
  parseReleasePlan,
  parseVerdict,
} from './src/features/pipeline/services/protocol.ts'
import { buildPatchContent, parseUnifiedDiff } from './src/features/pipeline/services/diff.ts'
import {
  normalizeRestoredSnapshot,
  parseSnapshot,
  serializeSnapshot,
} from './src/features/pipeline/services/checkpoint.ts'

test('parseArchitectPlan parses fenced JSON and falls back cleanly on plain text', () => {
  const jsonReply = [
    '```json',
    JSON.stringify({
      requirements: ['Пользователь может войти'],
      tasks: [{ id: 'T1', title: 'Форма входа', description: 'Добавить компонент', files: ['src/Login.vue'] }],
      qaChecks: [{ id: 'QA1', title: 'Неверный пароль', criteria: 'Показана ошибка' }],
    }),
    '```',
  ].join('\n')

  const plan = parseArchitectPlan(jsonReply)
  assert.equal(plan.requirements.length, 1)
  assert.equal(plan.tasks[0].id, 'T1')
  assert.deepEqual(plan.tasks[0].files, ['src/Login.vue'])
  assert.equal(plan.qaChecks[0].id, 'QA1')

  const fallback = parseArchitectPlan('Просто текстовый план')
  assert.equal(fallback.tasks.length, 1)
  assert.equal(fallback.tasks[0].description, 'Просто текстовый план')
})

test('parseDeveloperOutput extracts file changes, diff and optional full content', () => {
  const output = '```json\n{"changes":[{"taskId":"T1","path":"src/a.ts","summary":"Fix","diff":"@@ -1 +1 @@\\n-a\\n+b","content":"export const x = 1"}]}\n```'
  const changes = parseDeveloperOutput(output, 'T1')
  assert.equal(changes.length, 1)
  assert.equal(changes[0].path, 'src/a.ts')
  assert.equal(changes[0].content, 'export const x = 1')
})

test('parseVerdict, parseReleasePlan and parseMonitoringReport handle structured responses', () => {
  const verdict = parseVerdict('{"approved":false,"summary":"Есть баг","issues":["Нет валидации"]}')
  assert.equal(verdict.approved, false)
  assert.deepEqual(verdict.issues, ['Нет валидации'])

  const release = parseReleasePlan('{"summary":"Релиз","commands":["npm test","npm run build"],"rollback":"git revert HEAD"}')
  assert.deepEqual(release.commands, ['npm test', 'npm run build'])

  const report = parseMonitoringReport(
    '{"severity":"P1","rootCause":"Null ref","files":["src/a.ts"],"workaround":"Reload","followUpTask":"Fix null ref"}',
  )
  assert.equal(report.severity, 'P1')
  assert.equal(report.followUpTask, 'Fix null ref')
})

test('parseUnifiedDiff classifies diff lines and buildPatchContent wraps headers', () => {
  const lines = parseUnifiedDiff('--- a/f.ts\n+++ b/f.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n ctx')
  assert.deepEqual(
    lines.map((l) => l.kind),
    ['meta', 'meta', 'hunk', 'del', 'add', 'ctx'],
  )

  const patch = buildPatchContent([{ path: 'src/f.ts', summary: 'Update', diff: '@@ -1 +1 @@\n-a\n+b' }])
  assert.match(patch, /^diff --git a\/src\/f\.ts b\/src\/f\.ts/)
})

test('checkpoint serialization, parsing and interrupted stage recovery', () => {
  const snapshot = {
    version: 1,
    savedAt: 1700000000000,
    stage: 'developing',
    userPrompt: 'Добавить тёмную тему',
    requirements: [{ id: 'R1', text: 'Поддержать переключатель', met: true }],
    tasks: [{ id: 'T1', title: 'Стили', description: 'Обновить CSS', files: ['src/styles/tokens.css'], selected: true }],
    qaChecks: [{ id: 'QA1', title: 'Проверка', criteria: 'Переключатель работает', selected: true }],
    changes: [],
    reviewCycle: 1,
    qaCycle: 0,
    commitMessage: 'feat: dark theme',
    releaseLogs: [],
    monitoringInput: '',
  }

  const restored = parseSnapshot(serializeSnapshot(snapshot))
  assert.ok(restored)
  assert.equal(restored.stage, 'plan_review')
  assert.equal(restored.interruptedStage, 'developing')
  assert.equal(restored.tasks[0].id, 'T1')

  const acceptanceRestored = normalizeRestoredSnapshot({ ...snapshot, stage: 'acceptance' })
  assert.equal(acceptanceRestored.stage, 'acceptance')
  assert.equal(acceptanceRestored.interruptedStage, undefined)
  assert.equal(parseSnapshot('not json'), null)
})

test('a damaged checkpoint keeps only whole records', () => {
  const task = { id: 'T1', title: 't', description: 'd', files: ['a.ts', 7], selected: true }
  const restored = parseSnapshot(JSON.stringify({
    version: 1,
    stage: 'acceptance',
    requirements: [null, 5, { id: 'R1', text: 'ok' }],
    tasks: [null, 'x', task],
    changes: [{ path: 'a.ts' }, null],
    reviewVerdict: 'да',
    releasePlan: { summary: 's', rollback: 'r', commands: 'rm' },
  }))

  assert.deepEqual(restored.requirements.map((item) => item.id), ['R1'])
  assert.deepEqual(restored.tasks.map((item) => item.files), [['a.ts']])
  assert.deepEqual(restored.changes, [])
  assert.equal(restored.reviewVerdict, undefined)
  assert.deepEqual(restored.releasePlan.commands, [])
})

test('a checkpoint with an unknown stage is ignored', () => {
  assert.equal(parseSnapshot('{"version":1,"stage":"done"}'), null)
})
