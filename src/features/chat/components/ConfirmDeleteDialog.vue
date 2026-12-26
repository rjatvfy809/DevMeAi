<script setup lang="ts">
import { ref } from 'vue'

defineProps<{
  saving: boolean
}>()

const emit = defineEmits<{
  confirm: [targetId: number | null]
}>()

const dialog = ref<HTMLDialogElement>()
const targetId = ref<number | null>(null)

function open(id: number | null) {
  targetId.value = id
  dialog.value?.showModal()
}

function close() {
  dialog.value?.close()
}

function handleConfirm() {
  emit('confirm', targetId.value)
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialog" class="glass" aria-label="Подтверждение удаления">
    <b>{{ targetId === null ? 'Удалить всю переписку?' : 'Удалить сообщение?' }}</b>
    <p>Сообщения и их вложения будут удалены из этого браузера без возможности восстановления.</p>
    <div class="tools confirm-actions">
      <button type="button" autofocus :disabled="saving" @click="close">Отмена</button>
      <button type="button" :disabled="saving" @click="handleConfirm">Удалить</button>
    </div>
  </dialog>
</template>

<style scoped>
.confirm-actions {
  margin-top: 20px;
}
</style>
