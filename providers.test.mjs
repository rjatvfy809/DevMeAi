import { test } from 'node:test'
import assert from 'node:assert/strict'
import { providers, ask, makeRequest } from './src/features/chat/services/providers.ts'
import { sendChat, channelFor, models, modelFor, puterError } from './src/features/chat/services/puter.ts'

const input = {
  prompt: 'Запрос и документ',
  system: 'Ты архитектор',
  token: 'test-key',
  folder: 'folder',
  history: [],
  media: [],
}

test('role service routing and text response formats', async (t) => {
  let service
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.stringify(JSON.parse(options.body))
    assert.ok(body.includes(input.prompt) && body.includes(input.system))
    assert.ok(!url.includes(input.token) && !body.includes(input.token))
    assert.ok(Object.values(options.headers).some((v) => v.includes(input.token)))
    assert.equal(new URL(url).hostname, new URL(service[2]).hostname)
    const data =
      service[0] === 'Gemini'
        ? { candidates: [{ content: { parts: [{ text: 'OK' }] } }] }
        : service[0] === 'Claude'
          ? { content: [{ text: 'OK' }] }
          : { choices: [{ message: { content: 'OK' } }] }
    return Response.json(data)
  })
  for (service of providers) {
    assert.equal(
      await ask({ ...input, service: service[0], model: service[1] }, new AbortController().signal),
      'OK',
    )
  }
})

test('audio is included for Gemini and never rerouted from another provider', () => {
  const data = { ...input, media: [{ mimeType: 'audio/webm', data: 'YQ==' }], model: 'test' }
  assert.deepEqual(
    makeRequest({ ...data, service: 'Gemini' }).body.contents[0].parts[1].inlineData,
    data.media[0],
  )
  assert.throws(() => makeRequest({ ...data, service: 'DeepSeek' }))
  assert.throws(() => makeRequest({ ...data, service: '' }))
})

test('Puter sends the selected model, instructions and only matching history', async () => {
  for (const [service, model] of models) {
    const role = {
      id: '1',
      kind: 'Архитектор',
      name: 'Архитектор',
      instructions: 'Design a system',
      model: service,
    }
    const client = {
      ai: {
        chat: async (messages, options) => {
          assert.equal(options.model, model)
          assert.match(messages[0].content, /Design a system/)
          assert.deepEqual(
            messages.slice(1).map((m) => m.content),
            ['previous', 'question\n\nexcerpt'],
          )
          return { message: { content: [{ type: 'text', text: 'response' }] } }
        },
      },
    }
    const history = [
      { channel: 'other', text: 'private' },
      { channel: channelFor(role), text: 'previous' },
    ]
    assert.equal(await sendChat(client, role, history, 'question', [], ['excerpt']), 'response')
  }
  assert.equal(modelFor({ model: 'ГигаЧат' }), undefined)
  assert.equal(modelFor({ model: 'Алиса AI' }), undefined)
})

test('same role uses independent history for each provider', () => {
  const role = { id: '1', kind: 'Архитектор', model: 'ChatGPT' }
  const alternate = { ...role, model: 'polza:openai/gpt-4.1-mini' }
  assert.notEqual(channelFor(role), channelFor(alternate))
  assert.equal(modelFor(alternate), 'polza:openai/gpt-4.1-mini')
})

test('Puter errors reach the user in Russian with the original detail', () => {
  const english = puterError({ error: { message: 'Permission denied.' } })
  assert.match(english.message, /^Puter не выполнил запрос\..*Ответ Puter: Permission denied\.$/)
  assert.match(puterError(undefined).message, /^Puter не выполнил запрос/)
  assert.equal(puterError(new Error('Модель не вернула текст ответа.')).message, 'Модель не вернула текст ответа.')
})
