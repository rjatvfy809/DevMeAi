<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Download, GitCommitHorizontal, RotateCcw } from '@lucide/vue'
import type { BridgeHealth, FileChange, PlannedTask, RequirementItem, ReviewVerdict } from '../types'
import { reviewBody } from '../services/diff'
import BridgeTokenField from './BridgeTokenField.vue'
import DiffViewer from './DiffViewer.vue'

const commitMessage = defineModel<string>('commitMessage', { required: true })

const props = defineProps<{
  requirements: RequirementItem[]
  tasks: PlannedTask[]
  changes: FileChange[]
  reviewVerdict?: ReviewVerdict
  qaVerdict?: ReviewVerdict
  bridge: BridgeHealth
  busy: boolean
  /** Изменения уже приняты: повторно их не записывают. */
  committed?: boolean
}>()

defineEmits<{
  accept: []
  rework: []
  refreshBridge: []
  downloadPatch: []
}>()

const rejected = computed(
  () => !(props.reviewVerdict?.approved && props.qaVerdict?.approved),
)
const override = ref(false)
// Согласие относится к конкретным замечаниям и на новый результат не переносится.
watch(
  () => [props.reviewVerdict, props.qaVerdict],
  () => (override.value = false),
)

function changesForTask(taskId: string): FileChange[] {
  const matched = props.changes.filter((change) => change.taskId === taskId)
  return matched.length ? matched : props.changes
}
</script>

<template>
  <div class="acceptance">
    <div>
      <b class="role-heading">Разработчик · Код-ревью · Тестировщик</b>
      <small>Приёмка: проверьте требования и diff решённых задач перед коммитом.</small>
    </div>

    <div class="verdicts">
      <div v-if="reviewVerdict" class="verdict-chip" :class="{ ok: reviewVerdict.approved }">
        <b>Код-ревью:</b> {{ reviewVerdict.approved ? 'Одобрено' : 'Есть замечания' }} —
        {{ reviewVerdict.summary }}
      </div>
      <div v-if="qaVerdict" class="verdict-chip" :class="{ ok: qaVerdict.approved }">
        <b>QA:</b> {{ qaVerdict.approved ? 'Пройдено' : 'Есть замечания' }} —
        {{ qaVerdict.summary }}
      </div>
    </div>

    <div class="section-block">
      <h3>Требования</h3>
      <label v-for="req in requirements" :key="req.id" class="req-check">
        <input v-model="req.met" type="checkbox" :disabled="busy" />
        <span>{{ req.text }}</span>
      </label>
    </div>

    <div class="section-block">
      <h3>Решённые задачи (нажмите, чтобы открыть git diff)</h3>
      <details v-for="task in tasks" :key="task.id" class="task-accordion">
        <summary>
          <span class="task-summary">
            <Check :size="15" aria-hidden="true" />
            <b>{{ task.id }} · {{ task.title }}</b>
          </span>
          <small>{{ changesForTask(task.id).length }} файл(ов)</small>
        </summary>
        <p class="task-desc">{{ task.description }}</p>
        <DiffViewer
          v-for="(change, idx) in changesForTask(task.id)"
          :key="`${task.id}-${change.path}-${idx}`"
          :path="change.path"
          :summary="change.summary"
          :diff="reviewBody(change)"
        />
      </details>
    </div>

    <p v-if="committed" class="bridge-status">
      Изменения приняты. Результат — в блоке DevOps-инженера ниже.
    </p>
    <div v-else class="commit-box">
      <label v-if="rejected" class="req-check">
        <input v-model="override" type="checkbox" :disabled="busy" />
        <span>Принять несмотря на замечания: проверяющие не одобрили изменения</span>
      </label>
      <label>
        Сообщение коммита
        <input v-model="commitMessage" class="commit-input" :disabled="busy" />
      </label>

      <small class="bridge-status">
        {{
          !bridge.online
            ? 'Локальный bridge не запущен (npm run bridge): при подтверждении файлы запишутся через File System API или скачается .patch.'
            : bridge.authorized
              ? `Локальный git-bridge подключён (ветка: ${bridge.branch || 'main'}) — коммит будет выполнен автоматически.`
              : 'Локальный bridge запущен, но нужен токен — без него коммит не выполнится.'
        }}
      </small>
      <BridgeTokenField
        v-if="bridge.online && !bridge.authorized"
        :busy="busy"
        :rejected="bridge.rejected"
        @saved="$emit('refreshBridge')"
      />

      <div class="tools commit-actions">
        <button type="button" :disabled="busy" @click="$emit('refreshBridge')">
          Проверить bridge
        </button>
        <button type="button" :disabled="busy" @click="$emit('downloadPatch')">
          <Download :size="16" />
          Скачать .patch
        </button>
        <button v-if="rejected" type="button" :disabled="busy" @click="$emit('rework')">
          <RotateCcw :size="16" />
          Запустить разработчика снова
        </button>
        <button
          type="button"
          class="primary"
          :disabled="busy || (rejected && !override)"
          @click="$emit('accept')"
        >
          <GitCommitHorizontal :size="17" />
          Принять и закоммитить
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.acceptance {
  display: grid;
  gap: 18px;
}

.role-heading {
  color: var(--accent);
  font-size: 16px;
}

.verdicts {
  display: grid;
  gap: 8px;
}

.verdict-chip {
  padding: 10px 14px;
  border-radius: 14px;
  border: var(--edge);
  background: #441e1777;
  font-size: 13px;
  color: #ffdfbf;
}

.verdict-chip.ok {
  background: #103b3877;
  color: #b7ffec;
}

.section-block h3 {
  margin: 0 0 10px;
  font-size: 15px;
  color: var(--accent);
}

.req-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 14px;
  color: var(--muted);
  margin-bottom: 6px;
}

.req-check input {
  flex: none;
  margin-top: 4px;
  accent-color: var(--accent);
}

.task-accordion {
  margin-top: 8px;
  background: #06182788;
  color: var(--ink);
}

.task-accordion summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  list-style: none;
}

.task-summary {
  display: flex;
  align-items: center;
  gap: 8px;
}

.task-summary :deep(svg) {
  color: #81dfff;
}

.task-desc {
  font-size: 13px;
  margin: 10px 0 4px;
}

.commit-box {
  display: grid;
  gap: 10px;
  padding-top: 8px;
  border-top: var(--edge);
}

.commit-box label {
  display: grid;
  gap: 6px;
  font-size: 14px;
  color: var(--muted);
}

.commit-input {
  padding: 10px 12px;
  border-radius: 12px;
  border: var(--edge);
  background: #07132066;
  color: var(--ink);
}

.commit-actions {
  justify-content: flex-end;
}

.primary {
  background-color: var(--accent);
  color: #082635;
}

.primary :deep(svg) {
  color: #082635;
}

.primary:hover:enabled {
  background-color: #c7fcff;
}
</style>
