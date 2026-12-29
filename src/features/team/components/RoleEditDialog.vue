<script setup lang="ts">
import { ref } from 'vue'
import { X } from '@lucide/vue'
import type { TeamRoleData } from '@/types'
import ModelPicker from '@/features/chat/components/ModelPicker.vue'
import { preferences } from '@/shared/composables/usePreferences'
import { ROLES } from '../data/roles'

const ASKED_STORAGE_KEY = 'devmeai-model-apply-all-asked-v1'

const emit = defineEmits<{
  applyModelAll: [model: string]
}>()

const dialog = ref<HTMLDialogElement>()
const applyAllDialog = ref<HTMLDialogElement>()
const current = ref<TeamRoleData>()
const pendingModel = ref('')

function hasAskedApplyAll(): boolean {
  try {
    return preferences.getItem(ASKED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function markAskedApplyAll(): void {
  try {
    preferences.setItem(ASKED_STORAGE_KEY, '1')
  } catch {
    // Ignore storage restrictions.
  }
}

function open(role: TeamRoleData) {
  current.value = role
  dialog.value?.showModal()
}

function close() {
  dialog.value?.close()
}

/** Без имени роль не узнать на схеме и в сообщениях. Сюда ведут и крестик, и Esc. */
function restoreName() {
  if (current.value && !current.value.name.trim()) current.value.name = current.value.kind
}

function handleModelChange(nextModel: string) {
  if (!current.value) return
  const previous = current.value.model
  current.value.model = nextModel

  if (nextModel !== previous && !hasAskedApplyAll()) {
    markAskedApplyAll()
    pendingModel.value = nextModel
    applyAllDialog.value?.showModal()
  }
}

function confirmApplyAll() {
  emit('applyModelAll', pendingModel.value)
  applyAllDialog.value?.close()
}

function declineApplyAll() {
  applyAllDialog.value?.close()
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialog" class="glass" aria-label="Настройки роли" @close="restoreName">
    <template v-if="current">
      <div class="tools">
        <b>Настройки · {{ current.kind }}</b>
        <button type="button" class="icon-btn" aria-label="Закрыть" @click="close">
          <X />
        </button>
      </div>

      <label>
        Название
        <input v-model="current.name" />
      </label>

      <label>
        Инструкции
        <textarea v-model="current.instructions" rows="6" />
      </label>

      <label v-if="current.kind !== 'Архитектор'">
        {{ ROLES[current.kind].parameterLabel }}
        <input v-model="current.parameter" />
      </label>

      <ModelPicker :model-value="current.model" @update:model-value="handleModelChange" />

      <button type="button" @click="close">Готово</button>
    </template>
  </dialog>

  <dialog ref="applyAllDialog" class="glass" aria-label="Применить модель для всех ролей">
    <b>Вы хотите переключить ИИ модель для всех ролей?</b>
    <p>
      Выбранная модель ({{ pendingModel || 'По умолчанию · Gemini' }}) будет назначена всем ИИ-ролям
      команды.
    </p>
    <div class="tools confirm-actions">
      <button type="button" @click="declineApplyAll">Только для этой роли</button>
      <button type="button" class="primary" @click="confirmApplyAll">Для всех ролей</button>
    </div>
  </dialog>
</template>

<style scoped>
.icon-btn {
  padding: 10px;
}

.icon-btn :deep(svg) {
  width: 18px;
  height: 18px;
}

.confirm-actions {
  margin-top: 20px;
  justify-content: flex-end;
}

.primary {
  background-color: var(--accent);
  color: #082635;
}
</style>
