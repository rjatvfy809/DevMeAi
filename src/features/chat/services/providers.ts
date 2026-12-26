import type { ChatRole, Media, RequestData, Turn } from '../../../types/index.ts'
import { logAiError, logAiRequest, logAiResponse } from '../../../shared/lib/aiLogger.ts'

export type { ChatRole, Media, RequestData, Turn }

export const providers = [
  ['Gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta/models/'],
  ['ChatGPT', 'gpt-4.1-mini', 'https://api.openai.com/v1/chat/completions'],
  ['Claude', 'claude-sonnet-4-6', 'https://api.anthropic.com/v1/messages'],
  ['DeepSeek', 'deepseek-v4-flash', 'https://api.deepseek.com/chat/completions'],
  ['Алиса AI', 'yandexgpt/latest', 'https://ai.api.cloud.yandex.net/v1/chat/completions'],
  ['ГигаЧат', 'GigaChat', 'https://api.giga.chat/v1/chat/completions'],
  ['Qwen', 'qwen-plus', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions'],
  ['Perplexity', 'sonar', 'https://api.perplexity.ai/chat/completions'],
  ['Mistral Le Chat', 'mistral-small-latest', 'https://api.mistral.ai/v1/chat/completions'],
  ['Grok', 'grok-4-fast-reasoning', 'https://api.x.ai/v1/chat/completions'],
] as const

const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const TEXT_ONLY_PROVIDERS = new Set(['DeepSeek', 'ГигаЧат', 'Алиса AI'])

export function makeRequest(input: RequestData) {
  const { service, model, token, folder, system, prompt, history, media } = input
  const provider = providers.find((entry) => entry[0] === service)

  if (!provider || !model.trim() || !token.trim()) {
    throw new Error('Выберите сервис и укажите модель и ключ API.')
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  let url: string = provider[2]
  const messages = history.flatMap((turn) => [
    { role: 'user', content: turn.question || 'Вложение' },
    { role: 'assistant', content: turn.answer },
  ])

  if (service === 'Gemini') {
    headers['x-goog-api-key'] = token
    url += `${encodeURIComponent(model)}:generateContent`
    return {
      url,
      headers,
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [
          ...messages.map((msg) => ({
            role: msg.role === 'user' ? 'user' : 'model',
            parts: [{ text: msg.content }],
          })),
          {
            role: 'user',
            parts: [{ text: prompt }, ...media.map((inlineData) => ({ inlineData }))],
          },
        ],
      },
    }
  }

  const hasUnsupportedMedia =
    media.some((item) => !SUPPORTED_IMAGE_TYPES.has(item.mimeType)) ||
    (media.length > 0 && TEXT_ONLY_PROVIDERS.has(service))

  if (hasUnsupportedMedia) {
    throw new Error(
      'Для этих вложений выберите Gemini в настройках роли или оставьте только текстовые файлы.',
    )
  }

  if (service === 'Claude') {
    headers['x-api-key'] = token
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
    const content = [
      { type: 'text', text: prompt },
      ...media.map((item) => ({
        type: 'image',
        source: { type: 'base64', media_type: item.mimeType, data: item.data },
      })),
    ]
    return {
      url,
      headers,
      body: {
        model,
        system,
        max_tokens: 4096,
        messages: [...messages, { role: 'user', content }],
      },
    }
  }

  const isYandex = service === 'Алиса AI'
  if (isYandex && !folder) {
    throw new Error('Введите идентификатор каталога Yandex Cloud.')
  }

  headers.Authorization = `${isYandex ? 'Api-Key ' : 'Bearer '}${token}`
  if (isYandex) {
    headers['OpenAI-Project'] = folder
  }

  const content = media.length
    ? [
        { type: 'text', text: prompt },
        ...media.map((item) => ({
          type: 'image_url',
          image_url: { url: `data:${item.mimeType};base64,${item.data}` },
        })),
      ]
    : prompt

  return {
    url,
    headers,
    body: {
      model: isYandex ? `gpt://${folder}/${model}` : model,
      messages: [{ role: 'system', content: system }, ...messages, { role: 'user', content }],
    },
  }
}

export async function ask(input: RequestData, signal: AbortSignal): Promise<string> {
  const { url, headers, body } = makeRequest(input)
  const logCtx = logAiRequest({
    provider: input.service,
    model: input.model,
    endpoint: url,
    payload: body,
  })

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
      redirect: 'error',
      credentials: 'omit',
    })

    if (!response.ok) {
      const err =
        response.status === 401 || response.status === 403
          ? new Error('Проверьте ключ API и доступ к выбранной модели.')
          : response.status === 429
            ? new Error('Сервис ограничил запросы. Проверьте квоту.')
            : new Error(
                `Ошибка API ${response.status}. Проверьте модель, формат и размер вложений.`,
              )
      logAiError(logCtx, err, { status: response.status })
      throw err
    }

    const result = await response.json()
    const parts = result.candidates?.[0]?.content?.parts ?? result.content
    const text =
      result.choices?.[0]?.message?.content ??
      parts
        ?.filter((part: { thought?: boolean }) => !part.thought)
        .map((part: { text?: string }) => part.text)
        .join('\n')

    if (typeof text !== 'string' || !text.trim()) {
      const err = new Error('Сервис не вернул текстовый ответ.')
      logAiError(logCtx, err, { status: response.status, raw: result })
      throw err
    }

    logAiResponse(logCtx, { status: response.status, text, raw: result })
    return text
  } catch (err) {
    if (
      !(
        err instanceof Error &&
        (err.message.startsWith('Ошибка API') ||
          err.message.includes('ключ API') ||
          err.message.includes('ограничил запросы') ||
          err.message.includes('текстовый ответ'))
      )
    ) {
      logAiError(logCtx, err)
    }
    throw err
  }
}
