<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RotateCcw, Square } from '@lucide/vue'
import { MAX_MESSAGE_CHARS, TOO_LONG, isBlank } from '../data/limits'
import type { ChatRole, Entry } from '@/types'
import { suppressSmartScroll } from '@/shared/composables/useSmartSectionScroll'
import { explainError } from '@/shared/lib/error'
import { findSecret } from '@/shared/lib/secrets'
import { ensureAccess } from '@/shared/lib/gate'
import type { CycleLimits, PipelineStage } from '@/features/pipeline/types'
import { usePipeline } from '@/features/pipeline/composables/usePipeline'
import AcceptanceCard from '@/features/pipeline/components/AcceptanceCard.vue'
import DevOpsCard from '@/features/pipeline/components/DevOpsCard.vue'
import DiffViewer from '@/features/pipeline/components/DiffViewer.vue'
import { downloadPatch, reviewBody } from '@/features/pipeline/services/diff'
import MonitoringCard from '@/features/pipeline/components/MonitoringCard.vue'
import PlanReviewCard from '@/features/pipeline/components/PlanReviewCard.vue'
import { useAttachments } from '../composables/useAttachments'
import { useAudioRecorder } from '../composables/useAudioRecorder'
import { useChat } from '../composables/useChat'
import ConfirmDeleteDialog from './ConfirmDeleteDialog.vue'
import MessageComposer from './MessageComposer.vue'
import MessageThread from './MessageThread.vue'
import SendReviewDialog from './SendReviewDialog.vue'

const STAGE_ORDER: Record<PipelineStage, number> = {
  idle: 0,
  planning: 1,
  plan_review: 2,
  developing: 3,
  reviewing: 4,
  testing: 5,
  acceptance: 6,
  releasing: 7,
  monitoring: 8,
}

const props = defineProps<{
  roles: ChatRole[]
  entries: Entry[]
  indexing: boolean
  directory?: FileSystemDirectoryHandle
  acceptanceAI: boolean
  cycleLimits: CycleLimits
}>()

const emit = defineEmits<{
  configure: [id: string]
  filesWritten: []
}>()

const composerRef = ref<InstanceType<typeof MessageComposer>>()
const reviewDialog = ref<InstanceType<typeof SendReviewDialog>>()
const confirmDeleteDialog = ref<InstanceType<typeof ConfirmDeleteDialog>>()

const architectBlockRef = ref<HTMLElement>()
const devBlockRef = ref<HTMLElement>()
const reviewBlockRef = ref<HTMLElement>()
const qaBlockRef = ref<HTMLElement>()
const acceptanceBlockRef = ref<HTMLElement>()
const devopsBlockRef = ref<HTMLElement>()
const monitoringBlockRef = ref<HTMLElement>()

const { attachments, attach, attachMany, remove: removeAttachment, clear: clearAttachments } =
  useAttachments()

const chat = useChat({
  roles: () => props.roles,
  entries: () => props.entries,
  indexing: () => props.indexing,
  attachments,
  clearAttachments,
  onConfigureRole: (id) => emit('configure', id),
  onOpenReview: () => reviewDialog.value?.open(),
  onCloseReview: () => reviewDialog.value?.close(),
  isReviewOpen: () => Boolean(reviewDialog.value?.isOpen()),
})

const pipeline = usePipeline({
  roles: () => props.roles,
  entries: () => props.entries,
  directory: () => props.directory,
  acceptanceAI: () => props.acceptanceAI,
  cycleLimits: () => props.cycleLimits,
  onFilesWritten: () => emit('filesWritten'),
})

const stageRank = computed(() => STAGE_ORDER[pipeline.stage.value])

// Архитектор не ответил — задача возвращается в пустое поле, чтобы не набирать её заново.
watch(
  () => pipeline.stage.value,
  (next, previous) => {
    if (previous === 'planning' && next === 'idle' && !chat.message.value) {
      chat.message.value = pipeline.userPrompt.value
    }
  },
)

const { recording, waiting, toggleRecording } = useAudioRecorder(
  (file) => attach(file),
  (message) => {
    chat.error.value = message
  },
)

/** Сообщение с секретом, о котором уже предупредили: повторная отправка проходит. */
let warnedMessage = ''

async function handleSubmit(event?: KeyboardEvent) {
  if (event?.shiftKey || event?.isComposing) return
  event?.preventDefault()

  const secret = findSecret(chat.message.value)
  if (secret && warnedMessage !== chat.message.value) {
    warnedMessage = chat.message.value
    chat.error.value = `В сообщении есть ${secret} — модель получит его как есть. Уберите секрет или отправьте ещё раз.`
    return
  }

  if (attachments.value.length === 0) {
    const question = chat.message.value.trim()
    if (isBlank(question) || pipeline.busy.value || recording.value || waiting.value) return
    chat.error.value = ''
    if (question.length > MAX_MESSAGE_CHARS) {
      chat.error.value = TOO_LONG
      return
    }
    // Вход спрашиваем до очистки поля: после отмены написанное не пропадает.
    try {
      await ensureAccess()
    } catch (err) {
      chat.error.value = explainError(err)
      return
    }
    chat.message.value = ''
    await pipeline.startPlanning(question)
    return
  }

  await chat.prepareSubmit({ recording: recording.value, waiting: waiting.value })
}

async function handleDeliver() {
  await chat.deliver()
  await nextTick()
  if (!reviewDialog.value?.isOpen()) {
    composerRef.value?.focusField()
  }
}

async function handleConfirmDelete(targetId: number | null) {
  await chat.eraseMessage(targetId)
  confirmDeleteDialog.value?.close()
}

function scrollToBlock(el?: HTMLElement) {
  if (!el) return
  suppressSmartScroll(900)
  requestAnimationFrame(() => {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

watch(
  () => pipeline.stage.value,
  async (nextStage) => {
    if (nextStage === 'idle') return
    await nextTick()
    const targetByStage: Partial<Record<PipelineStage, HTMLElement | undefined>> = {
      planning: architectBlockRef.value,
      plan_review: architectBlockRef.value,
      developing: devBlockRef.value,
      reviewing: reviewBlockRef.value,
      testing: qaBlockRef.value,
      acceptance: acceptanceBlockRef.value,
      releasing: devopsBlockRef.value,
      monitoring: monitoringBlockRef.value,
    }
    scrollToBlock(targetByStage[nextStage])
  },
)

watch(
  () => chat.pendingAuthor.value,
  async (author) => {
    if (!author) return
    await nextTick()
    suppressSmartScroll(900)
    document.querySelector('.pending-reply')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  },
)
</script>

<template>
  <section aria-label="Чат и конвейер команды ИИ">
    <MessageThread
      :history="chat.history.value"
      :disabled="chat.saving.value"
      :pending-author="chat.pendingAuthor.value"
      @request-delete="confirmDeleteDialog?.open($event)"
    />

    <div v-if="pipeline.stage.value === 'idle'" class="composer-dock">
      <MessageComposer
        ref="composerRef"
        v-model="chat.message.value"
        :attachments="attachments"
        :saving="chat.saving.value || pipeline.busy.value"
        :recording="recording"
        :waiting="waiting"
        :progress="chat.progress.value || pipeline.status.value"
        :error="''"
        @attach-files="attachMany"
        @remove-attachment="removeAttachment"
        @toggle-recording="toggleRecording"
        @submit="handleSubmit"
      />
    </div>

    <div v-else class="submitted-task">
      <article v-if="pipeline.userPrompt.value" class="glass">
        <div class="tools">
          <b>Вы</b>
          <button
            v-if="!pipeline.busy.value"
            type="button"
            class="compact-btn"
            @click="pipeline.resetRun()"
          >
            <RotateCcw :size="15" />
            Новая задача
          </button>
        </div>
        <p class="prompt-text">{{ pipeline.userPrompt.value }}</p>
      </article>
    </div>

    <button v-if="pipeline.stoppable.value" type="button" class="stop-run" @click="pipeline.stop()">
      <Square :size="14" />
      Стоп
    </button>

    <!-- Stage 1: Architect -->
    <div v-if="stageRank >= 1" ref="architectBlockRef" class="snap-section stage-block">
      <article v-if="pipeline.stage.value === 'planning'" class="glass" role="status">
        <b class="role-heading">
          Архитектор<span class="animated-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
        </b>
        <small v-if="pipeline.status.value">{{ pipeline.status.value }}</small>
      </article>

      <article v-else class="glass">
        <PlanReviewCard
          :requirements="pipeline.requirements.value"
          :tasks="pipeline.tasks.value"
          :qa-checks="pipeline.qaChecks.value"
          :busy="pipeline.busy.value"
          :locked="pipeline.stage.value !== 'plan_review'"
          @approve="pipeline.approvePlanAndExecute()"
          @cancel="pipeline.resetRun(true)"
        />
      </article>
    </div>

    <!-- Stage 2: Developer -->
    <div v-if="stageRank >= 3" ref="devBlockRef" class="snap-section stage-block">
      <article v-if="pipeline.stage.value === 'developing'" class="glass" role="status">
        <b class="role-heading">
          Разработчик<span class="animated-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
        </b>
        <small v-if="pipeline.status.value">{{ pipeline.status.value }}</small>
        <small v-if="pipeline.reviewCycle.value || pipeline.qaCycle.value">
          Доработка · ревью: {{ pipeline.reviewCycle.value }} / {{ cycleLimits.review }} · QA:
          {{ pipeline.qaCycle.value }} / {{ cycleLimits.testing }}
        </small>
      </article>

      <article v-else class="glass">
        <b class="role-heading">Разработчик</b>
        <small>Подготовлено изменений по файлам: {{ pipeline.changes.value.length }}</small>
        <details v-if="pipeline.sentFiles.value.length">
          <summary>Модели отправлены полные тексты файлов: {{ pipeline.sentFiles.value.length }}</summary>
          <small v-for="path in pipeline.sentFiles.value" :key="path" class="sent-file">{{ path }}</small>
        </details>
        <DiffViewer
          v-for="(change, idx) in pipeline.changes.value"
          :key="`dev-${change.path}-${idx}`"
          :path="change.path"
          :summary="change.summary"
          :diff="reviewBody(change)"
        />
      </article>
    </div>

    <!-- Stage 3: Reviewer -->
    <div v-if="stageRank >= 4" ref="reviewBlockRef" class="snap-section stage-block">
      <article v-if="pipeline.stage.value === 'reviewing'" class="glass" role="status">
        <b class="role-heading">
          Ревьюер<span class="animated-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
        </b>
        <small v-if="pipeline.status.value">{{ pipeline.status.value }}</small>
        <small>Проверка {{ pipeline.reviewCycle.value + 1 }} / {{ cycleLimits.review + 1 }}</small>
      </article>

      <article v-else-if="pipeline.reviewVerdict.value" class="glass">
        <b class="role-heading">Ревьюер</b>
        <p class="verdict-status" :class="{ ok: pipeline.reviewVerdict.value.approved }">
          {{ pipeline.reviewVerdict.value.approved ? 'Код-ревью пройдено' : 'Есть замечания' }}
        </p>
        <p>{{ pipeline.reviewVerdict.value.summary }}</p>
        <ul v-if="pipeline.reviewVerdict.value.issues.length" class="issue-list">
          <li v-for="(issue, idx) in pipeline.reviewVerdict.value.issues" :key="idx">{{ issue }}</li>
        </ul>
      </article>
    </div>

    <!-- Stage 4: QA Tester -->
    <div v-if="stageRank >= 5" ref="qaBlockRef" class="snap-section stage-block">
      <article v-if="pipeline.stage.value === 'testing'" class="glass" role="status">
        <b class="role-heading">
          Тестировщик<span class="animated-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
        </b>
        <small v-if="pipeline.status.value">{{ pipeline.status.value }}</small>
        <small>Проверка {{ pipeline.qaCycle.value + 1 }} / {{ cycleLimits.testing + 1 }}</small>
      </article>

      <article v-else-if="pipeline.qaVerdict.value" class="glass">
        <b class="role-heading">Тестировщик</b>
        <p class="verdict-status" :class="{ ok: pipeline.qaVerdict.value.approved }">
          {{ pipeline.qaVerdict.value.approved ? 'Проверки QA пройдены' : 'Найдены дефекты' }}
        </p>
        <p>{{ pipeline.qaVerdict.value.summary }}</p>
        <ul v-if="pipeline.qaVerdict.value.issues.length" class="issue-list">
          <li v-for="(issue, idx) in pipeline.qaVerdict.value.issues" :key="idx">{{ issue }}</li>
        </ul>
      </article>
    </div>

    <!-- Stage 5: Acceptance -->
    <div v-if="stageRank >= 6" ref="acceptanceBlockRef" class="snap-section stage-block">
      <article class="glass">
        <AcceptanceCard
          v-model:commit-message="pipeline.commitMessage.value"
          :requirements="pipeline.requirements.value"
          :tasks="pipeline.activeTasks.value"
          :changes="pipeline.changes.value"
          :review-verdict="pipeline.reviewVerdict.value"
          :qa-verdict="pipeline.qaVerdict.value"
          :bridge="pipeline.bridge.value"
          :busy="pipeline.busy.value"
          :committed="pipeline.stage.value !== 'acceptance'"
          @accept="pipeline.acceptAndCommit()"
          @rework="pipeline.rework()"
          @refresh-bridge="pipeline.refreshBridge()"
          @download-patch="downloadPatch(pipeline.changes.value)"
        />
      </article>
    </div>

    <!-- Stage 6: DevOps -->
    <div v-if="stageRank >= 7" ref="devopsBlockRef" class="snap-section stage-block">
      <article class="glass">
        <DevOpsCard
          :commit-result="pipeline.commitResult.value"
          :release-plan="pipeline.releasePlan.value"
          :release-logs="pipeline.releaseLogs.value"
          :bridge="pipeline.bridge.value"
          :busy="pipeline.busy.value"
          @run-command="pipeline.executeDevOpsCommand($event)"
          @refresh-bridge="pipeline.refreshBridge()"
          @proceed-monitoring="pipeline.proceedToMonitoring()"
        />
      </article>
    </div>

    <!-- Stage 7: Monitoring -->
    <div v-if="stageRank >= 8" ref="monitoringBlockRef" class="snap-section stage-block">
      <article class="glass">
        <MonitoringCard
          v-model="pipeline.monitoringInput.value"
          :report="pipeline.monitoringReport.value"
          :busy="pipeline.busy.value"
          @analyze="pipeline.analyzeMonitoringLogs()"
          @create-follow-up="pipeline.launchFollowUpTask()"
        />
      </article>
    </div>

    <ConfirmDeleteDialog
      ref="confirmDeleteDialog"
      :saving="chat.saving.value"
      @confirm="handleConfirmDelete"
    />

    <SendReviewDialog
      ref="reviewDialog"
      v-model:remember="chat.rememberConfirmation.value"
      :recipient="chat.recipient.value"
      :provider="chat.provider.value"
      :signed-in="chat.signedIn.value"
      :saving="chat.saving.value"
      :progress="chat.progress.value"
      :review-error="chat.reviewError.value"
      :attachments="attachments"
      :matches="chat.matches.value"
      @confirm="handleDeliver"
    />
  </section>
</template>

<style scoped>
.sent-file {
  display: block;
  overflow-wrap: anywhere;
}

.stop-run {
  position: fixed;
  left: 50%;
  bottom: 18px;
  z-index: 30;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 6px;
}

.submitted-task {
  margin-top: 24px;
}

.prompt-text {
  white-space: pre-wrap;
}

.compact-btn {
  padding: 8px 14px;
  font-size: 13px;
}

.stage-block {
  margin-top: 16px;
}

.role-heading {
  color: var(--accent);
  gap: 0;
}

.verdict-status {
  display: inline-block;
  margin-top: 10px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  background: #441e1799;
  color: #ffdfbf;
}

.verdict-status.ok {
  background: #103b3899;
  color: #b7ffec;
}

.issue-list {
  margin: 10px 0 0;
  padding-left: 20px;
  color: var(--muted);
  font-size: 14px;
}

.animated-dots {
  display: inline-flex;
  margin-left: 1px;
}

.animated-dots span {
  animation: dot-pulse 1.2s infinite;
  opacity: 0.2;
}

.animated-dots span:nth-child(2) {
  animation-delay: 0.2s;
}

.animated-dots span:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes dot-pulse {
  0%,
  80%,
  100% {
    opacity: 0.2;
  }
  40% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .animated-dots span {
    animation: none;
    opacity: 1;
  }
}
</style>
