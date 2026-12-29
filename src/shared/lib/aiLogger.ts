import { reportError } from './errorReport.ts'

export interface AiLogContext {
  requestId: number
  startedAt: number
  provider: string
  model: string
  role?: string
}

export interface AiLogEntry {
  id: number
  direction: 'request' | 'response' | 'error'
  timestamp: string
  provider: string
  model: string
  role?: string
  durationMs?: number
  status?: number
  payload?: unknown
  error?: string
}

const MAX_LOG_ENTRIES = 50
const MAX_DATA_URL_PREVIEW = 64
const SECRET_KEY_PATTERN = /(^|[-_])(access_?token|refresh_?token|auth_?token|token|api[-_]?key|authorization|secret|password)$/i

let nextRequestId = 1
const entries: AiLogEntry[] = []

function shipLogToDisk(entry: unknown): void {
  if (typeof fetch !== 'function' || typeof window === 'undefined') return
  const isDev = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV)
  if (!isDev) return
  void fetch('/api/dev-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
    keepalive: true,
  }).catch(() => {
    // Ignore when dev server middleware is unavailable.
  })
}

function recordEntry(entry: AiLogEntry): void {
  entries.push(entry)
  if (entries.length > MAX_LOG_ENTRIES) {
    entries.shift()
  }
  if (typeof window !== 'undefined') {
    ;(window as Window & { __devmeaiLogs?: AiLogEntry[] }).__devmeaiLogs = entries
  }
  shipLogToDisk(entry)
}

export function logUiError(message: string): void {
  shipLogToDisk({
    direction: 'ui-error',
    timestamp: new Date().toISOString(),
    error: message,
  })
}

export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > MAX_DATA_URL_PREVIEW) {
      return `${value.slice(0, MAX_DATA_URL_PREVIEW)}… [base64 ${value.length} chars]`
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForLog(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]'
      } else if (key === 'data' && typeof val === 'string' && val.length > MAX_DATA_URL_PREVIEW) {
        out[key] = `[base64 ${val.length} chars]`
      } else {
        out[key] = sanitizeForLog(val, depth + 1)
      }
    }
    return out
  }
  return value
}

export function getAiLogs(): readonly AiLogEntry[] {
  return entries
}

export function logAiRequest(meta: {
  provider: string
  model: string
  role?: string
  endpoint?: string
  payload?: unknown
}): AiLogContext {
  const requestId = nextRequestId++
  const startedAt = performance.now()
  const sanitized = sanitizeForLog({
    endpoint: meta.endpoint,
    payload: meta.payload,
  })

  recordEntry({
    id: requestId,
    direction: 'request',
    timestamp: new Date().toISOString(),
    provider: meta.provider,
    model: meta.model,
    role: meta.role,
    payload: sanitized,
  })

  const label = `[DevMeAi AI →] #${requestId} ${meta.provider} · ${meta.model}${meta.role ? ` (${meta.role})` : ''}`
  if (typeof console.groupCollapsed === 'function') {
    console.groupCollapsed(label)
    console.info(sanitized)
    console.groupEnd()
  } else {
    console.info(label, sanitized)
  }

  return {
    requestId,
    startedAt,
    provider: meta.provider,
    model: meta.model,
    role: meta.role,
  }
}

export function logAiResponse(
  ctx: AiLogContext,
  meta: { status?: number; text?: string; raw?: unknown },
): void {
  const durationMs = Math.round(performance.now() - ctx.startedAt)
  const sanitized = sanitizeForLog({
    status: meta.status,
    chars: meta.text?.length ?? 0,
    text: meta.text,
    raw: meta.raw,
  })

  recordEntry({
    id: ctx.requestId,
    direction: 'response',
    timestamp: new Date().toISOString(),
    provider: ctx.provider,
    model: ctx.model,
    role: ctx.role,
    durationMs,
    status: meta.status,
    payload: sanitized,
  })

  const label = `[DevMeAi AI ←] #${ctx.requestId} ${ctx.provider} · ${ctx.model} (${durationMs}ms${meta.status ? `, HTTP ${meta.status}` : ''})`
  if (typeof console.groupCollapsed === 'function') {
    console.groupCollapsed(label)
    console.info(sanitized)
    console.groupEnd()
  } else {
    console.info(label, sanitized)
  }
}

export function logAiError(
  ctx: AiLogContext,
  error: unknown,
  meta?: { status?: number; raw?: unknown },
): void {
  reportError('ai', error, { status: meta?.status, provider: ctx.provider })
  const durationMs = Math.round(performance.now() - ctx.startedAt)
  const message = error instanceof Error ? error.message : String(error)
  const sanitized = sanitizeForLog({
    status: meta?.status,
    error: message,
    raw: meta?.raw,
  })

  recordEntry({
    id: ctx.requestId,
    direction: 'error',
    timestamp: new Date().toISOString(),
    provider: ctx.provider,
    model: ctx.model,
    role: ctx.role,
    durationMs,
    status: meta?.status,
    error: message,
    payload: sanitized,
  })

  console.error(
    `[DevMeAi AI ✖] #${ctx.requestId} ${ctx.provider} · ${ctx.model} (${durationMs}ms${meta?.status ? `, HTTP ${meta.status}` : ''}):`,
    sanitized,
  )
}
