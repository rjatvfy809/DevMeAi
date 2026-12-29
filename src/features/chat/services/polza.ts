import type { ChatRole, Message } from '../../../types/index.ts'
import { logAiError, logAiRequest, logAiResponse } from '../../../shared/lib/aiLogger.ts'
import { isTextFile, readFileAsDataUrl } from '../../../shared/lib/file.ts'
import { buildChat, responseText } from './puter.ts'

const POLZA_API_BASE = 'https://polza.ai/api'
const AUTH_TIMEOUT_MS = 300_000
const POPUP_POLL_MS = 1_000
const POLZA_PREFIX = 'polza:'
const POLZA_KEY_STORAGE = 'devmeai-polza-key'

function readStoredKey(): string {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(POLZA_KEY_STORAGE) || '' : ''
  } catch {
    return ''
  }
}

function writeStoredKey(value: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return
    if (value) sessionStorage.setItem(POLZA_KEY_STORAGE, value)
    else sessionStorage.removeItem(POLZA_KEY_STORAGE)
  } catch {
    // Ignore storage errors.
  }
}

let apiKey = readStoredKey()

export const connected = (): boolean => Boolean(apiKey)

/** Ключ текущего входа: нужен проверке доступа к закрытым файлам. */
export const polzaKey = (): string => apiKey

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

export async function authorize(): Promise<void> {
  const popup = window.open('about:blank', '_blank', 'popup,width=540,height=720')
  if (!popup) {
    throw new Error('Разрешите всплывающее окно для входа в Polza.ai.')
  }

  const callbackUrl = new URL(`${import.meta.env.BASE_URL}polza-callback.html`, location.origin)
    .href
  const state = crypto.randomUUID()
  const verifier = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const params = new URLSearchParams({
    response_type: 'code',
    callback_url: callbackUrl,
    state,
    app_name: 'DevMeAi',
    code_challenge: encodeBase64Url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  })

  const code = await new Promise<string>((resolve, reject) => {
    const cleanup = () => {
      clearInterval(timer)
      window.removeEventListener('message', onMessage)
    }
    const fail = () => {
      cleanup()
      reject(new Error('Вход в Polza.ai не завершён.'))
    }
    function onMessage(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== popup || event.data?.state !== state) {
        return
      }
      if (!event.data.code) {
        fail()
        return
      }
      cleanup()
      resolve(event.data.code)
    }

    const expiresAt = Date.now() + AUTH_TIMEOUT_MS
    const timer = setInterval(() => {
      if (popup.closed || Date.now() > expiresAt) {
        fail()
      }
    }, POPUP_POLL_MS)

    window.addEventListener('message', onMessage)
    popup.location.href = `${POLZA_API_BASE}/auth/authorize?${params}`
  })

  const response = await fetch(`${POLZA_API_BASE}/auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      callback_url: callbackUrl,
    }),
    redirect: 'error',
  })

  const data = await response.json()
  if (!response.ok || typeof data.key !== 'string' || !data.key) {
    throw new Error('Polza.ai не подтвердила доступ.')
  }
  apiKey = data.key
  writeStoredKey(apiKey)
}

export async function sendPolza(
  role: ChatRole,
  history: Message[],
  question: string,
  files: File[],
  excerpts: string[],
  signal?: AbortSignal,
): Promise<string> {
  if (!apiKey || !role.model.startsWith(POLZA_PREFIX)) {
    throw new Error('Требуется вход в Polza.ai.')
  }

  const context = [...excerpts]
  const media: Record<string, unknown>[] = []

  for (const file of files) {
    if (isTextFile(file)) {
      context.push(`${file.name}\n${await file.text()}`)
    } else if (file.type.startsWith('image/')) {
      const url = await readFileAsDataUrl(file, 'Ошибка чтения изображения.')
      media.push({ type: 'image_url', image_url: { url } })
    } else {
      throw new Error('Для Polza.ai доступны текст и изображения. Уберите аудио и видео.')
    }
  }

  const messages = buildChat(role, history, question, context, media)
  if (media.length) {
    const content = messages.at(-1)!.content
    if (Array.isArray(content)) {
      content[0] = { type: 'text', text: content[0] }
    }
  }

  const model = role.model.slice(POLZA_PREFIX.length)
  const endpoint = `${POLZA_API_BASE}/v1/chat/completions`
  const requestBody = { model, messages }
  const logCtx = logAiRequest({
    provider: 'Polza.ai',
    model,
    role: role.name,
    endpoint,
    payload: requestBody,
  })

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal,
    })

    if (response.status === 401) {
      apiKey = ''
      writeStoredKey('')
    }

    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      const err = new Error(
        response.status === 401
          ? 'Polza.ai не приняла ключ. Войдите заново.'
          : response.status === 402
          ? 'Недостаточно средств в Polza.ai.'
          : `Ошибка Polza.ai ${response.status}. Проверьте доступ к модели и формат вложений.`,
      )
      logAiError(logCtx, err, { status: response.status, raw: payload })
      throw err
    }

    const text = responseText(payload?.choices?.[0]?.message?.content)
    logAiResponse(logCtx, { status: response.status, text, raw: payload })
    return text
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith('Ошибка Polza.ai'))) {
      logAiError(logCtx, err)
    }
    throw err
  }
}

/** Дешёвые модели для проверки входа: вторая на случай, если первую убрали из каталога. */
const PING_MODELS = ['openai/gpt-5.4-nano', 'google/gemini-3.1-flash-lite-preview']
export const PING_PROMPT = 'Ответь одним словом: да'
export const PING_TIMEOUT_MS = 20_000

/** Короткий запрос к модели: ответ приходит только по действующему ключу с доступным балансом. */
export async function pingPolza(): Promise<void> {
  if (!apiKey) throw new Error('Требуется вход в Polza.ai.')
  let status = 0
  for (const model of PING_MODELS) {
    const response = await fetch(`${POLZA_API_BASE}/v1/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: PING_PROMPT }], max_tokens: 16 }),
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    }).catch(() => {
      // Текст браузера («Failed to fetch») пользователю ничего не объясняет.
      throw new Error('Нет ответа от Polza.ai. Проверьте соединение и повторите вход.')
    })
    status = response.status
    if (status === 401) {
      apiKey = ''
      writeStoredKey('')
      throw new Error('Polza.ai не приняла ключ. Войдите заново.')
    }
    if (status === 402) throw new Error('Недостаточно средств в Polza.ai.')
    if (status === 429) break
    const payload = response.ok ? await response.json().catch(() => null) : null
    if (payload?.choices?.length) return
  }
  throw new Error(`Модель Polza.ai не ответила на проверку входа (код ${status}). Повторите позже.`)
}
