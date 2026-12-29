// Error reports for the published site. They must never carry user data, so a report is built
// from an allowlist: no error messages, file names, function names, prompts or code.

export type ReportArea = 'vue' | 'window' | 'promise' | 'boundary' | 'ai' | 'index' | 'pipeline' | 'chat'

export interface ErrorReport {
  area: ReportArea
  name: string
  /** Positions inside this site's own bundle: `assets/<file>.js:line:column`. */
  frames: string[]
  browser: string
  os: string
  status?: number
  provider?: 'puter' | 'polza'
}

export interface ReportContext {
  origin: string
  userAgent: string
}

export interface ReportDetails {
  status?: number
  provider?: string
}

const ENDPOINT = '/api/client-error'
const OPT_OUT_KEY = 'devmeai-reports-v1'
const MAX_FRAMES = 10
const MAX_REPORTS = 20

const ERROR_NAMES = new Set([
  'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError',
  'URIError', 'AbortError', 'DataError', 'DataCloneError', 'EncodingError', 'InvalidStateError',
  'NetworkError', 'NotAllowedError', 'NotFoundError', 'NotReadableError', 'NotSupportedError',
  'OperationError', 'QuotaExceededError', 'SecurityError', 'TimeoutError', 'TransactionInactiveError',
  'UnknownError', 'VersionError',
])

const FRAME = /^\/(assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.m?js:\d{1,7}:\d{1,7})(?!\d)/

function errorName(error: unknown): string {
  const name = (error as { name?: unknown } | null | undefined)?.name
  return typeof name === 'string' && ERROR_NAMES.has(name) ? name : 'Error'
}

function errorFrames(error: unknown, origin: string): string[] {
  const stack = (error as { stack?: unknown } | null | undefined)?.stack
  if (typeof stack !== 'string' || !origin) return []
  const frames: string[] = []
  for (const line of stack.split('\n')) {
    // Only real frame lines: "at … (url)" in Chromium, "name@url" in Firefox and Safari.
    if (!/^\s+at\s|@https?:/.test(line)) continue
    const start = line.lastIndexOf(`${origin}/`)
    if (start < 0) continue
    const match = FRAME.exec(line.slice(start + origin.length))
    if (match) frames.push(match[1])
    if (frames.length === MAX_FRAMES) break
  }
  return frames
}

function browserName(userAgent: string): string {
  // Chromium-based browsers also say "Chrome", so their own token is looked for first.
  const match =
    /(Edg|OPR|YaBrowser|SamsungBrowser)\/(\d{1,4})/.exec(userAgent) ??
    /(Firefox|FxiOS|CriOS|Chrome)\/(\d{1,4})/.exec(userAgent)
  if (match) return `${match[1]} ${match[2]}`
  const safari = /Version\/(\d{1,4}).*Safari\//.exec(userAgent)
  return safari ? `Safari ${safari[1]}` : 'other'
}

function osName(userAgent: string): string {
  if (/Android/.test(userAgent)) return 'Android'
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'iOS'
  if (/Windows/.test(userAgent)) return 'Windows'
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'macOS'
  if (/Linux|CrOS/.test(userAgent)) return 'Linux'
  return 'other'
}

export function buildReport(
  area: ReportArea,
  error: unknown,
  context: ReportContext,
  details: ReportDetails = {},
): ErrorReport {
  const report: ErrorReport = {
    area,
    name: errorName(error),
    frames: errorFrames(error, context.origin),
    browser: browserName(context.userAgent),
    os: osName(context.userAgent),
  }
  const { status, provider } = details
  if (Number.isInteger(status) && status! >= 100 && status! <= 599) report.status = status
  // The logger calls them "Puter" and "Polza.ai"; anything else is dropped.
  const service = provider?.toLowerCase().replace(/\.ai$/, '')
  if (service === 'puter' || service === 'polza') report.provider = service
  return report
}

export function createReporter(context: ReportContext, send: (body: string) => void, enabled: () => boolean) {
  const seenErrors = new WeakSet<object>()
  const seenReports = new Set<string>()

  return (area: ReportArea, error: unknown, details?: ReportDetails): void => {
    // Cancelling an operation is not a failure.
    if (errorName(error) === 'AbortError' || seenReports.size >= MAX_REPORTS || !enabled()) return
    // The same error object passes several catch blocks: report it where it was first seen.
    if (typeof error === 'object' && error !== null) {
      if (seenErrors.has(error)) return
      seenErrors.add(error)
    }
    const body = JSON.stringify(buildReport(area, error, context, details))
    if (seenReports.has(body)) return
    seenReports.add(body)
    send(body)
  }
}

export function reportsEnabled(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) !== 'off'
  } catch {
    return true
  }
}

/** The refusal is stored even without the storage consent: otherwise it could not be honoured. */
export function setReportsEnabled(value: boolean): void {
  try {
    if (value) localStorage.removeItem(OPT_OUT_KEY)
    else localStorage.setItem(OPT_OUT_KEY, 'off')
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

let reporter: ReturnType<typeof createReporter> | undefined
let sessionEnabled: boolean | undefined

export function reportingChoice(): boolean {
  return sessionEnabled ?? reportsEnabled()
}

export function chooseReporting(value: boolean): void {
  sessionEnabled = value
  setReportsEnabled(value)
}

export function reportError(area: ReportArea, error: unknown, details?: ReportDetails): void {
  const env = (import.meta as ImportMeta & { env?: { PROD?: boolean } }).env
  if (!env?.PROD || typeof window === 'undefined') return
  reporter ??= createReporter(
    { origin: window.location.origin, userAgent: navigator.userAgent },
    (body) => {
      void fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'omit',
        keepalive: true,
        referrerPolicy: 'no-referrer',
      }).catch(() => {
        // Reporting must never cause errors of its own.
      })
    },
    reportingChoice,
  )
  reporter(area, error, details)
}

export function watchWindowErrors(target: Window = window): void {
  target.addEventListener('error', (event) => {
    if (event.error) reportError('window', event.error)
  })
  target.addEventListener('unhandledrejection', (event) => reportError('promise', event.reason))
}
