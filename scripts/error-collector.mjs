// Receives error reports from the published site and appends them to a JSONL file.
// Runs behind nginx on 127.0.0.1. It never reads or stores client addresses.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const PATH = '/api/client-error'
const MAX_BODY_BYTES = 4096
const MAX_PER_MINUTE = 120

const AREAS = ['vue', 'window', 'promise', 'boundary', 'ai', 'index', 'pipeline', 'chat']
const SYSTEMS = ['Android', 'iOS', 'Windows', 'macOS', 'Linux', 'other']
const PROVIDERS = ['puter', 'polza']
const NAME = /^[A-Za-z]{1,40}$/
const BROWSER = /^(other|[A-Za-z]{2,20} \d{1,4})$/
const FRAME = /^assets\/[A-Za-z0-9_.-]{1,120}\.m?js:\d{1,7}:\d{1,7}$/

const isFrame = (value) => typeof value === 'string' && FRAME.test(value)

const FIELDS = {
  area: (value) => AREAS.includes(value),
  name: (value) => typeof value === 'string' && NAME.test(value),
  frames: (value) => Array.isArray(value) && value.length <= 10 && value.every(isFrame),
  browser: (value) => typeof value === 'string' && BROWSER.test(value),
  os: (value) => SYSTEMS.includes(value),
  status: (value) => value === undefined || (Number.isInteger(value) && value >= 100 && value <= 599),
  provider: (value) => value === undefined || PROVIDERS.includes(value),
}

/** Returns the report rebuilt from known fields, or null if anything does not match. */
export function parseReport(body) {
  let data
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  if (Object.keys(data).some((key) => !Object.hasOwn(FIELDS, key))) return null
  const report = {}
  for (const [key, valid] of Object.entries(FIELDS)) {
    if (!valid(data[key])) return null
    if (data[key] !== undefined) report[key] = data[key]
  }
  return report
}

export function createCollector({ file, maxFileBytes = 10 * 1024 * 1024, now = () => new Date() }) {
  mkdirSync(dirname(file), { recursive: true })
  let minute = 0
  let accepted = 0

  function store(report) {
    let size = 0
    try {
      size = statSync(file).size
    } catch {
      // The file does not exist yet.
    }
    if (size >= maxFileBytes) renameSync(file, `${file}.1`)
    appendFileSync(file, `${JSON.stringify({ time: now().toISOString(), ...report })}\n`)
  }

  const server = createServer((req, res) => {
    const reply = (status) => {
      res.writeHead(status, { Connection: 'close' })
      res.end()
    }
    if (req.url !== PATH) return reply(404)
    if (req.method !== 'POST') return reply(405)
    // Browsers set this header themselves; plain scripts and other sites fail here.
    if (req.headers['sec-fetch-site'] !== 'same-origin') return reply(403)
    if (!String(req.headers['content-type']).startsWith('application/json')) return reply(415)

    const current = Math.floor(now().getTime() / 60_000)
    if (current !== minute) {
      minute = current
      accepted = 0
    }
    if (++accepted > MAX_PER_MINUTE) return reply(429)

    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size <= MAX_BODY_BYTES) chunks.push(chunk)
    })
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) return reply(413)
      const report = parseReport(Buffer.concat(chunks).toString('utf8'))
      if (!report) return reply(400)
      try {
        store(report)
      } catch (error) {
        console.error('Cannot write the report:', error.message)
        return reply(500)
      }
      reply(204)
    })
  })
  // A report is tiny: a client that sends it slowly is not the site.
  server.requestTimeout = 10_000
  server.headersTimeout = 5_000
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.ERROR_PORT || 4178)
  const file = resolve(process.env.ERROR_LOG || 'logs/client-errors.jsonl')
  createCollector({ file }).listen(port, '127.0.0.1', () => {
    console.log(`Error reports: http://127.0.0.1:${port}${PATH} -> ${file}`)
  })
}
