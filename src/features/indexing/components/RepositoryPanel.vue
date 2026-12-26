<script setup lang="ts">
import { FolderOpen, Play, RefreshCw } from '@lucide/vue'

defineProps<{
  folderName: string
  statusText: string
  hasDirectory: boolean
  busy: boolean
  pending: boolean
  error: string
  failedFiles: string[]
}>()

defineEmits<{
  select: []
  startIndex: []
}>()
</script>

<template>
  <section class="panel" aria-label="Подключение репозитория">
    <div class="row repo-row">
      <div class="icon" aria-hidden="true"><FolderOpen /></div>
      <div class="meta">
        <b>{{ folderName || 'Подключите репозиторий' }}</b>
        <small role="status">{{ statusText || 'Код проекта, конфиги, TXT, MD и PDF' }}</small>
      </div>

      <div class="repo-actions">
        <button
          v-if="hasDirectory && !busy"
          type="button"
          class="action-btn"
          :class="{ primary: pending }"
          @click="$emit('startIndex')"
        >
          <Play v-if="pending" :size="15" />
          <RefreshCw v-else :size="15" />
          {{ pending ? 'Запустить индексацию' : 'Обновить индекс' }}
        </button>

        <button type="button" class="action-btn" :disabled="busy" @click="$emit('select')">
          {{ hasDirectory ? 'Сменить папку' : 'Подключить папку' }}
        </button>
      </div>
    </div>

    <small v-if="hasDirectory && !busy && pending" class="pending-hint">
      {{ error ? 'Повторите попытку' : 'Или прокрутите ниже для автоматического запуска' }}
    </small>

    <div v-if="error" role="alert">{{ error }}</div>

    <details v-if="failedFiles.length">
      <summary>Не удалось прочитать: {{ failedFiles.length }}</summary>
      <p v-for="path in failedFiles" :key="path">{{ path }}</p>
    </details>
  </section>
</template>

<style scoped>
.panel {
  margin-top: 24px;
  padding: 20px 24px;
}

.repo-row {
  align-items: center;
}

.repo-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-left: auto;
}

.action-btn {
  padding: 10px 16px;
  font-size: 14px;
  white-space: nowrap;
}

.action-btn.primary {
  background-color: var(--accent);
  color: #082635;
}

.pending-hint {
  margin-top: 10px;
}

@media (max-width: 760px) {
  .repo-actions {
    width: 100%;
    margin-left: 0;
  }

  .repo-actions button {
    flex: 1;
  }
}
</style>
