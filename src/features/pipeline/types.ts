export type PipelineStage =
  | 'idle'
  | 'planning'
  | 'plan_review'
  | 'developing'
  | 'reviewing'
  | 'testing'
  | 'acceptance'
  | 'releasing'
  | 'monitoring'

export interface RequirementItem {
  id: string
  text: string
  met: boolean
}

export interface PlannedTask {
  id: string
  title: string
  description: string
  files: string[]
  selected: boolean
}

export interface QaCheck {
  id: string
  title: string
  criteria: string
  selected: boolean
}

export interface FileChange {
  path: string
  taskId?: string
  summary: string
  diff: string
  content?: string
  /** Файл, который видел разработчик: null — нового файла ещё нет, undefined — не читали. */
  original?: string | null
  /** Почему content отброшен и файл не будет записан. */
  blocked?: string
}

export interface ReviewVerdict {
  approved: boolean
  summary: string
  issues: string[]
}

export interface ReleasePlan {
  summary: string
  commands: string[]
  rollback: string
}

export interface CommandRunResult {
  command: string
  ok: boolean
  exitCode: number
  output: string
}

export interface CommitResult {
  mode: 'bridge' | 'browser-fs' | 'patch'
  summary: string
  hash?: string
}

export interface MonitoringReport {
  severity: string
  rootCause: string
  files: string[]
  workaround: string
  followUpTask: string
}

export interface BridgeHealth {
  online: boolean
  authorized?: boolean
  /** Токен был отправлен, но bridge его не принял. */
  rejected?: boolean
  cwd?: string
  branch?: string
}

/** Больше доработок подряд не помогают, а квота уходит. */
export const MAX_CYCLES = 10

export interface CycleLimits {
  review: number
  testing: number
}
