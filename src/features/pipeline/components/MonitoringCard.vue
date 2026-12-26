<script setup lang="ts">
import { ArrowRightCircle, Search } from '@lucide/vue'
import type { MonitoringReport } from '../types'

const monitoringInput = defineModel<string>({ required: true })

defineProps<{
  report?: MonitoringReport
  busy: boolean
}>()

defineEmits<{
  analyze: []
  createFollowUp: []
}>()
</script>

<template>
  <div class="monitoring">
    <div>
      <b class="role-heading">Инженер поддержки</b>
      <small>
        Вставьте стек-трейс, логи браузера или отзыв пользователя. Инженер поддержки найдёт
        релевантные файлы в локальном индексе, определит причину и подготовит задачу для нового
        витка.
      </small>
    </div>

    <textarea
      v-model="monitoringInput"
      rows="4"
      class="logs-input"
      :disabled="busy"
      placeholder="Вставьте ошибку, логи консоли или описание проблемы после релиза…"
    />

    <div class="tools">
      <button
        type="button"
        class="primary"
        :disabled="busy || !monitoringInput.trim()"
        @click="$emit('analyze')"
      >
        <Search :size="16" />
        Проанализировать с ИИ (RAG)
      </button>
    </div>

    <div v-if="report" class="report-card">
      <div class="report-head">
        <span class="severity">{{ report.severity }}</span>
        <code v-if="report.files.length">{{ report.files.join(', ') }}</code>
      </div>

      <p><b>Причина (RCA):</b> {{ report.rootCause }}</p>
      <p><b>Обходное решение:</b> {{ report.workaround }}</p>
      <p><b>Предложенная задача:</b> {{ report.followUpTask }}</p>

      <div class="tools report-actions">
        <button type="button" class="primary" :disabled="busy" @click="$emit('createFollowUp')">
          <ArrowRightCircle :size="16" />
          Создать задачу на исправление (этап 01)
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.monitoring {
  display: grid;
  gap: 14px;
}

.role-heading {
  color: var(--accent);
  font-size: 16px;
}

.logs-input {
  width: 100%;
  padding: 12px;
  border-radius: 14px;
  border: var(--edge);
  background: #07132066;
  color: var(--ink);
  font: 14px / 1.45 var(--font-mono);
  resize: vertical;
}

.report-card {
  padding: 16px;
  border-radius: 16px;
  border: var(--edge);
  background: #06182799;
  display: grid;
  gap: 10px;
}

.report-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.severity {
  padding: 4px 10px;
  border-radius: 999px;
  background: #c6a4ff33;
  color: #e6d5ff;
  font-size: 12px;
  font-weight: 700;
}

.report-head code {
  color: var(--accent);
  font-size: 12px;
}

.report-card p {
  margin: 0;
  font-size: 14px;
}

.report-actions {
  justify-content: flex-end;
  margin-top: 6px;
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
