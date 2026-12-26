<script setup lang="ts">
import { CheckCircle2, Play } from '@lucide/vue'
import type { PlannedTask, QaCheck, RequirementItem } from '../types'

defineProps<{
  requirements: RequirementItem[]
  tasks: PlannedTask[]
  qaChecks: QaCheck[]
  busy: boolean
  locked?: boolean
}>()

defineEmits<{
  approve: []
  cancel: []
}>()
</script>

<template>
  <div class="plan-review">
    <div class="plan-header">
      <b class="role-heading">Архитектор</b>
      <small>
        Подтвердите задачи и проверки QA — после этого выбранные пункты и файлы из векторного
        поиска отправятся в новый диалог с разработчиком.
      </small>
    </div>

    <div class="plan-grid">
      <div class="plan-block">
        <h3>Требования ({{ requirements.length }})</h3>
        <ul class="req-list">
          <li v-for="req in requirements" :key="req.id">
            <CheckCircle2 :size="15" aria-hidden="true" />
            <span>{{ req.text }}</span>
          </li>
        </ul>
      </div>

      <div class="plan-block">
        <h3>Задачи для разработчика</h3>
        <label v-for="task in tasks" :key="task.id" class="check-card">
          <input v-model="task.selected" type="checkbox" :disabled="busy || locked" />
          <div>
            <b>{{ task.id }} · {{ task.title }}</b>
            <small>{{ task.description }}</small>
            <code v-if="task.files.length" class="files-tag">{{ task.files.join(', ') }}</code>
          </div>
        </label>
      </div>

      <div class="plan-block">
        <h3>Проверки для QA</h3>
        <label v-for="check in qaChecks" :key="check.id" class="check-card">
          <input v-model="check.selected" type="checkbox" :disabled="busy || locked" />
          <div>
            <b>{{ check.id }} · {{ check.title }}</b>
            <small>{{ check.criteria }}</small>
          </div>
        </label>
      </div>
    </div>

    <div v-if="!locked" class="tools plan-actions">
      <button type="button" :disabled="busy" @click="$emit('cancel')">Отмена</button>
      <button
        type="button"
        class="primary"
        :disabled="busy || !tasks.some((t) => t.selected)"
        @click="$emit('approve')"
      >
        <Play :size="16" />
        Передать разработчику
      </button>
    </div>
  </div>
</template>

<style scoped>
.plan-review {
  display: grid;
  gap: 18px;
}

.role-heading {
  color: var(--accent);
  font-size: 16px;
}

.plan-grid {
  display: grid;
  gap: 16px;
}

.plan-block h3 {
  margin: 0 0 10px;
  font-size: 15px;
  color: var(--accent);
}

.req-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}

.req-list li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 14px;
  color: var(--muted);
}

.req-list :deep(svg) {
  color: #81dfff;
  margin-top: 3px;
  flex: none;
}

.check-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border-radius: 14px;
  background: #06182788;
  border: var(--edge);
  margin-bottom: 8px;
  cursor: pointer;
}

.check-card input {
  flex: none;
  margin-top: 4px;
  accent-color: var(--accent);
}

.check-card b {
  display: block;
  font-size: 14px;
  color: var(--ink);
}

.files-tag {
  display: inline-block;
  margin-top: 6px;
  font-size: 12px;
  color: #9ffaff;
}

.plan-actions {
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
