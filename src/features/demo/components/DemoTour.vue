<script setup lang="ts">
// Демо проигрывает заранее записанный сценарий на настоящих карточках сервиса.
// Здесь нет обращений к моделям, сети, папкам и хранилищам браузера.
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef } from 'vue'
import { ArrowLeft, ArrowRight, X } from '@lucide/vue'
import MessageComposer from '@/features/chat/components/MessageComposer.vue'
import MessageThread from '@/features/chat/components/MessageThread.vue'
import AcceptanceCard from '@/features/pipeline/components/AcceptanceCard.vue'
import DevOpsCard from '@/features/pipeline/components/DevOpsCard.vue'
import DiffViewer from '@/features/pipeline/components/DiffViewer.vue'
import MonitoringCard from '@/features/pipeline/components/MonitoringCard.vue'
import PlanReviewCard from '@/features/pipeline/components/PlanReviewCard.vue'
import { reviewBody } from '@/features/pipeline/services/diff'
import type { CommandRunResult } from '@/features/pipeline/types'
import { buildStages } from '@/features/team/data/roles'
import type { AttachmentItem } from '@/types'
import {
  createDemoData,
  DEMO_BRIDGE,
  DEMO_FILES,
  DEMO_QUESTION,
  DEMO_STEPS,
  DEMO_TASK,
} from '../data/demoScript'

const emit = defineEmits<{ guide: [] }>()

const WORK_MS = 1200

const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const body = useTemplateRef<HTMLDivElement>('body')
const stages = buildStages(false)

const data = ref(createDemoData())
const index = ref(0)
const working = ref(false)
const indexing = ref<'idle' | 'running' | 'done'>('idle')
const task = ref(DEMO_TASK)
const commitMessage = ref('')
const logs = ref<CommandRunResult[]>([])
const errorText = ref('')
const analyzed = ref(false)
const note = ref('')
const question = ref(DEMO_QUESTION)
const attachments = ref<AttachmentItem[]>([])
const recording = ref(false)
const confirming = ref(false)
const answering = ref(false)

const step = computed(() => DEMO_STEPS[index.value]!)

const seen = new Set<number>()
const timers = new Set<number>()

function later(run: () => void, delay = WORK_MS) {
  const id = window.setTimeout(() => {
    timers.delete(id)
    run()
  }, delay)
  timers.add(id)
}

function stopTimers() {
  timers.forEach((id) => window.clearTimeout(id))
  timers.clear()
  working.value = false
  answering.value = false
  if (indexing.value === 'running') indexing.value = 'idle'
}

function show(next: number) {
  stopTimers()
  index.value = Math.min(Math.max(next, 0), DEMO_STEPS.length - 1)
  note.value = ''
  if (step.value.worker && !seen.has(index.value)) {
    working.value = true
    later(() => {
      working.value = false
      seen.add(index.value)
    })
  }
  void nextTick(() => body.value?.scrollTo({ top: 0 }))
}

const next = () => show(index.value + 1)

function reset() {
  stopTimers()
  seen.clear()
  data.value = createDemoData()
  indexing.value = 'idle'
  task.value = DEMO_TASK
  commitMessage.value = 'Добавить сумму корзины'
  logs.value = []
  errorText.value = "TypeError: Cannot read properties of undefined (reading 'map') at total"
  analyzed.value = false
  question.value = DEMO_QUESTION
  attachments.value = []
  recording.value = false
  confirming.value = false
}

function open() {
  reset()
  show(0)
  dialog.value?.showModal()
}

function close() {
  dialog.value?.close()
}

function connectFolder() {
  indexing.value = 'running'
  later(() => (indexing.value = 'done'))
}

function submitTask(event?: KeyboardEvent) {
  if (event?.shiftKey) return
  event?.preventDefault()
  if (task.value.trim()) next()
}

function runCommand(command: string) {
  logs.value.push({
    command,
    ok: true,
    exitCode: 0,
    output: 'Демо: команда не выполнялась. Настоящий вывод появится здесь.',
  })
}

function addAttachment(name: string) {
  if (attachments.value.some((item) => item.file.name === name)) return
  attachments.value.push({ file: new File([], name), url: `demo:${name}` })
  note.value = 'Демо прикрепило пример файла. Ваши файлы не читаются, микрофон не включается.'
}

function toggleRecording() {
  recording.value = !recording.value
  if (!recording.value) addAttachment('запись.webm')
}

function askToSend(event?: KeyboardEvent) {
  if (event?.shiftKey) return
  event?.preventDefault()
  if (answering.value) return
  if (question.value.trim() || attachments.value.length) confirming.value = true
}

function send() {
  confirming.value = false
  const history = data.value.history
  history.push({
    id: history.length ? history[history.length - 1]!.id + 1 : 1,
    reply: false,
    author: 'Вы',
    text: [question.value.trim(), ...attachments.value.map((item) => item.file.name)]
      .filter(Boolean)
      .join(' · '),
    files: [],
  })
  question.value = ''
  attachments.value = []
  answering.value = true
  later(() => {
    answering.value = false
    history.push({
      id: history[history.length - 1]!.id + 1,
      reply: true,
      author: 'Архитектор',
      text: 'Это демо-ответ. В настоящем чате роль разберёт вложение и найдёт похожие места в коде.',
      files: [],
    })
  })
}

function erase(id: number | null) {
  data.value.history = id === null ? [] : data.value.history.filter((item) => item.id !== id)
}

function openGuide() {
  close()
  emit('guide')
}

onBeforeUnmount(stopTimers)

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="glass demo" aria-labelledby="demo-title" @close="stopTimers">
    <div class="demo-head">
      <div>
        <small>Демо · {{ index + 1 }} из {{ DEMO_STEPS.length }} · без входа и расходов</small>
        <b id="demo-title">{{ step.title }}</b>
      </div>
      <button type="button" class="demo-close" aria-label="Закрыть демо" @click="close">
        <X :size="18" />
      </button>
    </div>
    <progress
      class="demo-progress"
      :value="index + 1"
      :max="DEMO_STEPS.length"
      aria-label="Пройдено шагов демо"
    />
    <p class="demo-hint" role="status">{{ step.hint }}</p>

    <div ref="body" class="demo-body">
      <article v-if="working" class="glass" role="status">
        <b class="demo-role">
          {{ step.worker }}<span class="demo-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
        </b>
      </article>

      <ol v-else-if="step.id === 'team'" class="demo-stages">
        <li v-for="stage in stages" :key="stage.title">
          <b>{{ stage.title }}</b> · {{ stage.kind === 'Пользователь' ? 'вы сами' : stage.kind }}
          <small>{{ stage.description }}</small>
        </li>
      </ol>

      <article v-else-if="step.id === 'setup'" class="glass">
        <ul>
          <li>Нажмите на роль: название, инструкции и модель через Puter или Polza.ai.</li>
          <li>Выбранную модель можно назначить только этой роли или всем сразу.</li>
          <li>«Редактор связей» добавляет роли и меняет порядок проверок.</li>
          <li>«Цикл» задаёт, сколько раз ревьюер и тестировщик возвращают работу.</li>
          <li>Приёмку можно доверить ИИ-менеджеру продукта. По умолчанию принимаете вы.</li>
        </ul>
      </article>

      <article v-else-if="step.id === 'project'" class="glass">
        <b>demo-shop</b>
        <button
          v-if="indexing === 'idle'"
          type="button"
          class="primary demo-action"
          @click="connectFolder"
        >
          Подключить демо-папку
        </button>
        <p v-else-if="indexing === 'running'" role="status">
          Индексация в браузере…
          <progress aria-label="Индексация" />
        </p>
        <template v-else>
          <p role="status">В индексе: 4 · Из кеша: 0</p>
          <ul class="demo-files">
            <li v-for="file in DEMO_FILES" :key="file.path">
              <code>{{ file.path }}</code>
              <small v-if="file.hidden">секреты — не читается и моделям не передаётся</small>
            </li>
          </ul>
        </template>
      </article>

      <MessageComposer
        v-else-if="step.id === 'task'"
        v-model="task"
        :attachments="[]"
        :saving="false"
        :recording="false"
        :waiting="false"
        progress=""
        error=""
        simulated
        @submit="submitTask"
        @pick-simulated-file="note = 'Вложения и голос показаны дальше, на отдельном шаге.'"
        @toggle-recording="note = 'Вложения и голос показаны дальше, на отдельном шаге.'"
      />

      <article v-else-if="step.id === 'plan'" class="glass">
        <PlanReviewCard
          :requirements="data.requirements"
          :tasks="data.tasks"
          :qa-checks="data.qaChecks"
          :busy="false"
          @approve="next"
          @cancel="show(index - 1)"
        />
      </article>

      <article v-else-if="step.id === 'develop' || step.id === 'rework'" class="glass">
        <b class="demo-role">Разработчик</b>
        <small v-if="step.id === 'rework'">Доработка · ревью: 1 / 3</small>
        <DiffViewer
          v-for="change in step.id === 'rework' ? data.finalDraft : data.firstDraft"
          :key="change.path"
          :path="change.path"
          :summary="change.summary"
          :diff="reviewBody(change)"
        />
      </article>

      <article v-else-if="step.id === 'review'" class="glass">
        <b class="demo-role">Ревьюер</b>
        <p class="demo-verdict">Есть замечания</p>
        <p>{{ data.rejected.summary }}</p>
        <ul>
          <li v-for="issue in data.rejected.issues" :key="issue">{{ issue }}</li>
        </ul>
      </article>

      <template v-else-if="step.id === 'check'">
        <article class="glass">
          <b class="demo-role">Ревьюер</b>
          <p class="demo-verdict ok">Код-ревью пройдено</p>
          <p>{{ data.review.summary }}</p>
        </article>
        <article class="glass">
          <b class="demo-role">Тестировщик</b>
          <p class="demo-verdict ok">Проверки QA пройдены</p>
          <p>{{ data.qa.summary }}</p>
        </article>
      </template>

      <article v-else-if="step.id === 'accept'" class="glass">
        <AcceptanceCard
          v-model:commit-message="commitMessage"
          :requirements="data.requirements"
          :tasks="data.tasks"
          :changes="data.finalDraft"
          :review-verdict="data.review"
          :qa-verdict="data.qa"
          :bridge="DEMO_BRIDGE"
          :busy="false"
          @accept="next"
          @refresh-bridge="note = 'Демо: bridge изображается подключённым.'"
          @download-patch="note = 'В настоящем запуске здесь скачается файл .patch.'"
        />
      </article>

      <article v-else-if="step.id === 'release'" class="glass">
        <DevOpsCard
          :commit-result="data.commit"
          :release-plan="data.release"
          :release-logs="logs"
          :bridge="DEMO_BRIDGE"
          :busy="false"
          @run-command="runCommand"
          @refresh-bridge="note = 'Демо: bridge изображается подключённым.'"
          @proceed-monitoring="next"
        />
      </article>

      <article v-else-if="step.id === 'monitor'" class="glass">
        <MonitoringCard
          v-model="errorText"
          :report="analyzed ? data.report : undefined"
          :busy="false"
          @analyze="analyzed = true"
          @create-follow-up="next"
        />
      </article>

      <template v-else-if="step.id === 'chat'">
        <MessageThread
          :history="data.history"
          :disabled="answering"
          :pending-author="answering ? 'Архитектор' : undefined"
          @request-delete="erase"
        />
        <article v-if="confirming" class="glass" role="group" aria-label="Подтверждение отправки">
          <b>Отправка через Puter</b>
          <p>
            Перед отправкой вложений сервис показывает, кто и что получит, и ждёт
            подтверждения.
          </p>
          <div class="tools">
            <button type="button" @click="confirming = false">Отмена</button>
            <button type="button" class="primary" @click="send">Отправить</button>
          </div>
        </article>
        <MessageComposer
          v-model="question"
          :attachments="attachments"
          :saving="false"
          :recording="recording"
          :waiting="false"
          progress=""
          error=""
          simulated
          @submit="askToSend"
          @pick-simulated-file="addAttachment('заметки.txt')"
          @remove-attachment="attachments.splice($event, 1)"
          @toggle-recording="toggleRecording"
        />
      </template>

      <article v-else class="glass">
        <ul>
          <li>Нужен компьютер с Chrome или Edge и аккаунт Puter или Polza.ai.</li>
          <li>Сервис попросит войти при первом настоящем действии.</li>
          <li>Запросы к моделям расходуют квоту или баланс вашего аккаунта.</li>
          <li>Задачу на исправление из наблюдения снова получает архитектор.</li>
        </ul>
        <div class="tools">
          <button type="button" @click="show(0)">Пройти ещё раз</button>
          <button type="button" class="primary" @click="openGuide">Как начать</button>
        </div>
      </article>

      <p v-if="note" class="demo-note" role="status">{{ note }}</p>
    </div>

    <footer class="demo-foot">
      <button type="button" :disabled="index === 0" @click="show(index - 1)">
        <ArrowLeft :size="16" />
        Назад
      </button>
      <button v-if="index < DEMO_STEPS.length - 1" type="button" class="primary" @click="next">
        Дальше
        <ArrowRight :size="16" />
      </button>
      <button v-else type="button" class="primary" @click="close">Закрыть демо</button>
    </footer>
  </dialog>
</template>

<style scoped>
.demo {
  width: min(880px, 96vw);
  max-height: 92vh;
  max-height: 92dvh;
  overflow: hidden;
}

.demo[open] {
  display: flex;
  flex-direction: column;
}

.demo-head,
.demo-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.demo-head b {
  display: block;
  font-size: 20px;
}

.demo-close {
  padding: 10px;
}

.demo-progress {
  width: 100%;
  height: 4px;
  margin-top: 12px;
  accent-color: var(--accent);
}

.demo-hint {
  margin: 10px 0;
  color: var(--muted);
}

.demo-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px;
}

.demo-body article {
  margin: 0 0 12px;
}

.demo-foot {
  margin-top: 12px;
}

.demo-stages li {
  margin-bottom: 10px;
}

.demo-stages small {
  display: block;
}

.demo-action {
  display: block;
  margin-top: 12px;
}

.demo-files small {
  margin-left: 8px;
}

.demo-role {
  color: var(--accent);
}

.demo-verdict {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  background: #441e1799;
  color: #ffdfbf;
}

.demo-verdict.ok {
  background: #103b3899;
  color: #b7ffec;
}

.demo-note {
  color: var(--accent);
}

.demo-dots span {
  animation: demo-pulse 1.2s infinite;
  opacity: 0.2;
}

.demo-dots span:nth-child(2) {
  animation-delay: 0.2s;
}

.demo-dots span:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes demo-pulse {
  40% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .demo-dots span {
    animation: none;
    opacity: 1;
  }
}
</style>
