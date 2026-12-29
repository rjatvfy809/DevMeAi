import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createCollector, parseReport } from './scripts/error-collector.mjs'
import { buildReport, createReporter } from './src/shared/lib/errorReport.ts'

const context = {
  origin: 'https://devmeai.example',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
}

function failure() {
  const error = new TypeError('cannot read userCode = "private-text" from src/billing.ts')
  error.stack = [
    `TypeError: ${error.message}`,
    '    at https://devmeai.example/assets/fake-in-message.ts',
    '    at parseUserFile (https://devmeai.example/assets/index-Ab3_x-9.js:12:3456)',
    '    at https://cdn.example/assets/other.js:1:2',
    'run@https://devmeai.example/assets/pdf.worker.min-Zz.mjs:4:5',
    '    at https://devmeai.example/src/main.ts:1:1',
  ].join('\n')
  return error
}

test('a report keeps only the error class, own bundle positions and environment', () => {
  const report = buildReport('ai', failure(), context, { status: 500, provider: 'Polza.ai' })

  assert.deepEqual(report, {
    area: 'ai',
    name: 'TypeError',
    frames: ['assets/index-Ab3_x-9.js:12:3456', 'assets/pdf.worker.min-Zz.mjs:4:5'],
    browser: 'Edg 140',
    os: 'Windows',
    status: 500,
    provider: 'polza',
  })
  assert.doesNotMatch(JSON.stringify(report), /private-text|billing|parseUserFile/)
})

test('text thrown instead of an error and custom error names are not sent', () => {
  const custom = new Error('x')
  custom.name = 'export const key = 1'

  assert.equal(buildReport('promise', custom, context).name, 'Error')
  assert.deepEqual(buildReport('promise', 'const key = 1', context), {
    area: 'promise',
    name: 'Error',
    frames: [],
    browser: 'Edg 140',
    os: 'Windows',
  })
})

test('the reporter skips cancellations, repeats and refusals, and stops after a limit', () => {
  const sent = []
  let enabled = true
  const report = createReporter(context, (body) => sent.push(body), () => enabled)
  const error = failure()

  report('window', new DOMException('stopped', 'AbortError'))
  report('ai', error)
  report('pipeline', error)
  report('ai', failure())
  assert.equal(sent.length, 1)

  enabled = false
  report('index', new RangeError('x'))
  assert.equal(sent.length, 1)

  enabled = true
  for (let status = 400; status < 450; status++) report('ai', new Error('x'), { status })
  assert.equal(sent.length, 20)
})

test('the collector accepts exactly what the site sends', () => {
  const report = buildReport('ai', failure(), context, { status: 429, provider: 'Puter' })
  assert.deepEqual(parseReport(JSON.stringify(report)), report)

  for (const bad of [
    { ...report, message: 'code' },
    { ...report, frames: ['const a = 1'] },
    { ...report, browser: 'const a = 1' },
    { ...report, area: 'other' },
    { area: 'ai' },
  ]) {
    assert.equal(parseReport(JSON.stringify(bad)), null)
  }
  assert.equal(parseReport('not json'), null)
  assert.equal(parseReport('[]'), null)
})

test('the collector writes valid reports and rejects the rest', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'devmeai-errors-'))
  const file = join(directory, 'reports.jsonl')
  const server = createCollector({ file, maxFileBytes: 1 })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${server.address().port}/api/client-error`
  const post = async (body, type = 'application/json', site = 'same-origin') => {
    const headers = { 'Content-Type': type, ...(site ? { 'Sec-Fetch-Site': site } : {}) }
    return (await fetch(url, { method: 'POST', headers, body })).status
  }

  try {
    const body = JSON.stringify(buildReport('vue', failure(), context))
    assert.equal(await post(body), 204)
    assert.equal(await post(body), 204)
    assert.equal(await post(body, 'text/plain'), 415)
    assert.equal(await post(body, 'application/json', 'cross-site'), 403)
    assert.equal(await post(body, 'application/json', null), 403)
    assert.equal(await post('{}'), 400)
    assert.equal(await post(JSON.stringify({ name: 'a'.repeat(5000) })), 413)
    assert.equal((await fetch(url)).status, 405)
    assert.equal((await fetch(`${url}/x`)).status, 404)

    // The file is rotated by size, so each file holds one report.
    for (const path of [file, `${file}.1`]) {
      const lines = (await readFile(path, 'utf8')).trim().split('\n')
      assert.equal(lines.length, 1)
      assert.equal(JSON.parse(lines[0]).area, 'vue')
      assert.ok(JSON.parse(lines[0]).time)
    }
  } finally {
    server.closeAllConnections()
    server.close()
    await rm(directory, { recursive: true, force: true })
  }
})
