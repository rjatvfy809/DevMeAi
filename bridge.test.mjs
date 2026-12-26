import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'

test('bridge validates the entire batch and commits only task files', { timeout: 15000 }, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'devmeai-test-'))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  t.after(() => rm(cwd, { recursive: true, force: true }))
  git('init', '-q')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  git('config', 'commit.gpgsign', 'false')
  await writeFile(join(cwd, 'a'), 'original')
  git('add', 'a')
  git('commit', '-qm', 'initial')
  await writeFile(join(cwd, 'other'), 'unrelated')
  git('add', 'other')
  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs')], {
    cwd, env: { ...process.env, DEVMEAI_BRIDGE_PORT: '0' },
  })
  t.after(() => child.kill())
  const [line] = await Promise.race([once(child.stdout, 'data'), once(child.stderr, 'data')])
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert.ok(url, String(line))
  const commit = async changes => (await fetch(url + '/git/commit', {
    method: 'POST', body: JSON.stringify({ message: 'task', changes }),
  })).status
  const change = { path: 'a', content: 'текст' }
  assert.equal(await commit([change, { path: 'b', diff: '+hello' }]), 400)
  assert.equal(await readFile(join(cwd, 'a'), 'utf8'), 'original')
  assert.equal(await commit([change, { path: 'b', content: 'new' }]), 200)
  assert.equal(git('show', '--pretty=', '--name-only'), 'a\nb')
  assert.equal(git('diff', '--cached', '--name-only'), 'other')
  assert.equal(await commit([{ path: 'other', content: 'overwrite' }]), 409)
  assert.equal(await readFile(join(cwd, 'other'), 'utf8'), 'unrelated')
})
