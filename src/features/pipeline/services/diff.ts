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

export function buildPatchContent(changes: FileChange[]): string {
  return changes
    .map((change) => {
      const normalized = change.diff.trim()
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
    .join('\n\n')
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
