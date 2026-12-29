import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  parseArchitectPlan,
  parseDeveloperOutput,
  parseMonitoringReport,
  parseReleasePlan,
  parseVerdict,
} from './src/features/pipeline/services/protocol.ts'
import {
  buildAcceptancePrompt,
  buildArchitectPrompt,
  buildDeveloperPrompt,
  buildDevOpsPrompt,
  buildMonitoringPrompt,
  buildQaPrompt,
  buildReviewerPrompt,
} from './src/features/pipeline/services/prompts.ts'
import { buildPatchContent, createUnifiedDiff } from './src/features/pipeline/services/diff.ts'
import { loadSources, locateFile, resolveChanges, verifyTargets } from './src/features/pipeline/services/sources.ts'
import { applyChangesToDirectory } from './src/features/pipeline/services/workspaceWriter.ts'

test('developer output keeps content with code fences inside', () => {
  const content = '# T\n```bash\nnpm i\n```\n{ не JSON }\n'
  const reply = `Пример: {"a":1}\n\`\`\`json\n${JSON.stringify({ changes: [{ path: 'README.md', content }] })}\n\`\`\``
  assert.equal(parseDeveloperOutput(reply)[0].content, content)
})

test('parseVerdict approves only an explicit approved: true', () => {
  for (const reply of ['{}', '{"approved":"true"}', 'Отклоняю изменения.', 'I reject this.', '```json\n{"approved": tru']) {
    assert.equal(parseVerdict(reply).approved, false, reply)
  }
  assert.equal(parseVerdict('```json\n{"approved":true,"issues":[]}\n```').approved, true)
  assert.equal(parseVerdict('Формат {"approved":true}. Итог: {"approved":false}').approved, false)
})

test('generated diff is applied by git exactly', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'devmeai-diff-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q'], { cwd: dir })

  let seed = 1
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  const text = () => {
    const lines = Array.from({ length: random(40) }, () => ['', 'a', 'b', '-- x', '++ y', 'c\r'][random(6)])
    return lines.join('\n') + (random(2) ? '\n' : '')
  }
  const edit = (source) => {
    const lines = source.split('\n')
    for (let i = random(4) + 1; i > 0; i--) lines.splice(random(lines.length + 1), random(3), ...['n', ''].slice(random(3)))
    return lines.join('\n')
  }

  const cases = [
    ['keep tail blank\n\nx\n\n', 'keep tail blank\n\ny\n\n'],
    ['a\nb\n', 'a\nb'],
    ['', 'first\n'],
    ['last\n', ''],
    [null, 'new\nfile\n'],
    [null, ''],
  ]
  for (let i = 0; i < 200; i++) {
    const before = text()
    cases.push([before, edit(before)])
  }

  for (const [index, [before, after]] of cases.entries()) {
    if (before === after) continue
    const path = `f ${index}.txt`
    if (before !== null) writeFileSync(join(dir, path), before)
    const patch = buildPatchContent([{ path, summary: 's', diff: createUnifiedDiff(path, before, after) }])
    writeFileSync(join(dir, 'change.patch'), patch)
    execFileSync('git', ['apply', '--whitespace=nowarn', 'change.patch'], { cwd: dir, stdio: 'pipe' })
    assert.equal(readFileSync(join(dir, path), 'utf8'), after, JSON.stringify({ before, after, patch }))
  }
})

const workspace = (files) => ({ rootNames: ['proj'], read: async (path) => files.get(path) ?? null })
const change = (path, content) => ({ path, summary: 's', diff: '+model text', content })

test('resolveChanges shows the real diff and blocks files the developer has not seen', async () => {
  const files = new Map([['src/a.ts', 'one\r\ntwo\r\n'], ['src/b.ts', 'b\n'], ['.env', 'KEY=1\n']])
  assert.equal((await locateFile('proj/src/a.ts', workspace(files))).path, 'src/a.ts')

  const { changes, missing } = await resolveChanges(
    [change('proj/src/a.ts', 'one\n2'), change('src/b.ts', 'x'), change('.env', 'x'), change('src/new.ts', 'n\n')],
    workspace(files),
    new Map([['src/a.ts', 'one\r\ntwo\r\n']]),
  )
  const [a, b, env, created] = changes

  assert.equal(a.content, 'one\r\n2\r\n')
  assert.match(a.diff, /-two\r\n\+2\r/)
  assert.equal(b.content, undefined)
  assert.ok(b.blocked)
  assert.equal(env.content, undefined)
  assert.doesNotMatch(env.diff, /KEY/)
  assert.equal(created.original, null)
  assert.deepEqual(missing, ['src/b.ts'])
})

test('files that would be damaged by a text rewrite are never sent or written', async () => {
  const files = new Map([['doc.pdf', '%PDF-1.7 text'], ['cp1251.txt', '\uFFFD\uFFFD\n'], ['ok.ts', 'ok\n']])
  const seen = new Map()
  await loadSources([...files.keys()], workspace(files), seen)
  assert.deepEqual([...seen.keys()], ['ok.ts'])
  const { changes } = await resolveChanges(
    ['doc.pdf', 'cp1251.txt'].map((path) => ({ path, content: 'new', diff: '', summary: '' })),
    workspace(files),
    seen,
  )
  assert.ok(changes.every((item) => item.content === undefined && item.blocked))
})

test('files with secrets are neither sent to roles nor rewritten', async () => {
  const files = new Map([
    ['config/credentials.json', '{"a":1}\n'],
    ['.env.json', '{"b":2}\n'],
    ['src/secrets.ts', 'export {}\n'],
  ])
  const seen = new Map()
  await loadSources([...files.keys()], workspace(files), seen)
  assert.deepEqual([...seen.keys()], ['src/secrets.ts'])

  const { changes, missing } = await resolveChanges(
    [{ path: 'config/credentials.json', content: '{}\n' }],
    workspace(files),
    seen,
  )
  assert.ok(changes[0].blocked)
  assert.equal(changes[0].diff, undefined)
  assert.equal(changes[0].original, undefined)
  assert.deepEqual(missing, [])
})

test('two different rewrites of one file are not written', async () => {
  const { changes } = await resolveChanges(
    [change('new.ts', '1'), change('proj/new.ts', '2')],
    workspace(new Map()),
    new Map(),
  )
  assert.ok(changes.every((item) => item.content === undefined && item.blocked))
})

test('verifyTargets refuses to overwrite a file that changed or was never read', async () => {
  const files = new Map([['a.ts', 'edited by user']])
  const prepared = { ...change('a.ts', 'new'), original: 'old' }
  await assert.rejects(verifyTargets([prepared], workspace(files)), /изменился/)
  await assert.rejects(verifyTargets([change('proj/a.ts', 'new')], workspace(files)), /не видел/)
  // повтор после частичной записи проходит
  await verifyTargets([prepared], workspace(new Map([['a.ts', 'new']])))
})

test('a rejection anywhere in the reply beats an approval', () => {
  const rejected = [
    '{"approved": false, "summary": "Не то", "issues": ["x"]}\nОбразец: {"approved": true, "summary": "Решение о приёмке", "issues": []}',
    '{"approved": false}\n```json\n{"approved": true, "summary": "Всё хорошо"}\n```',
    '{"result": {"approved": false}, "approved": true}',
    '{"approved": true}\nНа самом деле "approved": false, потому что это рецепт борща.',
    '{"approved": true}\n{"approved": false, "issues": [сломанный json]}',
  ]
  for (const reply of rejected) {
    const verdict = parseVerdict(reply)
    assert.equal(verdict.approved, false, reply)
    assert.ok(verdict.issues.length, reply)
  }
  assert.equal(parseVerdict('{"approved": true, "summary": "Проверено", "issues": []}').approved, true)
})

test('a model that parrots the prompt back is not taken at its word', () => {
  const plan = { id: 'T1', title: 't', description: 'd', files: [], selected: true }
  const changes = [{ path: 'a.js', summary: 's', diff: '+1' }]

  assert.throws(() => parseArchitectPlan(buildArchitectPrompt('задача')), /образец/)
  assert.deepEqual(parseDeveloperOutput(buildDeveloperPrompt([plan], [])), [])
  for (const prompt of [
    buildReviewerPrompt([plan], changes),
    buildQaPrompt([{ id: 'QA1', title: 'q', criteria: 'c', selected: true }], changes),
    buildAcceptancePrompt([], [plan], changes),
  ]) {
    assert.equal(parseVerdict(prompt).approved, false, prompt.slice(-300))
  }
  assert.throws(() => parseMonitoringReport(buildMonitoringPrompt('logs')), /не по формату/)
  assert.equal(parseReleasePlan(buildDevOpsPrompt([plan], changes, 'итог')).summary, 'План релиза подготовлен.')
})

test('replies that are not about the task are rejected', () => {
  const recipe = 'Возьмите свёклу, капусту и картофель. Варите 40 минут.'
  assert.deepEqual(parseDeveloperOutput(recipe), [])
  assert.deepEqual(parseDeveloperOutput('{"changes": "нет"}'), [])
  assert.deepEqual(parseDeveloperOutput(`- свёкла\n- капуста\n${recipe}`), [])
  assert.throws(() => parseMonitoringReport(recipe), /не по формату/)
  assert.throws(() => parseArchitectPlan('  '), /пустой/)
  assert.equal(parseDeveloperOutput('```diff\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n```')[0].path, 'proposed-changes.diff')
})

test('plan and release lists are cleaned before they become buttons and keys', () => {
  const plan = parseArchitectPlan(
    JSON.stringify({
      requirements: [1, 'ok', null],
      tasks: [{ id: 'T1', title: 'a' }, { id: 'T1', title: 'b' }, { id: 7, title: 'c' }, null, {}],
      qaChecks: [{ id: 'QA1', title: 'x' }, { id: 'QA1', title: 'y' }],
    }),
  )
  assert.deepEqual(plan.tasks.map((task) => task.title), ['a', 'b', 'c'])
  assert.equal(new Set(plan.tasks.map((task) => task.id)).size, 3)
  assert.equal(new Set(plan.qaChecks.map((check) => check.id)).size, 2)
  assert.deepEqual(plan.requirements.map((item) => item.text), ['ok'])

  const release = parseReleasePlan(
    JSON.stringify({
      commands: ['npm test', 'npm test', {}, null, '', 'a\nb', 'x\u202Ey', 'z'.repeat(201), ...Array.from({ length: 20 }, (_, i) => `echo ${i}`)],
    }),
  )
  assert.equal(release.commands.length, 10)
  assert.equal(release.commands[0], 'npm test')
  assert.equal(release.commands[1], 'echo 0')
})

test('files that run by themselves are neither sent to the model nor written', async () => {
  const files = new Map([['.github/workflows/ci.yml', 'on: push\n'], ['src/a.ts', 'a\n']])
  const seen = new Map()
  await loadSources([...files.keys()], workspace(files), seen)
  assert.deepEqual([...seen.keys()], ['src/a.ts'])

  const { changes, missing } = await resolveChanges(
    [change('.github/workflows/ci.yml', 'on: pull_request\n'), change('proj/.Husky/pre-commit', 'rm\n'), change('src/a.ts', 'b\n')],
    workspace(files),
    seen,
  )
  assert.deepEqual(missing, [])
  assert.deepEqual(changes.map((item) => Boolean(item.blocked)), [true, true, false])
  assert.equal(changes[0].content, undefined)
  assert.match(changes[0].diff, /\+on: pull_request/)
})

test('changes that would overwrite each other or hide their real name are blocked', async () => {
  const { changes } = await resolveChanges(
    ['clash', 'clash/inner.js', 'twin//n.js', 'twin/./n.js', 'evil\u202egpj.js', 'zero\u200bwidth', 'fine.js']
      .map((path) => change(path, 'x')),
    workspace(new Map()),
    new Map(),
  )
  assert.deepEqual(changes.filter((item) => item.content !== undefined).map((item) => item.path), ['fine.js'])
  assert.equal(changes[4].path, 'evil⟨U+202E⟩gpj.js')
  assert.equal(changes[4].diff, '')
})

// Папка в памяти вместо File System Access API; failOn — файл, запись в который не удаётся.
function fakeFolder(tree, failOn) {
  const missing = () => new DOMException('no entry', 'NotFoundError')
  const file = (name) => ({
    getFile: async () => new Blob([tree.get(name)]),
    createWritable: async () => {
      let next
      return {
        write: async (data) => {
          if (name === failOn) throw new Error('disk full')
          next = typeof data === 'string' ? data : new TextDecoder().decode(data)
        },
        close: async () => { tree.set(name, next) },
        abort: async () => {},
      }
    },
  })
  return {
    queryPermission: async () => 'granted',
    getDirectoryHandle: async (name, options) => {
      if (!tree.has(name)) {
        if (!options?.create) throw missing()
        tree.set(name, new Map())
      }
      return fakeFolder(tree.get(name), failOn)
    },
    getFileHandle: async (name, options) => {
      if (!tree.has(name)) {
        if (!options?.create) throw missing()
        tree.set(name, '')
      }
      return file(name)
    },
    removeEntry: async (name) => { tree.delete(name) },
  }
}

test('a failed folder write leaves the project as it was', async () => {
  const tree = new Map([['keep.js', 'old']])
  const changes = ['keep.js', 'deep/er/new.js', 'broken.js'].map((path) => change(path, 'new'))
  await assert.rejects(applyChangesToDirectory(fakeFolder(tree, 'broken.js'), changes), /disk full.*прежнее состояние/)
  assert.deepEqual([...tree], [['keep.js', 'old']])

  await assert.rejects(
    applyChangesToDirectory(fakeFolder(tree), [change('clash', 'x'), change('clash/inner.js', 'y')]),
    /как файл и как папка/,
  )
  assert.deepEqual([...tree], [['keep.js', 'old']])
  assert.deepEqual((await applyChangesToDirectory(fakeFolder(tree), changes)).written, changes.map((item) => item.path))
})
