import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { createGate, leadingZeroBits } from './scripts/gate.mjs'

const BITS = 8
const SITE = { 'Sec-Fetch-Site': 'same-origin' }

function solve(challenge, matches = (bits) => bits >= BITS) {
  for (let nonce = 0; ; nonce++) {
    const digest = createHash('sha256').update(`${challenge}:${nonce}`).digest()
    if (matches(leadingZeroBits(digest))) return nonce
  }
}

async function withGate(run) {
  let time = 1_000_000
  const clock = { now: () => time, pass: (ms) => (time += ms) }
  const server = createGate({ secret: 'test-only', bits: BITS, now: clock.now })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const base = `http://127.0.0.1:${server.address().port}/api/gate`

  const challenge = async () =>
    (await (await fetch(`${base}/challenge`, { headers: SITE })).json()).challenge
  const session = (body, headers = {}) =>
    fetch(`${base}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...SITE, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const login = async () => {
    const value = await challenge()
    return session({ challenge: value, nonce: solve(value) })
  }
  const check = async (cookie) =>
    (await fetch(`${base}/check`, { headers: cookie ? { Cookie: cookie } : {} })).status

  try {
    await run({ base, clock, challenge, session, login, check })
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

test('a solved robot check gets a cookie that opens the files until it expires', () =>
  withGate(async ({ clock, login, check }) => {
    assert.equal(await check(), 401)
    const response = await login()
    assert.equal(response.status, 204)
    const header = response.headers.get('set-cookie')
    assert.match(header, /HttpOnly; Secure; SameSite=Strict/)
    const cookie = header.split(';')[0]
    assert.equal(await check(`theme=dark; ${cookie}`), 204)
    clock.pass(13 * 60 * 60_000)
    assert.equal(await check(cookie), 401)
  }))

test('a forged or altered cookie is refused', () =>
  withGate(async ({ login, check }) => {
    const cookie = (await login()).headers.get('set-cookie').split(';')[0]
    const [name, value] = cookie.split('=')
    const [expires, signature] = value.split('.')
    assert.equal(await check(`${name}=${Number(expires) + 1}.${signature}`), 401)
    assert.equal(await check(`${name}=${expires}.x`), 401)
    assert.equal(await check(`${name}=9999999999999`), 401)
    assert.equal(await check(`${name}=`), 401)
  }))

test('the robot check cannot be skipped, reused or outwaited', () =>
  withGate(async ({ base, clock, challenge, session }) => {
    const unsolved = await challenge()
    const wrong = solve(unsolved, (bits) => bits < BITS)
    assert.equal((await session({ challenge: unsolved, nonce: wrong })).status, 403)

    const solved = await challenge()
    const nonce = solve(solved)
    assert.equal((await session({ challenge: solved, nonce })).status, 204)
    assert.equal((await session({ challenge: solved, nonce })).status, 403)

    const stale = await challenge()
    const late = solve(stale)
    clock.pass(3 * 60_000)
    assert.equal((await session({ challenge: stale, nonce: late })).status, 403)

    const forged = `9999999999999.x.${'a'.repeat(43)}`
    assert.equal((await session({ challenge: forged, nonce: solve(forged) })).status, 403)

    assert.equal((await fetch(`${base}/challenge`)).status, 403)
    const foreign = { 'Sec-Fetch-Site': 'cross-site' }
    assert.equal((await session({}, foreign)).status, 403)
  }))

test('malformed requests are refused', () =>
  withGate(async ({ base, session }) => {
    const request = { challenge: 'c', nonce: 1 }
    assert.equal((await session(request, { 'Content-Type': 'text/plain' })).status, 415)
    assert.equal((await session('not json')).status, 400)
    assert.equal((await session('null')).status, 400)
    assert.equal((await session('a'.repeat(9000))).status, 413)
    for (const broken of [{ nonce: '1' }, { nonce: 1.5 }, { challenge: null }]) {
      assert.equal((await session({ ...request, ...broken })).status, 400, JSON.stringify(broken))
    }
    assert.equal((await fetch(`${base}/session`)).status, 404)
    assert.equal((await fetch(`${base}/other`)).status, 404)
  }))

test('the sign-in ping asks a model for a short answer with the visitor key', async (t) => {
  const stored = new Map([['devmeai-polza-key', 'test-only-key']])
  globalThis.sessionStorage = {
    getItem: (name) => stored.get(name) ?? null,
    setItem: (name, value) => stored.set(name, value),
    removeItem: (name) => stored.delete(name),
  }
  const calls = []
  let replies = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers })
    const [status, body] = replies.shift()
    return new Response(JSON.stringify(body), { status })
  })
  t.after(() => delete globalThis.sessionStorage)
  const { pingPolza, polzaKey } = await import('./src/features/chat/services/polza.ts')
  assert.equal(polzaKey(), 'test-only-key')

  replies = [[404, {}], [200, { choices: [{ message: { content: 'да' } }] }]]
  await pingPolza()
  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, 'https://polza.ai/api/v1/chat/completions')
  assert.equal(calls[0].body.max_tokens, 16)
  assert.match(calls[0].body.messages[0].content, /одним словом/)
  assert.notEqual(calls[0].body.model, calls[1].body.model)

  replies = [] // сеть недоступна: заглушка бросает, как настоящий fetch
  await assert.rejects(pingPolza(), /Нет ответа от Polza/)

  replies = [[200, {}], [200, { choices: [] }]]
  await assert.rejects(pingPolza(), /не ответила/)
  replies = [[402, {}]]
  await assert.rejects(pingPolza(), /Недостаточно средств/)
  replies = [[401, {}]]
  await assert.rejects(pingPolza(), /Войдите заново/)
  assert.equal(polzaKey(), '')
  assert.equal(stored.size, 0)
})
