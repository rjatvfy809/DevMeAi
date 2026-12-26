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
    if (!parsed || parsed.version !== 1 || typeof parsed.stage !== 'string') {
      return null
    }

    const normalized: PipelineSnapshot = {
      version: 1,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      stage: parsed.stage as PipelineStage,
      interruptedStage: parsed.interruptedStage,
      userPrompt: typeof parsed.userPrompt === 'string' ? parsed.userPrompt : '',
      requirements: Array.isArray(parsed.requirements) ? parsed.requirements : [],
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      qaChecks: Array.isArray(parsed.qaChecks) ? parsed.qaChecks : [],
      changes: Array.isArray(parsed.changes) ? parsed.changes : [],
      reviewVerdict: parsed.reviewVerdict,
      qaVerdict: parsed.qaVerdict,
      reviewCycle: typeof parsed.reviewCycle === 'number' ? parsed.reviewCycle : 0,
      qaCycle: typeof parsed.qaCycle === 'number' ? parsed.qaCycle : 0,
      commitMessage: typeof parsed.commitMessage === 'string' ? parsed.commitMessage : '',
      commitResult: parsed.commitResult,
      releasePlan: parsed.releasePlan,
      releaseLogs: Array.isArray(parsed.releaseLogs) ? parsed.releaseLogs : [],
      monitoringInput: typeof parsed.monitoringInput === 'string' ? parsed.monitoringInput : '',
      monitoringReport: parsed.monitoringReport,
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
