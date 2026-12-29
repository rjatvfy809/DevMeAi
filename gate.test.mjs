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

const answer = (status, body) => new Response(JSON.stringify(body), { status })

async function withGate(options, run) {
  const calls = []
  let time = 1_000_000
  const clock = { now: () => time, pass: (ms) => (time += ms) }
  const server = createGate({
    secret: 'test-only',
    bits: BITS,
    now: clock.now,
    fetcher: async (url, init) => {
      calls.push({ url, authorization: init.headers.Authorization })
      return options.provider?.(url) ?? answer(200, { uuid: 'u-1', amount: 0 })
    },
  })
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
  const login = async (provider = 'puter', token = 'visitor-token') => {
    const value = await challenge()
    return session({ challenge: value, nonce: solve(value), provider, token })
  }
  const check = async (cookie) =>
    (await fetch(`${base}/check`, { headers: cookie ? { Cookie: cookie } : {} })).status

  try {
    await run({ base, calls, clock, challenge, session, login, check })
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

test('a real sign-in gets a cookie that opens the files until it expires', () =>
  withGate({}, async ({ calls, clock, login, check }) => {
    assert.equal(await check(), 401)
    for (const provider of ['puter', 'polza']) {
      const response = await login(provider)
      assert.equal(response.status, 204)
      const cookie = response.headers.get('set-cookie')
      assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/)
      assert.equal(await check(`theme=dark; ${cookie.split(';')[0]}`), 204)
    }
    assert.deepEqual(
      calls.map((call) => call.url),
      ['https://api.puter.com/whoami', 'https://polza.ai/api/v1/balance'],
    )
    assert.equal(calls[0].authorization, 'Bearer visitor-token')

    const cookie = (await login()).headers.get('set-cookie').split(';')[0]
    clock.pass(13 * 60 * 60_000)
    assert.equal(await check(cookie), 401)
  }))

test('a forged or altered cookie is refused', () =>
  withGate({}, async ({ login, check }) => {
    const cookie = (await login()).headers.get('set-cookie').split(';')[0]
    const [name, value] = cookie.split('=')
    const [expires, signature] = value.split('.')
    assert.equal(await check(`${name}=${Number(expires) + 1}.${signature}`), 401)
    assert.equal(await check(`${name}=${expires}.x`), 401)
    assert.equal(await check(`${name}=9999999999999`), 401)
    assert.equal(await check(`${name}=`), 401)
  }))

test('a made-up token or a provider answer without user data opens nothing', async () => {
  for (const [provider, expected] of [
    [() => answer(401, { error: 'no' }), 403],
    [() => answer(200, {}), 403],
    [() => answer(500, {}), 502],
    [() => new Response('<html>', { status: 200 }), 502],
    [() => Promise.reject(new Error('offline')), 502],
  ]) {
    await withGate({ provider }, async ({ login }) => {
      const response = await login('polza', 'junk')
      assert.equal(response.status, expected)
      assert.equal(response.headers.get('set-cookie'), null)
    })
  }
})

test('the robot check cannot be skipped, reused or outwaited', () =>
  withGate({}, async ({ base, calls, clock, challenge, session }) => {
    const request = { provider: 'puter', token: 'visitor-token' }

    const unsolved = await challenge()
    const wrong = solve(unsolved, (bits) => bits < BITS)
    assert.equal((await session({ ...request, challenge: unsolved, nonce: wrong })).status, 403)

    const solved = await challenge()
    const nonce = solve(solved)
    assert.equal((await session({ ...request, challenge: solved, nonce })).status, 204)
    assert.equal((await session({ ...request, challenge: solved, nonce })).status, 403)

    const stale = await challenge()
    const late = solve(stale)
    clock.pass(3 * 60_000)
    assert.equal((await session({ ...request, challenge: stale, nonce: late })).status, 403)

    const forged = `9999999999999.x.${'a'.repeat(43)}`
    assert.equal((await session({ ...request, challenge: forged, nonce: solve(forged) })).status, 403)

    assert.equal(calls.length, 1, 'the provider is asked only after a solved check')
    assert.equal((await fetch(`${base}/challenge`)).status, 403)
    const foreign = { 'Sec-Fetch-Site': 'cross-site' }
    assert.equal((await session({}, foreign)).status, 403)
  }))

test('malformed requests are refused before the provider is asked', () =>
  withGate({}, async ({ base, calls, session }) => {
    const request = { challenge: 'c', nonce: 1, provider: 'puter', token: 't' }
    assert.equal((await session(request, { 'Content-Type': 'text/plain' })).status, 415)
    assert.equal((await session('not json')).status, 400)
    assert.equal((await session('null')).status, 400)
    assert.equal((await session('a'.repeat(9000))).status, 413)
    for (const broken of [
      { nonce: '1' },
      { nonce: 1.5 },
      { provider: 'other' },
      { provider: '__proto__' },
      { provider: ['puter'] },
      { token: '' },
      { token: 'two words' },
      { token: 'line\r\nbreak' },
      { token: 'x'.repeat(5000) },
      { challenge: null },
    ]) {
      assert.equal((await session({ ...request, ...broken })).status, 400, JSON.stringify(broken))
    }
    assert.equal((await fetch(`${base}/session`)).status, 404)
    assert.equal((await fetch(`${base}/other`)).status, 404)
    assert.equal(calls.length, 0)
  }))
