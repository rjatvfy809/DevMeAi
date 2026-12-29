import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'

async function startBridge(t, cwd, env = {}) {
  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs')], {
    cwd, env: { ...process.env, DEVMEAI_BRIDGE_PORT: '0', DEVMEAI_BRIDGE_TOKEN: '', ...env },
  })
  t.after(() => child.kill())
  const [line] = await Promise.race([once(child.stdout, 'data'), once(child.stderr, 'data')])
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  const token = String(line).match(/Token: (\w+)/)?.[1]
  assert.ok(url && token, String(line))
  return { url, headers: { 'X-DevMeAi-Token': token } }
}

async function tempRepo(t) {
  const base = await mkdtemp(join(tmpdir(), 'devmeai-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const cwd = join(base, 'repo')
  await mkdir(cwd)
  execFileSync('git', ['init', '-q'], { cwd })
  return { base, cwd }
}

const exists = file => access(file).then(() => true, () => false)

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
  const { url, headers } = await startBridge(t, cwd)
  const commit = async changes => (await fetch(url + '/git/commit', {
    method: 'POST', headers, body: JSON.stringify({ message: 'task', changes }),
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

test('bridge rejects requests without its token', { timeout: 15000 }, async t => {
  const { cwd } = await tempRepo(t)
  const { url, headers } = await startBridge(t, cwd)
  const post = (path, extra) => fetch(url + path, {
    method: 'POST', headers: { Origin: 'http://localhost:9999', ...extra },
    body: JSON.stringify({ command: 'echo ran > marker', message: 'm', paths: ['a'], changes: [{ path: 'a', content: 'x' }] }),
  })
  for (const path of ['/devops/run', '/git/commit', '/files/read', '/logs']) {
    assert.equal((await post(path)).status, 401, path)
    assert.equal((await post(path, { 'X-DevMeAi-Token': 'wrong' })).status, 401, path)
  }
  assert.equal(await exists(join(cwd, 'marker')), false)
  assert.equal(await exists(join(cwd, 'a')), false)

  const health = async extra => (await fetch(url + '/health', { headers: extra })).json()
  assert.deepEqual(await health({}), { ok: true, authorized: false })
  assert.equal((await health(headers)).authorized, true)
  assert.equal((await post('/devops/run', headers)).status, 200)
  assert.equal(await exists(join(cwd, 'marker')), true)
})

test('bridge keeps writes out of .git and symlinks', { timeout: 15000 }, async t => {
  const { base, cwd } = await tempRepo(t)
  const outside = join(base, 'outside')
  await mkdir(outside)
  await writeFile(join(outside, 'secret'), 'keep')
  await symlink(outside, join(cwd, 'link'))
  await symlink(join(outside, 'secret'), join(cwd, 'filelink'))
  await symlink(join(outside, 'missing'), join(cwd, 'dangling'))
  const config = await readFile(join(cwd, '.git', 'config'), 'utf8')
  const { url, headers } = await startBridge(t, cwd)
  const paths = ['.git/config', 'x/../.GIT/config', '.git/hooks/pre-commit', 'link/new', 'filelink', 'dangling', '../outside/secret']
  for (const path of paths) {
    const response = await fetch(url + '/git/commit', {
      method: 'POST', headers, body: JSON.stringify({ message: 'm', changes: [{ path: 'ok', content: 'ok' }, { path, content: 'bad' }] }),
    })
    assert.equal(response.status, 400, path)
  }
  assert.equal(await readFile(join(cwd, '.git', 'config'), 'utf8'), config)
  assert.equal(await readFile(join(outside, 'secret'), 'utf8'), 'keep')
  assert.equal(await exists(join(outside, 'new')), false)
  assert.equal(await exists(join(outside, 'missing')), false)
  assert.equal(await exists(join(cwd, 'ok')), false)
})

test('bridge returns whole files but not ignored or protected ones', { timeout: 15000 }, async t => {
  const { cwd } = await tempRepo(t)
  const text = 'line one\n  line two\n'.repeat(2000)
  await writeFile(join(cwd, 'big.ts'), text)
  await writeFile(join(cwd, '.gitignore'), '.env\n')
  await writeFile(join(cwd, '.env'), 'SECRET=1')
  const { url, headers } = await startBridge(t, cwd)
  const response = await fetch(url + '/files/read', {
    method: 'POST', headers, body: JSON.stringify({ paths: ['big.ts', 'new.ts', '.env', '.git/config'] }),
  })
  const { files } = await response.json()
  assert.equal(files[0].content, text)
  assert.equal(files[1].content, null)
  for (const file of files.slice(2)) {
    assert.equal(file.content, undefined, file.path)
    assert.ok(file.error, file.path)
  }
})

test('bridge stops the whole command tree on timeout', { timeout: 15000, skip: process.platform === 'win32' }, async t => {
  const { cwd } = await tempRepo(t)
  const { url, headers } = await startBridge(t, cwd, { DEVMEAI_COMMAND_TIMEOUT_MS: '500' })
  const run = async command => (await fetch(url + '/devops/run', {
    method: 'POST', headers, body: JSON.stringify({ command }),
  })).json()
  for (const command of ['sleep 2; echo late > marker', '(trap "" TERM; sleep 2; echo late > marker) >/dev/null 2>&1 & sleep 9']) {
    const started = Date.now()
    const result = await run(command)
    assert.equal(result.ok, false, command)
    assert.match(result.output, /timeout/)
    assert.ok(Date.now() - started < 1900, `${command}: ${Date.now() - started} ms`)
  }
  await new Promise(done => setTimeout(done, 2500))
  assert.equal(await exists(join(cwd, 'marker')), false)
})
