import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parseDeveloperOutput, parseVerdict } from './src/features/pipeline/services/protocol.ts'
import { buildPatchContent, createUnifiedDiff } from './src/features/pipeline/services/diff.ts'
import { loadSources, locateFile, resolveChanges, verifyTargets } from './src/features/pipeline/services/sources.ts'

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
