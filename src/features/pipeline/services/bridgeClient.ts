import type { BridgeHealth, CommandRunResult, FileChange } from '../types.ts'

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:4177'

export async function checkBridgeHealth(baseUrl = DEFAULT_BRIDGE_URL): Promise<BridgeHealth> {
  try {
    const response = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(2500),
    })
    if (!response.ok) return { online: false }
    const data = (await response.json()) as { ok?: boolean; cwd?: string; branch?: string }
    return { online: Boolean(data.ok), cwd: data.cwd, branch: data.branch }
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, changes }),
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
    headers: { 'Content-Type': 'application/json' },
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
