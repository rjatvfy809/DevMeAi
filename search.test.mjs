import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { indexFiles, rank, readCachedEntries, split } from './src/features/indexing/services/indexer.ts'
import { isIndexableFile, scan } from './src/features/indexing/services/folder.ts'
import { saveMessages, readMessages, deleteMessages } from './src/features/chat/services/messages.ts'

test('cache, file changes, removal and ranking', async () => {
  const doc = (text, lastModified) => new File([text], 'a.txt', { lastModified })
  const other = new File(['b'], 'b.txt')
  const build = async (file) => [
    { text: await file.text(), vector: Float32Array.of(file === other ? 1 : 0) },
  ]
  const index = (files) => indexFiles(files, build, () => {})
  const a = doc('a', 1)
  assert.equal((await index([a])).reused, 0)
  const next = await index([a, other])
  assert.equal(next.reused, 1)
  assert.equal(rank(next.entries, Float32Array.of(1))[0].path, 'b.txt')
  const changed = await index([doc('z', 2)])
  assert.equal(changed.entries.length, 1)
  assert.equal(changed.reused, 0)
  assert.equal((await index([doc('zz', 2)])).reused, 0)
  assert.equal(split('a'.repeat(800), 3)[1].page, 3)
})

test('nested paths, separate directory caches and rescanning', async () => {
  const file = new File(['abc'], 'a.txt', { lastModified: 10 })
  const handle = { kind: 'file', name: file.name, getFile: async () => file }
  const children = [handle, { kind: 'file', name: 'skip.png' }]
  const root = {
    name: 'docs',
    values: () => [handle, { kind: 'directory', name: 'sub', values: () => children }],
  }
  const index = async (id) => {
    const { paths } = await scan(root)
    return indexFiles(
      [...paths.keys()],
      async () => [{ text: 'abc', vector: Float32Array.of(1) }],
      () => {},
      paths,
      id,
    )
  }
  handle.getFile = async () => new File(['abc'], 'a.txt', { lastModified: 10 })
  assert.deepEqual(
    (await index('one/')).entries.map((e) => e.path),
    ['docs/a.txt', 'docs/sub/a.txt'],
  )
  assert.equal((await index('one/')).reused, 2)
  assert.equal((await index('two/')).reused, 0)
  children.shift()
  assert.equal((await index('one/')).entries.length, 1)
})

test('chat survives reopening, individual deletion and full cleanup', async () => {
  const items = await saveMessages([
    { author: 'Вы', reply: false, text: 'Привет', files: [new File(['hello'], 'hello.txt')] },
    { author: 'Архитектор', reply: true, text: '...', files: [] },
  ])
  const saved = await readMessages()
  assert.equal(saved[0].text, 'Привет')
  assert.equal(await saved[0].files[0].text(), 'hello')
  await deleteMessages(items[0].id)
  assert.deepEqual(await readMessages(), [items[1]])
  await deleteMessages(null)
  assert.deepEqual(await readMessages(), [])
})

test('session-only indexing neither reads nor writes the persistent cache', async () => {
  const doc = new File(['example'], 'private.txt', { lastModified: 42 })
  const run = (enabled) =>
    indexFiles(
      [doc],
      async () => [{ text: 'example', vector: Float32Array.of(1) }],
      () => {},
      undefined,
      'session/',
      () => enabled,
    )
  assert.equal((await run(false)).entries.length, 1)
  assert.equal((await run(true)).reused, 0)
  assert.equal((await run(false)).reused, 0)
  assert.equal((await run(true)).reused, 1)
})

test('scan ignores dependency and build directories across popular languages', async () => {
  const mkFile = (name) => ({
    kind: 'file',
    name,
    getFile: async () => new File(['content'], name, { lastModified: 1 }),
  })
  const mkDir = (name, items) => ({ kind: 'directory', name, values: () => items })
  const root = mkDir('project', [
    mkFile('README.md'),
    mkFile('package-lock.json'),
    mkDir('src', [mkFile('notes.md'), mkFile('payment.py'), mkFile('App.vue')]),
    mkDir('node_modules', [mkFile('pkg.md')]),
    mkDir('.venv', [mkFile('py.txt')]),
    mkDir('vendor', [mkFile('go.md')]),
    mkDir('target', [mkFile('rust.md')]),
    mkDir('Pods', [mkFile('ios.md')]),
    mkDir('mypkg.egg-info', [mkFile('PKG-INFO.txt')]),
  ])
  const { paths } = await scan(root)
  assert.deepEqual([...paths.values()].sort(), [
    'project/README.md',
    'project/src/App.vue',
    'project/src/notes.md',
    'project/src/payment.py',
  ])
})

test('readCachedEntries restores indexed entries by namespace after reload', async () => {
  const doc = new File(['hello world'], 'guide.md', { lastModified: 100 })
  await indexFiles(
    [doc],
    async () => [{ text: 'hello world', vector: Float32Array.of(0.5, 0.5) }],
    () => {},
    undefined,
    'restore-ns/',
    () => true,
  )
  const restored = await readCachedEntries('restore-ns')
  assert.equal(restored.length, 1)
  assert.equal(restored[0].path, 'guide.md')
  assert.equal(restored[0].chunks[0].text, 'hello world')
})

const SECRET_NAMES = [
  '.env', '.env.local', '.env.production', '.env.json', '.envrc', '.npmrc', 'server.pem', 'tls.key',
  'credentials', 'credentials.json', 'Credentials.JSON', 'credentials-dev.yaml', 'aws_credentials.ini',
  'gcpCredentials.json', 'secrets.yaml', 'secrets.toml', 'secret.yml', 'secretsProd.json',
  'clientSecretKey.json',
  'app.secrets.json', 'appSecret.json', 'client_secret_123.apps.googleusercontent.com.json',
  'service-account.json', 'service_account_prod.json', 'serviceAccountKey.json',
  'demo-firebase-adminsdk-abc12-0f9e8d.json', 'secrets.txt', 'secrets.sh',
]

test('files with secrets are not indexable by name', () => {
  for (const name of SECRET_NAMES) assert.equal(isIndexableFile(name), false, name)
})

test('ordinary source and config files stay indexable', () => {
  for (const name of [
    'secrets.ts', 'credentials.ts', 'CredentialsForm.vue', 'secret_manager.py', 'service-account.ts',
    'secrets.md', 'secretary.json', 'serviceaccount.yaml', 'environment.ts', 'env.d.ts',
    'config.json', 'tsconfig.json', 'package.json', 'docker-compose.yml', 'keys.ts', 'Dockerfile',
  ]) {
    assert.equal(isIndexableFile(name), true, name)
  }
})

test('secrets saved by an earlier index are dropped from the cache', async () => {
  const build = async () => [{ text: 'x', vector: Float32Array.of(1) }]
  const files = new Map(
    ['p/credentials.json', 'p/config/.env.json', 'p/secrets.ts'].map((path) => [
      new File(['x'], path.split('/').at(-1), { lastModified: 1 }),
      path,
    ]),
  )
  const index = () => indexFiles([...files.keys()], build, () => {}, files, 'old-ns/')
  assert.equal((await index()).entries.length, 3)

  assert.deepEqual((await readCachedEntries('old-ns')).map((e) => e.path), ['p/secrets.ts'])
  // записи удалены из IndexedDB, а не только скрыты: повторно из кеша берётся лишь код
  assert.equal((await index()).reused, 1)
})
