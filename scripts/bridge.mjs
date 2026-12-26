import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs/promises'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const PORT = Number(process.env.DEVMEAI_BRIDGE_PORT || 4177)
const HOST = '127.0.0.1'
const ROOT = process.cwd()

function isAllowedOrigin(origin) {
  if (!origin) return true
  try {
    const url = new URL(origin)
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

function sendJson(res, status, payload, origin) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' }
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Headers'] = 'Content-Type'
    headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS'
  }
  res.writeHead(status, headers)
  res.end(JSON.stringify(payload))
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 10_000_000) {
        reject(new Error('Payload too large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        reject(new Error('Invalid JSON'))
      }
    })
    req.on('error', reject)
  })
}

function resolveInsideRoot(relativePath) {
  const cleaned = String(relativePath).replace(/\\/g, '/').replace(/^\/+/, '')
  const resolved = path.resolve(ROOT, cleaned)
  if (!resolved.startsWith(ROOT + path.sep)) {
    throw new Error(`Path escapes workspace: ${relativePath}`)
  }
  return resolved
}

async function currentBranch() {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT })
    return stdout.trim()
  } catch {
    return ''
  }
}

function runShellCommand(command) {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd: ROOT, shell: true })
    let output = ''
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      output += '\n[timeout: command terminated after 60s]'
    }, 60_000)

    child.stdout.on('data', (chunk) => {
      output += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      output += chunk.toString()
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ ok: code === 0, exitCode: code ?? 1, output: output.trim() })
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ ok: false, exitCode: 1, output: error.message })
    })
  })
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin
  if (origin && !isAllowedOrigin(origin)) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed' })
    return
  }
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {}, origin)
    return
  }

  try {
    if (req.method === 'GET' && req.url === '/health') {
      sendJson(res, 200, { ok: true, cwd: ROOT, branch: await currentBranch() }, origin)
      return
    }

    if (req.method === 'POST' && req.url === '/git/commit') {
      const { message, changes = [] } = await readJsonBody(req)
      const commitMessage = String(message || '').trim()
      if (!commitMessage) {
        sendJson(res, 400, { ok: false, error: 'Укажите сообщение коммита.' }, origin)
        return
      }

      if (!Array.isArray(changes) || !changes.length ||
          changes.some(change => !change?.path || typeof change.content !== 'string')) {
        sendJson(res, 400, { ok: false, error: 'Для коммита нужно полное содержимое каждого файла. Запросите его у разработчика.' }, origin)
        return
      }

      const targets = changes.map(change => resolveInsideRoot(change.path))
      const writtenFiles = targets.map(target => path.relative(ROOT, target))
      const git = (...args) => execFileAsync('git', ['--literal-pathspecs', ...args, '--', ...writtenFiles], { cwd: ROOT })
      const before = await git('status', '--porcelain', '--ignored')
      if (before.stdout.trim()) {
        sendJson(res, 409, { ok: false, error: 'Файлы задачи содержат локальные изменения или исключены из Git. Проверьте git status --ignored.' }, origin)
        return
      }
      for (const [index, target] of targets.entries()) {
        await fs.mkdir(path.dirname(target), { recursive: true })
        await fs.writeFile(target, changes[index].content, 'utf8')
      }

      await git('add')
      const status = await git('status', '--porcelain')
      if (!status.stdout.trim()) {
        sendJson(
          res,
          200,
          { ok: true, summary: 'Нет новых изменений для коммита в локальном git.' },
          origin,
        )
        return
      }

      await git('commit', '--only', '-m', commitMessage)
      const { stdout: hash } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT })
      sendJson(
        res,
        200,
        {
          ok: true,
          hash: hash.trim(),
          summary: `Коммит ${hash.trim()} создан${writtenFiles.length ? ` (записано файлов: ${writtenFiles.length})` : ''}.`,
        },
        origin,
      )
      return
    }

    if (req.method === 'POST' && req.url === '/logs') {
      const entry = await readJsonBody(req)
      const logDir = path.join(ROOT, 'logs')
      await fs.mkdir(logDir, { recursive: true })
      await fs.appendFile(path.join(logDir, 'devmeai.log'), `${JSON.stringify(entry)}\n`, 'utf8')
      sendJson(res, 200, { ok: true }, origin)
      return
    }

    if (req.method === 'POST' && req.url === '/devops/run') {
      const { command } = await readJsonBody(req)
      const trimmed = String(command || '').trim()
      if (!trimmed) {
        sendJson(res, 400, { ok: false, error: 'Пустая команда.' }, origin)
        return
      }
      const result = await runShellCommand(trimmed)
      sendJson(res, 200, result, origin)
      return
    }

    sendJson(res, 404, { ok: false, error: 'Not found' }, origin)
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }, origin)
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[DevMeAi Bridge] Listening on http://${HOST}:${server.address().port} (cwd: ${ROOT})`)
})
