// На выложенном сайте модель поиска и часть кода отдаются только после входа в Puter или Polza.ai.
// Здесь браузер проходит проверку «не робот» и получает cookie от scripts/gate.mjs. Защищают файлы
// сервер и nginx: этот код лишь помогает пройти проверку и сам ничего не запрещает.
import { ref, shallowRef } from 'vue'
import { authorize, polzaKey } from '../../features/chat/services/polza.ts'

export type AccessProvider = 'puter' | 'polza'

const NAMES: Record<AccessProvider, string> = { puter: 'Puter', polza: 'Polza.ai' }
const UNAVAILABLE = 'Проверка доступа сейчас недоступна. Повторите позже.'
export const ACCESS_REFUSED = 'Без входа в Puter или Polza.ai сервис не загружается.'
const PUTER_TOKEN_STORAGE = 'puter.auth.token.v2'
const FRESH_MS = 10 * 60_000
const MAX_BITS = 24
const BATCH = 512

/** Идёт проверка без участия пользователя. */
export const accessChecking = ref(false)
/** Нужен вход: окно показывает кнопки поставщиков и отвечает одним из двух вызовов. */
export const accessPrompt = shallowRef<{ done: () => void; cancel: () => void } | null>(null)

let checkedAt = 0
let pending: Promise<void> | null = null

export async function loadPuter() {
  return (await import('@heyputer/puter.js')).puter
}

const puterToken = (puter: unknown): string => (puter as { authToken?: string }).authToken || ''

function hasPuterToken(): boolean {
  try {
    return Boolean(localStorage.getItem(PUTER_TOKEN_STORAGE))
  } catch {
    return false
  }
}

export function leadingZeroBits(bytes: Uint8Array): number {
  let bits = 0
  for (const byte of bytes) {
    if (byte) return bits + Math.clz32(byte) - 24
    bits += 8
  }
  return bits
}

/** Подбирает число, при котором хеш задачи начинается с заданного числа нулевых битов. */
export async function solveChallenge(challenge: string, bits: number): Promise<number> {
  if (!Number.isInteger(bits) || bits < 0 || bits > MAX_BITS) throw new Error(UNAVAILABLE)
  const encoder = new TextEncoder()
  for (let start = 0; ; start += BATCH) {
    const digests = await Promise.all(
      Array.from({ length: BATCH }, (_, i) =>
        crypto.subtle.digest('SHA-256', encoder.encode(`${challenge}:${start + i}`)),
      ),
    )
    const found = digests.findIndex((digest) => leadingZeroBits(new Uint8Array(digest)) >= bits)
    if (found >= 0) return start + found
  }
}

async function passGate(provider: AccessProvider, token: string): Promise<void> {
  if (!token) throw new Error(`Вход в ${NAMES[provider]} не завершён.`)
  const task = await fetch('/api/gate/challenge', { cache: 'no-store' })
  if (!task.ok) throw new Error(UNAVAILABLE)
  const { challenge, bits } = (await task.json()) as { challenge: string; bits: number }
  const nonce = await solveChallenge(challenge, bits)
  const response = await fetch('/api/gate/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge, nonce, provider, token }),
  })
  if (response.status === 403) {
    throw new Error(`${NAMES[provider]} не подтвердил вход. Войдите заново.`)
  }
  if (response.status === 429) throw new Error('Слишком много попыток. Подождите минуту.')
  if (!response.ok) throw new Error(UNAVAILABLE)
}

/** Вход по кнопке в окне: всплывающее окно поставщика открывается по щелчку. */
export async function signInForAccess(provider: AccessProvider): Promise<void> {
  if (provider === 'polza') {
    await authorize()
    return passGate('polza', polzaKey())
  }
  const puter = await loadPuter()
  try {
    await puter.auth.signIn()
  } catch {
    throw new Error('Вход в Puter не завершён.')
  }
  await passGate('puter', puterToken(puter))
}

/** Пробует пройти проверку с уже имеющимся входом, не открывая окон. */
async function passSilently(): Promise<boolean> {
  accessChecking.value = true
  try {
    const key = polzaKey()
    if (key && (await passGate('polza', key).then(() => true, () => false))) return true
    if (!hasPuterToken()) return false
    const puter = await loadPuter()
    if (!puter.auth.isSignedIn()) return false
    await passGate('puter', puterToken(puter))
    return true
  } catch {
    return false
  } finally {
    accessChecking.value = false
  }
}

async function hasSession(): Promise<boolean> {
  const response = await fetch('/api/gate/check', { cache: 'no-store' }).catch(() => null)
  if (response?.status === 401) return false
  // 404 — проверка на сервере не настроена, например при локальном просмотре сборки.
  if (response && (response.ok || response.status === 404)) return true
  throw new Error(UNAVAILABLE)
}

async function obtainAccess(): Promise<void> {
  if ((await hasSession()) || (await passSilently())) return
  await new Promise<void>((resolve, reject) => {
    accessPrompt.value = {
      done: () => {
        accessPrompt.value = null
        resolve()
      },
      cancel: () => {
        accessPrompt.value = null
        // AbortError не попадает в отчёты о сбоях: пользователь сам отказался от входа.
        reject(new DOMException(ACCESS_REFUSED, 'AbortError'))
      },
    }
  })
}

/** Завершается, когда закрытые файлы можно загружать. В режиме разработки проверки нет. */
export function ensureAccess(): Promise<void> {
  if (!import.meta.env.PROD || Date.now() - checkedAt < FRESH_MS) return Promise.resolve()
  pending ??= obtainAccess()
    .then(() => {
      checkedAt = Date.now()
    })
    .finally(() => {
      pending = null
    })
  return pending
}
