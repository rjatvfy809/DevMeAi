import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test, { after, before } from 'node:test'
import { createServer } from 'vite'

const state = { files: new Map(), commits: [], calls: [], authorized: true, reply: () => '' }
globalThis.__flow = state

// Сеть, bridge и модель эмбеддингов заменены заглушками; конвейер настоящий.
const stubs = {
  bridgeClient: `
    const s = globalThis.__flow
    export const checkBridgeHealth = async () => ({ online: true, authorized: s.authorized, cwd: '/work/proj' })
    export const readViaBridge = async (paths) => paths.map((path) => ({ path, content: s.files.get(path) ?? null }))
    export const commitViaBridge = async (message, changes) => { s.commits.push(changes); return { hash: 'h', summary: 'ok' } }
    export const runDevOpsCommand = async () => ({})`,
  polza: `
    const s = globalThis.__flow
    export const connected = () => true
    export const authorize = async () => {}
    export const sendPolza = async (role, history, prompt, files, excerpts, signal) => {
      s.calls.push({ kind: role.kind, excerpts, signal })
      return s.reply(role.kind)
    }`,
  puter: `export const modelFor = () => 'm'
    export const sendChat = async () => ''`,
  // Настоящие тосты держат 20-минутные таймеры и не дают процессу завершиться.
  useToast: `export const pushErrorToast = () => {}`,
  engine: `export const embed = async () => new Float32Array([1])`,
}

let server
let usePipeline

before(async () => {
  server = await createServer({
    root: import.meta.dirname,
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
    plugins: [
      {
        name: 'stubs',
        enforce: 'pre',
        resolveId: (id) => {
          const name = id.split('/').at(-1).replace(/\.ts$/, '')
          return Object.hasOwn(stubs, name) ? `\0stub:${name}` : undefined
        },
        load: (id) => (id.startsWith('\0stub:') ? stubs[id.slice(6)] : undefined),
      },
    ],
  })
  ;({ usePipeline } = await server.ssrLoadModule('/src/features/pipeline/composables/usePipeline.ts'))
})
after(() => server.close())

const ORIGINAL = `export const a = 1\n${'// filler\n'.repeat(900)}export const tail = true\n`
const UPDATED = ORIGINAL.replace('a = 1', 'a = 2')
const approve = '{"approved":true,"summary":"ok","issues":[]}'
const developer = (path, content) => JSON.stringify({ changes: [{ path, content, diff: '+invented', summary: 's' }] })

function pipeline({ developerReply, verdict = approve, files = ['proj/src/a.ts'] }) {
  Object.assign(state, {
    files: new Map([['src/a.ts', ORIGINAL], ['src/b.ts', 'b\n']]),
    commits: [],
    calls: [],
    authorized: true,
    reply: (kind) => {
      if (kind === 'Разработчик') return developerReply ?? developer('proj/src/a.ts', UPDATED)
      return kind === 'Ревьюер' ? verdict : approve
    },
  })
  const roles = ['Разработчик', 'Ревьюер', 'Тестировщик', 'Менеджер продукта', 'DevOps-инженер'].map(
    (kind) => ({ id: kind, kind, name: kind, model: 'polza:m', instructions: '' }),
  )
  const run = usePipeline({
    roles: () => roles,
    entries: () => [],
    directory: () => undefined,
    acceptanceAI: () => true,
    cycleLimits: () => ({ review: 1, testing: 1 }),
  })
  run.tasks.value = [{ id: 'T1', title: 't', description: 'd', files, approved: true, enabled: true, selected: true }]
  return run
}

test('AI acceptance commits, developer sees the whole file, diff is real', async () => {
  const run = pipeline({})
  await run.approvePlanAndExecute()

  assert.equal(run.error.value, '')
  assert.equal(state.commits.length, 1)
  assert.equal(state.commits[0][0].path, 'src/a.ts')
  assert.equal(state.commits[0][0].content, UPDATED)
  assert.ok(state.calls[0].excerpts[0].includes(ORIGINAL))
  assert.match(run.changes.value[0].diff, /-export const a = 1\n\+export const a = 2/)
  assert.doesNotMatch(run.changes.value[0].diff, /invented/)
})

test('accepting twice does not commit again', async () => {
  const run = pipeline({})
  await run.approvePlanAndExecute()
  state.files.set('src/a.ts', UPDATED)
  await run.acceptAndCommit()

  assert.equal(state.commits.length, 1)
  assert.match(run.error.value, /уже приняты/)
})

test('rejected review after the rework limit stops before acceptance', async () => {
  const run = pipeline({ verdict: '{"approved":false,"summary":"bad","issues":["bug"]}' })
  await run.approvePlanAndExecute()

  assert.equal(state.commits.length, 0)
  assert.ok(!state.calls.some((call) => call.kind === 'Менеджер продукта'))
  assert.equal(run.stage.value, 'acceptance')
  assert.match(run.error.value, /не одобрили/)
})

test('an unlisted file is sent to the developer before it can be rewritten', async () => {
  const run = pipeline({ developerReply: developer('src/b.ts', 'B\n'), files: [] })
  await run.approvePlanAndExecute()

  const developerCalls = state.calls.filter((call) => call.kind === 'Разработчик')
  assert.equal(developerCalls.length, 2)
  assert.ok(developerCalls[1].excerpts[0].includes('src/b.ts'))
  assert.equal(state.commits.length, 1)
})

test('a file edited after development is not overwritten', async () => {
  const run = pipeline({})
  state.reply = (kind) => {
    if (kind === 'Разработчик') return developer('src/a.ts', UPDATED)
    if (kind === 'Менеджер продукта') state.files.set('src/a.ts', 'user edit\n')
    return approve
  }
  await run.approvePlanAndExecute()

  assert.equal(state.commits.length, 0)
  assert.match(run.error.value, /изменился/)
})

test('without the bridge token nothing is applied', async () => {
  const run = pipeline({})
  state.authorized = false
  await run.approvePlanAndExecute()

  assert.equal(state.commits.length, 0)
  assert.match(run.error.value, /токен/)
})

test('a timed out model request is aborted', async (t) => {
  const run = pipeline({})
  state.reply = () => new Promise(() => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const done = run.approvePlanAndExecute()
  while (!state.calls.length) await new Promise((next) => setImmediate(next))
  t.mock.timers.tick(90_000)
  await done

  assert.equal(state.calls[0].signal.aborted, true)
  assert.match(run.error.value, /Превышено время/)
})
