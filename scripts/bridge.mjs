import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs/promises'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { AUTORUN_REASON, isAutorunPath } from '../src/features/pipeline/services/autorun.mjs'
import {
  fileFolderConflicts,
  hasUnsafeChars,
  PATH_CONFLICT_REASON,
  printablePath,
  UNSAFE_PATH_REASON,
} from '../src/features/pipeline/services/pathRules.mjs'

const execFileAsync = promisify(execFile)
const PORT = Number(process.env.DEVMEAI_BRIDGE_PORT || 4177)
const HOST = '127.0.0.1'
const ROOT = process.cwd()
// Без токена любая страница на localhost могла бы выполнять команды через bridge.
const TOKEN = process.env.DEVMEAI_BRIDGE_TOKEN || randomBytes(24).toString('hex')
const TOKEN_HEADER = 'x-devmeai-token'
const COMMAND_TIMEOUT_MS = Number(process.env.DEVMEAI_COMMAND_TIMEOUT_MS) || 60_000
const KILL_GRACE_MS = 2_000
const MAX_READ_BYTES = 1_000_000
const MAX_READ_FILES = 50
const MAX_BODY_CHARS = 10_000_000
// Служебный каталог Git: запись в него даёт выполнение команд через config и hooks.
const GIT_DIR_NAME = /^(\.git[. ]*|git~1)$/i
const runningCommands = new Set()

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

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
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-DevMeAi-Token'
    headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS'
  }
  res.writeHead(status, headers)
  res.end(JSON.stringify(payload))
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    let tooLarge = false
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      // Остаток дочитываем и выбрасываем: при разрыве соединения клиент не увидел бы ответ.
      if (tooLarge) return
      raw += chunk
      if (raw.length > MAX_BODY_CHARS) {
        tooLarge = true
        raw = ''
      }
    })
    req.on('end', () => {
      if (tooLarge) {
        reject(new RequestError('Слишком большой запрос.', 413))
        return
      }
      try {
        const body = raw ? JSON.parse(raw) : {}
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
        resolve(body)
      } catch {
        reject(new RequestError('Тело запроса — не JSON-объект.'))
      }
    })
    req.on('error', reject)
  })
}

function isAuthorized(req) {
  const given = Buffer.from(String(req.headers[TOKEN_HEADER] || ''))
  const expected = Buffer.from(TOKEN)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

async function resolveInsideRoot(relativePath) {
  if (hasUnsafeChars(String(relativePath))) {
    throw new RequestError(`${printablePath(String(relativePath))}: ${UNSAFE_PATH_REASON}`)
  }
  const cleaned = String(relativePath).replace(/\\/g, '/').replace(/^\/+/, '')
  const resolved = path.resolve(ROOT, cleaned)
  if (!resolved.startsWith(ROOT + path.sep)) {
    throw new RequestError(`Path escapes workspace: ${relativePath}`)
  }

  let current = ROOT
  for (const segment of path.relative(ROOT, resolved).split(path.sep)) {
    if (GIT_DIR_NAME.test(segment)) {
      throw new RequestError(`Доступ к служебному каталогу Git запрещён: ${relativePath}`)
    }
    current = path.join(current, segment)
    const stats = await fs.lstat(current).catch((error) => {
      if (error.code === 'ENOENT') return null
      if (error.code === 'ENOTDIR') throw new RequestError(`Путь проходит через файл: ${relativePath}`)
      throw error
    })
    if (stats?.isSymbolicLink()) {
      throw new RequestError(`Путь проходит через символическую ссылку: ${relativePath}`)
    }
  }
  return resolved
}

async function isGitIgnored(file) {
  try {
    await execFileAsync('git', ['check-ignore', '-q', '--', file], { cwd: ROOT })
    return true
  } catch {
    return false
  }
}

// content: null — файла нет; error — файл есть, но отдавать его нельзя.
async function readWorkspaceFile(requested) {
  try {
    const target = await resolveInsideRoot(requested)
    const stats = await fs.stat(target).catch((error) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!stats) return { path: requested, content: null }
    if (!stats.isFile()) return { path: requested, error: 'Это не файл.' }
    if (stats.size > MAX_READ_BYTES) return { path: requested, error: 'Файл слишком большой.' }
    if (await isGitIgnored(path.relative(ROOT, target))) {
      return { path: requested, error: 'Файл исключён из Git.' }
    }
    return { path: requested, content: await fs.readFile(target, 'utf8') }
  } catch (error) {
    return { path: requested, error: error instanceof Error ? error.message : String(error) }
  }
}

async function currentBranch() {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT })
    return stdout.trim()
  } catch {
    return ''
  }
}

// Команда идёт через shell, поэтому завершать нужно всю группу, а не только его.
function killTree(child, signal) {
  if (!child.pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], () => {})
    return
  }
  try {
    process.kill(-child.pid, signal)
  } catch {
    // Группа уже завершилась.
  }
}

function runShellCommand(command) {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd: ROOT, shell: true, detached: process.platform !== 'win32' })
    runningCommands.add(child)
    let output = ''
    let timedOut = false
    let forceTimer
    const timer = setTimeout(() => {
      timedOut = true
      output += `\n[timeout: command terminated after ${COMMAND_TIMEOUT_MS / 1000}s]`
      killTree(child, 'SIGTERM')
      forceTimer = setTimeout(() => {
        killTree(child, 'SIGKILL')
        child.stdout.destroy()
        child.stderr.destroy()
      }, KILL_GRACE_MS)
    }, COMMAND_TIMEOUT_MS)

    const finish = (result) => {
      clearTimeout(timer)
      clearTimeout(forceTimer)
      runningCommands.delete(child)
      resolve(result)
    }

    child.stdout.on('data', (chunk) => {
      output += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      output += chunk.toString()
    })
    child.on('close', (code) => {
      if (timedOut) killTree(child, 'SIGKILL')
      finish({ ok: code === 0 && !timedOut, exitCode: code ?? 1, output: output.trim() })
    })
    child.on('error', (error) => {
      finish({ ok: false, exitCode: 1, output: error.message })
    })
  })
}

// Два коммита сразу делили бы индекс git и могли получить чужой хеш.
let commitQueue = Promise.resolve()
function oneCommitAtATime(task) {
  const run = commitQueue.then(task)
  commitQueue = run.catch(() => {})
  return run
}

const readIfExists = (file) =>
  fs.readFile(file).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })

/** Возвращает файлы и созданные папки в состояние до записи. false — не всё получилось. */
async function restoreFiles(targets, originals, createdDirs) {
  let restored = true
  for (const [index, target] of targets.entries()) {
    try {
      const current = await readIfExists(target)
      const original = originals[index]
      if (original === null) await fs.rm(target, { force: true })
      else if (!current?.equals(original)) await fs.writeFile(target, original)
    } catch {
      restored = false
    }
  }
  // Сначала самые глубокие: rmdir удаляет только пустые.
  for (const dir of [...createdDirs].sort((a, b) => b.length - a.length)) {
    await fs.rmdir(dir).catch(() => {})
  }
  return restored
}

async function commitTaskFiles(commitMessage, changes) {
  const targets = await Promise.all(changes.map(change => resolveInsideRoot(change.path)))
  const writtenFiles = targets.map(target => path.relative(ROOT, target))
  const autorun = writtenFiles.find(isAutorunPath)
  if (autorun) throw new RequestError(`${autorun}: ${AUTORUN_REASON}`)
  const posixPaths = writtenFiles.map(file => file.split(path.sep).join('/'))
  if (new Set(posixPaths.map(file => file.toLowerCase())).size !== posixPaths.length) {
    throw new RequestError('Один файл передан несколько раз.')
  }
  const [conflict] = fileFolderConflicts(posixPaths)
  if (conflict) throw new RequestError(`${conflict}: ${PATH_CONFLICT_REASON}`)

  const git = (...args) => execFileAsync('git', ['--literal-pathspecs', ...args, '--', ...writtenFiles], { cwd: ROOT })
  const before = await git('status', '--porcelain', '--ignored')
  if (before.stdout.trim()) {
    return {
      status: 409,
      payload: { ok: false, error: 'Файлы задачи содержат локальные изменения или исключены из Git. Проверьте git status --ignored.' },
    }
  }

  // Всё, что может не получиться, выясняем до первой записи.
  const originals = []
  for (const [index, target] of targets.entries()) {
    const stats = await fs.stat(target).catch(() => null)
    if (stats && !stats.isFile()) throw new RequestError(`Это не файл: ${writtenFiles[index]}`)
    originals.push(await readIfExists(target))
  }

  const createdDirs = new Set()
  try {
    for (const [index, target] of targets.entries()) {
      for (let dir = path.dirname(target); dir !== ROOT; dir = path.dirname(dir)) {
        if (!(await fs.stat(dir).catch(() => null))) createdDirs.add(dir)
      }
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, changes[index].content, 'utf8')
    }

    await git('add')
    const status = await git('status', '--porcelain')
    if (!status.stdout.trim()) {
      return { status: 200, payload: { ok: true, summary: 'Нет новых изменений для коммита в локальном git.' } }
    }
    await git('commit', '--only', '-m', commitMessage)
  } catch (error) {
    await git('reset', '-q').catch(() => {})
    const restored = await restoreFiles(targets, originals, createdDirs)
    const reason = String(error.stderr || '').trim() || error.message
    throw new RequestError(
      `Коммит не создан: ${reason}\n` +
        (restored ? 'Файлы возвращены в прежнее состояние.' : 'Вернуть все файлы не удалось — проверьте git status.'),
      500,
    )
  }

  const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT })
  const hash = stdout.trim()
  return {
    status: 200,
    payload: { ok: true, hash, summary: `Коммит ${hash} создан (записано файлов: ${writtenFiles.length}).` },
  }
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
      const authorized = isAuthorized(req)
      const details = authorized ? { cwd: ROOT, branch: await currentBranch() } : {}
      sendJson(res, 200, { ok: true, authorized, ...details }, origin)
      return
    }

    if (req.method === 'POST' && !isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: 'Неверный токен bridge. Скопируйте его из терминала, где запущен bridge.' }, origin)
      return
    }

    if (req.method === 'POST' && req.url === '/files/read') {
      const { paths } = await readJsonBody(req)
      if (!Array.isArray(paths) || paths.length > MAX_READ_FILES ||
          paths.some(item => typeof item !== 'string' || !item)) {
        throw new RequestError(`Передайте не более ${MAX_READ_FILES} путей.`)
      }
      sendJson(res, 200, { ok: true, files: await Promise.all(paths.map(readWorkspaceFile)) }, origin)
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

      const { status, payload } = await oneCommitAtATime(() => commitTaskFiles(commitMessage, changes))
      sendJson(res, status, payload, origin)
      return
    }

    if (req.method === 'POST' && req.url === '/logs') {
      const entry = await readJsonBody(req)
      const logFile = await resolveInsideRoot('logs/devmeai.log')
      await fs.mkdir(path.dirname(logFile), { recursive: true })
      await fs.appendFile(logFile, `${JSON.stringify(entry)}\n`, 'utf8')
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
    const status = error instanceof RequestError ? error.status : 500
    sendJson(res, status, { ok: false, error: error instanceof Error ? error.message : String(error) }, origin)
  }
})

// Отдельные группы процессов не получают Ctrl+C от терминала, поэтому гасим их сами.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    for (const child of runningCommands) killTree(child, 'SIGKILL')
    process.exit(0)
  })
}

server.listen(PORT, HOST, () => {
  const tokenHint = process.env.DEVMEAI_BRIDGE_TOKEN ? 'из DEVMEAI_BRIDGE_TOKEN' : TOKEN
  console.log(
    `[DevMeAi Bridge] Listening on http://${HOST}:${server.address().port} (cwd: ${ROOT})\n` +
    `[DevMeAi Bridge] Token: ${tokenHint}`,
  )
})
