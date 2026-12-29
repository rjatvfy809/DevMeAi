import type { FileChange } from '../types.ts'

export type DiffLineKind = 'add' | 'del' | 'hunk' | 'meta' | 'ctx'

export interface DiffLine {
  kind: DiffLineKind
  text: string
}

export function parseUnifiedDiff(diff: string): DiffLine[] {
  return diff
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git')) {
        return { kind: 'meta' as const, text: line }
      }
      if (line.startsWith('@@')) {
        return { kind: 'hunk' as const, text: line }
      }
      if (line.startsWith('+')) {
        return { kind: 'add' as const, text: line }
      }
      if (line.startsWith('-')) {
        return { kind: 'del' as const, text: line }
      }
      return { kind: 'ctx' as const, text: line }
    })
}

const CONTEXT_LINES = 3
const MAX_LCS_CELLS = 4_000_000

interface LineOp {
  tag: ' ' | '-' | '+'
  line: string
}

// Строка хранится вместе с '\n', чтобы изменение концовки файла тоже попадало в diff.
function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

function lineOps(before: string[], after: string[]): LineOp[] {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head++
  let tail = 0
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++
  }

  const a = before.slice(head, before.length - tail)
  const b = after.slice(head, after.length - tail)
  const ops: LineOp[] = before.slice(0, head).map((line) => ({ tag: ' ', line }))
  let i = 0
  let j = 0

  if (a.length * b.length <= MAX_LCS_CELLS) {
    const width = b.length + 1
    const lcs = new Uint32Array((a.length + 1) * width)
    for (let x = a.length - 1; x >= 0; x--) {
      for (let y = b.length - 1; y >= 0; y--) {
        lcs[x * width + y] =
          a[x] === b[y]
            ? lcs[(x + 1) * width + y + 1]! + 1
            : Math.max(lcs[(x + 1) * width + y]!, lcs[x * width + y + 1]!)
      }
    }
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        ops.push({ tag: ' ', line: a[i]! })
        i++
        j++
      } else if (lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!) {
        ops.push({ tag: '-', line: a[i++]! })
      } else {
        ops.push({ tag: '+', line: b[j++]! })
      }
    }
  }
  while (i < a.length) ops.push({ tag: '-', line: a[i++]! })
  while (j < b.length) ops.push({ tag: '+', line: b[j++]! })

  return ops.concat(before.slice(before.length - tail).map((line) => ({ tag: ' ', line })))
}

/** Фактическая разница между файлом на диске (null — нет файла) и тем, что будет записано. */
export function createUnifiedDiff(path: string, original: string | null, updated: string): string {
  if (original === updated) return ''
  const ops = lineOps(splitLines(original ?? ''), splitLines(updated))
  const name = path.includes(' ') ? `${path}\t` : path
  const out = [`diff --git a/${path} b/${path}`]
  if (original === null) out.push('new file mode 100644')
  if (ops.length) out.push(original === null ? '--- /dev/null' : `--- a/${name}`, `+++ b/${name}`)

  const changed = ops.flatMap((op, index) => (op.tag === ' ' ? [] : [index]))
  let oldBefore = 0
  let newBefore = 0
  let cursor = 0
  for (let k = 0; k < changed.length; ) {
    const start = Math.max(changed[k]! - CONTEXT_LINES, cursor)
    let last = changed[k]!
    while (k < changed.length && changed[k]! - last <= CONTEXT_LINES * 2 + 1) last = changed[k++]!
    const end = Math.min(last + CONTEXT_LINES + 1, ops.length)

    // пропущенные между блоками строки общие для обеих версий
    oldBefore += start - cursor
    newBefore += start - cursor
    const hunk = ops.slice(start, end)
    const oldCount = hunk.filter((op) => op.tag !== '+').length
    const newCount = hunk.filter((op) => op.tag !== '-').length
    out.push(
      `@@ -${oldCount ? oldBefore + 1 : oldBefore},${oldCount} +${newCount ? newBefore + 1 : newBefore},${newCount} @@`,
    )
    for (const op of hunk) {
      if (op.line.endsWith('\n')) out.push(op.tag + op.line.slice(0, -1))
      else out.push(op.tag + op.line, '\\ No newline at end of file')
    }
    oldBefore += oldCount
    newBefore += newCount
    cursor = end
  }

  return out.join('\n')
}

/** Что показывать человеку и ролям-проверяющим. */
export function reviewBody(change: FileChange): string {
  if (change.blocked) return `НЕ БУДЕТ ЗАПИСАНО: ${change.blocked}\n${change.diff}`
  if (change.original === undefined && change.content !== undefined) {
    return `Оригинал недоступен. Полное содержимое для записи:\n${change.content}`
  }
  return change.diff || 'Файл не меняется.'
}

export function buildPatchContent(changes: FileChange[]): string {
  return changes
    .filter((change) => change.diff)
    .map((change) => {
      // только переводы строк по краям: пробел в конце — это пустая строка контекста
      const normalized = change.diff.replace(/^\n+|\n+$/g, '')
      if (normalized.startsWith('diff --git') || normalized.startsWith('--- ')) {
        return normalized
      }
      return [
        `diff --git a/${change.path} b/${change.path}`,
        `--- a/${change.path}`,
        `+++ b/${change.path}`,
        normalized,
      ].join('\n')
    })
    .join('\n')
    .concat('\n')
}

export function downloadPatch(changes: FileChange[], filename = 'devmeai-changes.patch'): void {
  const blob = new Blob([buildPatchContent(changes)], { type: 'text/x-diff;charset=utf-8' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
