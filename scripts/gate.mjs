// Gives access to the protected files of the published site: a proof-of-work
// "not a robot" check, then one request to Puter or Polza.ai with the visitor's
// own token to make sure the sign-in is real. nginx asks /api/gate/check before
// serving a protected file. Runs behind nginx on 127.0.0.1.
// Tokens and client addresses are never stored or logged.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const COOKIE = 'devmeai_gate'
const CHALLENGE_MS = 2 * 60_000
const SESSION_MS = 12 * 60 * 60_000
const MAX_BODY_BYTES = 8192
const MAX_CHECKS_PER_MINUTE = 300
const PROVIDER_TIMEOUT_MS = 10_000
const TOKEN = /^[\x21-\x7e]{1,4096}$/

/** A success answer alone is not enough: the body must be the user's own data. */
const PROVIDERS = {
  puter: {
    url: 'https://api.puter.com/whoami',
    signedIn: (body) => typeof body?.uuid === 'string' || typeof body?.username === 'string',
  },
  polza: {
    url: 'https://polza.ai/api/v1/balance',
    signedIn: (body) => body?.amount !== undefined,
  },
}

export function leadingZeroBits(bytes) {
  let bits = 0
  for (const byte of bytes) {
    if (byte === 0) {
      bits += 8
      continue
    }
    return bits + Math.clz32(byte) - 24
  }
  return bits
}

export function createGate({
  secret = randomBytes(32),
  bits = 16,
  fetcher = fetch,
  now = Date.now,
} = {}) {
  const used = new Map()
  let minute = 0
  let checks = 0

  const sign = (purpose, value) =>
    createHmac('sha256', secret).update(`${purpose}:${value}`).digest('base64url')

  /** The signed value, if the signature is ours and it has not expired. */
  function open(purpose, signed) {
    const cut = String(signed).lastIndexOf('.')
    if (cut < 0) return null
    const value = signed.slice(0, cut)
    const given = Buffer.from(signed.slice(cut + 1))
    const expected = Buffer.from(sign(purpose, value))
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
    return Number(value.split('.')[0]) > now() ? value : null
  }

  const seal = (purpose, value) => `${value}.${sign(purpose, value)}`

  function hasSession(header = '') {
    return header.split(';').some((part) => {
      const [name, value] = part.trim().split('=')
      return name === COOKIE && Boolean(value && open('session', value))
    })
  }

  function spend(challenge, nonce) {
    const value = open('challenge', challenge)
    if (!value) return false
    const digest = createHash('sha256').update(`${challenge}:${nonce}`).digest()
    if (leadingZeroBits(digest) < bits) return false
    for (const [key, expires] of used) if (expires <= now()) used.delete(key)
    if (used.has(value)) return false
    used.set(value, Number(value.split('.')[0]))
    return true
  }

  async function verify(provider, token) {
    const { url, signedIn } = PROVIDERS[provider]
    try {
      const response = await fetcher(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      })
      if (response.status === 401 || response.status === 403) return 403
      if (!response.ok) return 502
      return signedIn(await response.json()) ? 204 : 403
    } catch {
      return 502
    }
  }

  function readBody(req) {
    return new Promise((resolve) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        size += chunk.length
        if (size <= MAX_BODY_BYTES) chunks.push(chunk)
      })
      req.on('end', () => {
        resolve(size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8'))
      })
      req.on('error', () => resolve(null))
    })
  }

  async function openSession(req) {
    if (!String(req.headers['content-type']).startsWith('application/json')) return 415
    const body = await readBody(req)
    if (body === null) return 413

    let data
    try {
      data = JSON.parse(body)
    } catch {
      return 400
    }
    const { challenge, nonce, provider, token } = data ?? {}
    const valid =
      typeof challenge === 'string' &&
      Number.isSafeInteger(nonce) &&
      typeof provider === 'string' &&
      Object.hasOwn(PROVIDERS, provider) &&
      typeof token === 'string' &&
      TOKEN.test(token)
    if (!valid) return 400
    if (!spend(challenge, nonce)) return 403

    const current = Math.floor(now() / 60_000)
    if (current !== minute) {
      minute = current
      checks = 0
    }
    if (++checks > MAX_CHECKS_PER_MINUTE) return 429

    return verify(provider, token)
  }

  const server = createServer(async (req, res) => {
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, {
        'Cache-Control': 'no-store',
        Connection: 'close',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      })
      res.end(body ? JSON.stringify(body) : undefined)
    }

    if (req.url === '/api/gate/check') {
      return reply(hasSession(req.headers.cookie) ? 204 : 401)
    }
    const route = `${req.method} ${req.url}`
    if (route !== 'GET /api/gate/challenge' && route !== 'POST /api/gate/session') {
      return reply(404)
    }
    // Browsers set this header themselves; plain scripts and other sites fail here.
    if (req.headers['sec-fetch-site'] !== 'same-origin') return reply(403)

    if (req.method === 'GET') {
      const expires = now() + CHALLENGE_MS
      const value = `${expires}.${randomBytes(16).toString('base64url')}`
      return reply(200, { challenge: seal('challenge', value), bits })
    }

    const status = await openSession(req)
    if (status !== 204) return reply(status)
    const session = seal('session', `${now() + SESSION_MS}`)
    reply(204, undefined, {
      'Set-Cookie': `${COOKIE}=${session}; Max-Age=${SESSION_MS / 1000}; Path=/; HttpOnly; Secure; SameSite=Strict`,
    })
  })

  server.requestTimeout = 15_000
  server.headersTimeout = 5_000
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.GATE_PORT || 4179)
  const secret = process.env.GATE_SECRET || undefined
  createGate({ secret }).listen(port, '127.0.0.1', () => {
    console.log(`Gate: http://127.0.0.1:${port}/api/gate/`)
  })
}
