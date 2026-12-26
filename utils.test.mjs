import assert from 'node:assert/strict'
import test from 'node:test'
import { explainError } from './src/shared/lib/error.ts'
import { sanitizeForLog } from './src/shared/lib/aiLogger.ts'
import { isTextFile } from './src/shared/lib/file.ts'
import { instructionsFor, upgradeInstructions } from './src/features/team/data/rolePrompts.ts'

test('explainError extracts Error, nested error objects and fallback message', () => {
  assert.equal(explainError(new Error('Boom')), 'Boom')
  assert.equal(explainError({ error: { message: 'Quota exceeded' } }), 'Quota exceeded')
  assert.equal(explainError({ message: 'Direct error' }), 'Direct error')
  assert.equal(explainError(null, 'Fallback'), 'Fallback')
})

test('isTextFile recognizes text MIME types and txt/md extensions', () => {
  assert.equal(isTextFile(new File(['hi'], 'notes.txt')), true)
  assert.equal(isTextFile(new File(['# Title'], 'README.MD')), true)
  assert.equal(isTextFile(new File(['{}'], 'data.json', { type: 'text/plain' })), true)
  assert.equal(isTextFile(new File(['bin'], 'image.png', { type: 'image/png' })), false)
})

test('upgradeInstructions upgrades default prompts while preserving custom prompts', () => {
  const original = 'Определи компоненты и контракты между ними.'
  assert.equal(upgradeInstructions('Архитектор', original, original), instructionsFor('Архитектор'))
  assert.equal(
    upgradeInstructions('Архитектор', 'Custom architect prompt', original),
    'Custom architect prompt',
  )
})

test('sanitizeForLog redacts secrets and truncates base64 data URLs', () => {
  const sanitized = sanitizeForLog({
    authorization: 'Bearer secret',
    apiKey: '12345',
    image_url: { url: 'data:image/png;base64,' + 'A'.repeat(200) },
    text: 'hello',
  })
  assert.equal(sanitized.authorization, '[REDACTED]')
  assert.equal(sanitized.apiKey, '[REDACTED]')
  assert.match(sanitized.image_url.url, /\[base64 \d+ chars\]/)
  assert.equal(sanitized.text, 'hello')
})
