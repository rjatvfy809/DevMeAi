import type {
  CommandRunResult,
  CommitResult,
  FileChange,
  MonitoringReport,
  PipelineStage,
  PlannedTask,
  QaCheck,
  ReleasePlan,
  RequirementItem,
  ReviewVerdict,
} from '../types.ts'

export const CHECKPOINT_STORAGE_KEY = 'devmeai-pipeline-checkpoint-v1'

export interface PipelineSnapshot {
  version: 1
  savedAt: number
  stage: PipelineStage
  interruptedStage?: PipelineStage
  userPrompt: string
  requirements: RequirementItem[]
  tasks: PlannedTask[]
  qaChecks: QaCheck[]
  changes: FileChange[]
  reviewVerdict?: ReviewVerdict
  qaVerdict?: ReviewVerdict
  reviewCycle: number
  qaCycle: number
  commitMessage: string
  commitResult?: CommitResult
  releasePlan?: ReleasePlan
  releaseLogs: CommandRunResult[]
  monitoringInput: string
  monitoringReport?: MonitoringReport
}

const STAGES = new Set<PipelineStage>([
  'idle',
  'planning',
  'plan_review',
  'developing',
  'reviewing',
  'testing',
  'acceptance',
  'releasing',
  'monitoring',
])

type Raw = Record<string, unknown>

// Сохранение могло быть повреждено или отредактировано: экран рисует только целые записи.
const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isText) : [])

function items<T>(value: unknown, ...required: string[]): T[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item) => isObject(item) && required.every((key) => isText(item[key])),
  ) as T[]
}

function record<T>(value: unknown, ...required: string[]): (T & Raw) | undefined {
  return items<T & Raw>([value], ...required)[0]
}

function verdict(value: unknown): ReviewVerdict | undefined {
  const found = record<ReviewVerdict>(value, 'summary')
  return found && { ...found, approved: found.approved === true, issues: texts(found.issues) }
}

const TRANSIENT_STAGES = new Set<PipelineStage>(['planning', 'developing', 'reviewing', 'testing'])

export function normalizeRestoredSnapshot(snapshot: PipelineSnapshot): PipelineSnapshot {
  if (!TRANSIENT_STAGES.has(snapshot.stage)) {
    return snapshot
  }

  const fallbackStage: PipelineStage =
    snapshot.stage === 'planning'
      ? 'idle'
      : snapshot.tasks.length > 0
        ? 'plan_review'
        : 'idle'

  return {
    ...snapshot,
    interruptedStage: snapshot.stage,
    stage: fallbackStage,
  }
}

export function serializeSnapshot(snapshot: PipelineSnapshot): string {
  return JSON.stringify(snapshot, null, 2)
}

export function parseSnapshot(raw: string): PipelineSnapshot | null {
  try {
    const parsed = JSON.parse(raw) as Partial<PipelineSnapshot> | null
    if (!parsed || parsed.version !== 1 || !STAGES.has(parsed.stage as PipelineStage)) {
      return null
    }

    const tasks = items<PlannedTask>(parsed.tasks, 'id', 'title', 'description').map((task) => ({
      ...task,
      files: texts(task.files),
    }))
    const release = record<ReleasePlan>(parsed.releasePlan, 'summary', 'rollback')
    const report = record<MonitoringReport>(
      parsed.monitoringReport,
      'severity',
      'rootCause',
      'workaround',
      'followUpTask',
    )
    const commit = record<CommitResult>(parsed.commitResult, 'mode', 'summary')

    const normalized: PipelineSnapshot = {
      version: 1,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      // Без задач следующим этапам нечего показывать и нечем управлять.
      stage: tasks.length ? (parsed.stage as PipelineStage) : 'idle',
      interruptedStage: parsed.interruptedStage,
      userPrompt: isText(parsed.userPrompt) ? parsed.userPrompt : '',
      requirements: items<RequirementItem>(parsed.requirements, 'id', 'text'),
      tasks,
      qaChecks: items<QaCheck>(parsed.qaChecks, 'id', 'title', 'criteria'),
      changes: items<FileChange>(parsed.changes, 'path', 'summary', 'diff').map((change) => ({
        ...change,
        content: isText(change.content) ? change.content : undefined,
      })),
      reviewVerdict: verdict(parsed.reviewVerdict),
      qaVerdict: verdict(parsed.qaVerdict),
      reviewCycle: typeof parsed.reviewCycle === 'number' ? parsed.reviewCycle : 0,
      qaCycle: typeof parsed.qaCycle === 'number' ? parsed.qaCycle : 0,
      commitMessage: isText(parsed.commitMessage) ? parsed.commitMessage : '',
      commitResult: commit,
      releasePlan: release && { ...release, commands: texts(release.commands) },
      releaseLogs: items<CommandRunResult>(parsed.releaseLogs, 'command', 'output'),
      monitoringInput: isText(parsed.monitoringInput) ? parsed.monitoringInput : '',
      monitoringReport: report && { ...report, files: texts(report.files) },
    }

    return normalizeRestoredSnapshot(normalized)
  } catch {
    return null
  }
}

export function downloadSnapshot(snapshot: PipelineSnapshot): void {
  const blob = new Blob([serializeSnapshot(snapshot)], { type: 'application/json;charset=utf-8' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = `devmeai-checkpoint-${new Date(snapshot.savedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
