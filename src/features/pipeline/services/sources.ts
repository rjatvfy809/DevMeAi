import type { FileChange } from '../types.ts'
import { isIndexableFile } from '../../indexing/services/folder.ts'
import { AUTORUN_REASON, isAutorunPath } from './autorun.mjs'
import { createUnifiedDiff } from './diff.ts'
import {
  fileFolderConflicts,
  hasUnsafeChars,
  PATH_CONFLICT_REASON,
  printablePath,
  UNSAFE_PATH_REASON,
} from './pathRules.mjs'

export const MAX_SOURCE_CHARS = 200_000

/** null — файла нет; исключение — прочитать нельзя. */
export type ReadFile = (path: string) => Promise<string | null>

export interface Workspace {
  read: ReadFile
  /** Имя корневой папки: с него начинаются пути в локальном индексе. */
  rootNames: string[]
}

// PDF читается как текст с потерями: переписывать его нельзя.
const sendable = (path: string) =>
  !/\.pdf$/i.test(path) && isIndexableFile(path.split('/').at(-1)!)

export function normalizePath(path: string): string {
  // `a//b` и `a/./b` — тот же файл, что и `a/b`: иначе две правки затёрли бы друг друга.
  return path
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment && segment !== '.')
    .join('/')
}

/** Переводит путь из индекса или ответа модели в путь относительно корня проекта. */
export async function locateFile(
  path: string,
  workspace: Workspace,
): Promise<{ path: string; content: string | null }> {
  const raw = normalizePath(path)
  const root = workspace.rootNames.find((name) => name && raw.startsWith(`${name}/`))
  const stripped = root ? raw.slice(root.length + 1) : raw
  const content = await workspace.read(stripped)
  if (content !== null || stripped === raw) return { path: stripped, content }
  const nested = await workspace.read(raw)
  return nested !== null ? { path: raw, content: nested } : { path: stripped, content: null }
}

/** Добавляет в seen полные тексты файлов, которые можно отправить модели. */
export async function loadSources(
  paths: string[],
  workspace: Workspace,
  seen: Map<string, string>,
): Promise<void> {
  let total = [...seen.values()].reduce((sum, text) => sum + text.length, 0)
  for (const requested of paths) {
    try {
      const { path, content } = await locateFile(requested, workspace)
      if (content === null || seen.has(path) || !sendable(path) || isAutorunPath(path)) continue
      // U+FFFD — файл не в UTF-8: после перезаписи текст был бы испорчен
      if (content.includes('\uFFFD')) continue
      if (total + content.length > MAX_SOURCE_CHARS) continue
      total += content.length
      seen.set(path, content)
    } catch (err) {
      console.warn('[DevMeAi Pipeline] File is not readable', { path: requested, err })
    }
  }
}

export function sourceExcerpts(seen: Map<string, string>): string[] {
  return [...seen].map(([path, text]) => `Полное содержимое файла ${path}:\n\`\`\`\n${text}\n\`\`\``)
}

// Сохраняем переводы строк и завершающий перевод оригинала: модели их часто теряют.
function matchLineEndings(content: string, original: string): string {
  let result = original.includes('\r\n') ? content.replace(/\r?\n/g, '\r\n') : content
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  if (result && original.endsWith('\n') && !result.endsWith('\n')) result += eol
  return result
}

function block(change: FileChange, reason: string): FileChange {
  return { ...change, content: undefined, original: undefined, blocked: reason }
}

/**
 * Сверяет правки с файлами проекта: подставляет настоящий diff и снимает content там,
 * где разработчик не видел файл целиком. missing — файлы, которые стоит ему дослать.
 */
export async function resolveChanges(
  changes: FileChange[],
  workspace: Workspace,
  seen: Map<string, string>,
): Promise<{ changes: FileChange[]; missing: string[] }> {
  const resolved: FileChange[] = []
  const missing: string[] = []

  for (const change of changes) {
    if (hasUnsafeChars(change.path)) {
      resolved.push(block({ ...change, path: printablePath(change.path), diff: '' }, UNSAFE_PATH_REASON))
      continue
    }
    if (change.content === undefined) {
      resolved.push(change)
      continue
    }
    try {
      const { path, content: current } = await locateFile(change.path, workspace)
      const next = { ...change, path }
      if (current === null) {
        resolved.push({ ...next, original: null, diff: createUnifiedDiff(path, null, change.content) })
      } else if (seen.get(path) === current) {
        const content = matchLineEndings(change.content, current)
        resolved.push({ ...next, content, original: current, diff: createUnifiedDiff(path, current, content) })
      } else if (isAutorunPath(path)) {
        // Модель файла не видела и не увидит, но человеку нужен настоящий diff для ручной правки.
        const content = matchLineEndings(change.content, current)
        resolved.push({ ...next, content, diff: createUnifiedDiff(path, current, content) })
      } else {
        if (sendable(path)) missing.push(path)
        resolved.push(block(next, 'разработчик не получил полное содержимое существующего файла.'))
      }
    } catch (err) {
      resolved.push(block(change, `файл нельзя прочитать: ${err instanceof Error ? err.message : err}`))
    }
  }

  const count = new Map<string, number>()
  for (const { path } of resolved) count.set(path.toLowerCase(), (count.get(path.toLowerCase()) ?? 0) + 1)
  const conflicts = fileFolderConflicts(resolved.map(({ path }) => path))
  return {
    changes: resolved.map((change) => {
      if (isAutorunPath(change.path)) return block(change, AUTORUN_REASON)
      if (change.content === undefined) return change
      if (conflicts.has(change.path)) return block(change, PATH_CONFLICT_REASON)
      return count.get(change.path.toLowerCase())! > 1
        ? block(change, 'несколько разных правок одного файла — они затёрли бы друг друга.')
        : change
    }),
    missing,
  }
}

/** Последняя проверка перед записью: не затираем то, чего разработчик не видел. */
export async function verifyTargets(changes: FileChange[], workspace: Workspace): Promise<FileChange[]> {
  const verified: FileChange[] = []
  for (const change of changes) {
    if (change.content === undefined) {
      verified.push(change)
    } else if (change.original === undefined) {
      // правки из старого checkpoint или подготовленные без доступа к проекту
      const { path, content } = await locateFile(change.path, workspace)
      if (content !== null && content !== change.content) {
        throw new Error(
          `Файл ${path} уже существует, а разработчик не видел его содержимого. Запустите разработку заново при подключённой папке или bridge.`,
        )
      }
      verified.push({ ...change, path })
    } else {
      const current = await workspace.read(change.path)
      // current === content — файл уже записан предыдущей попыткой
      if (current !== change.original && current !== change.content) {
        throw new Error(`Файл ${change.path} изменился после подготовки правок. Запустите разработку заново.`)
      }
      verified.push(change)
    }
  }
  return verified
}
