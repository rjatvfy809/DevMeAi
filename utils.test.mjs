import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import test from 'node:test'
import { browserProblem } from './src/shared/lib/browserSupport.ts'
import { explainError } from './src/shared/lib/error.ts'
import { findSecret } from './src/shared/lib/secrets.ts'
import { isBlank } from './src/features/chat/data/limits.ts'
import { DEMO_BRIDGE } from './src/features/demo/data/demoScript.ts'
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

test('only desktop browsers with folder access are treated as supported', () => {
  const desktop = { userAgent: 'Windows NT 10.0 Chrome/140', touchPoints: 0, secure: true, hasDirectoryPicker: true }
  const mac = { ...desktop, userAgent: 'Macintosh; Intel Mac OS X 10_15_7' }

  assert.equal(browserProblem(desktop), null)
  assert.equal(browserProblem({ ...desktop, hasDirectoryPicker: false }), 'unsupported')
  assert.equal(browserProblem({ ...desktop, secure: false }), 'insecure')
  assert.equal(browserProblem({ ...desktop, userAgent: 'Android 15; Chrome/140 Mobile' }), 'mobile')
  assert.equal(browserProblem({ ...mac, touchPoints: 5 }), 'mobile')
  assert.equal(browserProblem(mac), null)
})

test('findSecret warns about pasted keys but not about code that only names them', () => {
  // Значения собираются на лету: настоящих секретов в репозитории нет.
  for (const text of [
    `${'-'.repeat(5)}BEGIN RSA PRIVATE KEY${'-'.repeat(5)}`,
    `ключ ${'AKIA'}${'A1'.repeat(8)} не работает`,
    `${'ghp'}_${'a1'.repeat(18)}`,
    `${'sk'}-${'a1'.repeat(16)}`,
    `API_KEY=${'q7'.repeat(12)}`,
    `"password": "${'Zx9'.repeat(8)}"`,
  ]) {
    assert.ok(findSecret(text), text)
  }
  for (const text of [
    'Добавь форму входа с полем password и проверкой token',
    'const token = readTokenFromStorage()',
    'password: this.form.password.value',
    'task-list-with-a-very-long-css-class-name',
  ]) {
    assert.equal(findSecret(text), undefined, text)
  }
})

test('isBlank treats invisible characters as an empty message', () => {
  assert.equal(isBlank(' \u200B\u2060\n\uFEFF '), true)
  assert.equal(isBlank('\u200Bа'), false)
})

/** Все модули, которые демо загружает в работающей странице (импорты одних типов не в счёт). */
function demoModules() {
  const sources = new Map()
  const walk = (file) => {
    if (sources.has(file)) return
    const code = readFileSync(file, 'utf8')
    sources.set(file, code)
    for (const [, from, lazy] of code.matchAll(
      /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g,
    )) {
      const spec = from ?? lazy
      if (!spec.startsWith('.') && !spec.startsWith('@/')) continue
      const base = spec.startsWith('@/') ? join('src', spec.slice(2)) : join(dirname(file), spec)
      const found = [base, `${base}.ts`, `${base}.mjs`, `${base}/index.ts`].find(
        (path) => /\.\w+$/.test(path) && existsSync(path),
      )
      assert.ok(found, `${file}: не найден модуль ${spec}`)
      walk(found)
    }
  }
  walk('src/features/demo/components/DemoTour.vue')
  return sources
}

test('the demo has no way to reach the bridge, a model or a command', () => {
  const sources = demoModules()
  const files = [...sources.keys()]
  assert.ok(files.includes('src/features/pipeline/components/DevOpsCard.vue'))
  assert.deepEqual(files.filter((file) => /usePipeline|useChat|polza|puter|gate/.test(file)), [])

  // Сеть и хранилище есть только в клиенте bridge…
  const risky = /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|localStorage|sessionStorage|indexedDB/
  const bridge = 'src/features/pipeline/services/bridgeClient.ts'
  assert.deepEqual(files.filter((file) => risky.test(sources.get(file))), [bridge])
  // …а из него берётся только сохранение токена, которое никуда не обращается.
  const uses = files.flatMap((file) =>
    [...sources.get(file).matchAll(/import\s+\{([^}]*)\}\s+from\s+['"][^'"]*bridgeClient['"]/g)].map(
      (match) => `${basename(file)}: ${match[1].trim()}`,
    ),
  )
  assert.deepEqual(uses, ['BridgeTokenField.vue: setBridgeToken'])

  // Поле токена в демо не показывается, а команды кнопкой и по Enter идут в заглушку.
  assert.equal(DEMO_BRIDGE.authorized, true)
  const tour = sources.get('src/features/demo/components/DemoTour.vue')
  assert.match(tour, /@run-command="runCommand"/)
  assert.match(tour, /function runCommand\(command: string\) \{\s*logs\.value\.push\(\{/)
  const card = sources.get('src/features/pipeline/components/DevOpsCard.vue')
  assert.match(card, /@keydown\.enter\.prevent="handleCustomRun"/)
  assert.match(card, /emit\('runCommand', cmd\)/)
})
