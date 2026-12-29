import type { BridgeHealth, CommandRunResult, FileChange } from '../types.ts'

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:4177'
const TOKEN_STORAGE_KEY = 'devmeai-bridge-token'
let memoryToken = ''

export function setBridgeToken(token: string): void {
  memoryToken = token.trim()
  try {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, memoryToken)
  } catch {
    // Хранилище недоступно: токен живёт до перезагрузки страницы.
  }
}

function authHeaders(): Record<string, string> {
  let token = memoryToken
  try {
    token = sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? memoryToken
  } catch {
    // См. setBridgeToken.
  }
  return token ? { 'X-DevMeAi-Token': token } : {}
}

export async function checkBridgeHealth(baseUrl = DEFAULT_BRIDGE_URL): Promise<BridgeHealth> {
  try {
    const headers = authHeaders()
    const response = await fetch(`${baseUrl}/health`, {
      headers,
      signal: AbortSignal.timeout(2500),
    })
    if (!response.ok) return { online: false }
    const data = (await response.json()) as {
      ok?: boolean
      authorized?: boolean
      cwd?: string
      branch?: string
    }
    return {
      online: Boolean(data.ok),
      authorized: data.authorized === true,
      rejected: data.authorized !== true && 'X-DevMeAi-Token' in headers,
      cwd: data.cwd,
      branch: data.branch,
    }
  } catch {
    return { online: false }
  }
}

export async function commitViaBridge(
  message: string,
  changes: FileChange[],
  baseUrl = DEFAULT_BRIDGE_URL,
): Promise<{ hash?: string; summary: string }> {
  const response = await fetch(`${baseUrl}/git/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      message,
      changes: changes.map(({ path, content }) => ({ path, content })),
    }),
  })
  const data = (await response.json()) as { ok?: boolean; hash?: string; summary?: string; error?: string }
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Не удалось выполнить git commit через локальный bridge.')
  }
  return { hash: data.hash, summary: data.summary || 'Коммит создан' }
}

export async function runDevOpsCommand(
  command: string,
  baseUrl = DEFAULT_BRIDGE_URL,
): Promise<CommandRunResult> {
  const response = await fetch(`${baseUrl}/devops/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ command }),
  })
  const data = (await response.json()) as {
    ok?: boolean
    exitCode?: number
    output?: string
    error?: string
  }
  if (!response.ok) {
    throw new Error(data.error || `Ошибка запуска команды: ${command}`)
  }
  return {
    command,
    ok: Boolean(data.ok),
    exitCode: data.exitCode ?? (data.ok ? 0 : 1),
    output: data.output || '',
  }
}

export async function readViaBridge(
  paths: string[],
  baseUrl = DEFAULT_BRIDGE_URL,
): Promise<Array<{ path: string; content?: string | null; error?: string }>> {
  const response = await fetch(`${baseUrl}/files/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ paths }),
    signal: AbortSignal.timeout(20_000),
  })
  const data = (await response.json()) as {
    ok?: boolean
    files?: Array<{ path: string; content?: string | null; error?: string }>
    error?: string
  }
  if (!response.ok || !data.ok || !data.files) {
    throw new Error(data.error || 'Не удалось прочитать файлы через локальный bridge.')
  }
  return data.files
}
