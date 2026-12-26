<script setup lang="ts">
import { ref } from 'vue'
import type { AttachmentItem, ChatRole, ContextMatch } from '@/types'
import { modelFor } from '../services/puter'

const remember = defineModel<boolean>('remember', { required: true })

defineProps<{
  recipient?: ChatRole
  provider: string
  signedIn: boolean
  saving: boolean
  progress: string
  reviewError: string
  attachments: AttachmentItem[]
  matches: ContextMatch[]
}>()

defineEmits<{
  confirm: []
}>()

const dialog = ref<HTMLDialogElement>()

function open() {
  dialog.value?.showModal()
}

function close() {
  dialog.value?.close()
}

function isOpen(): boolean {
  return Boolean(dialog.value?.open)
}

defineExpose({ open, close, isOpen })
</script>

<template>
  <dialog
    ref="dialog"
    class="glass"
    :aria-label="`Отправка через ${provider}`"
    @cancel="saving && $event.preventDefault()"
  >
    <template v-if="recipient">
      <b>{{ recipient.name }} · {{ modelFor(recipient) }}</b>
      <p>
        {{ provider }} получит запрос, инструкции роли и до 12 последних сообщений этой роли и
        модели.
        {{
          provider === 'Polza.ai'
            ? 'Запрос может списать средства с баланса Polza.ai.'
            : 'Используется квота аккаунта Puter.'
        }}
      </p>

      <small v-for="item in attachments" :key="item.url">{{ item.file.name }}</small>
      <small v-if="provider === 'Puter' && attachments.some((item) => item.file.type.startsWith('audio/'))">
        Puter расшифрует аудио перед отправкой модели.
      </small>

      <div v-for="match in matches" :key="match.path">
        <label>
          <input v-model="match.include" type="checkbox" :disabled="saving" />
          {{ match.path }}
        </label>
        <small>{{ match.text }}</small>
      </div>

      <label>
        <input v-model="remember" type="checkbox" />
        Отправлять без подтверждения до перезагрузки, если нет вложений и фрагментов
      </label>

      <div v-if="reviewError" role="alert">{{ reviewError }}</div>
      <small role="status">{{ progress }}</small>

      <div class="tools review-actions">
        <button type="button" :disabled="saving" @click="close">Отмена</button>
        <button type="button" :disabled="saving" @click="$emit('confirm')">
          {{ signedIn ? 'Отправить' : 'Войти и отправить' }}
        </button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.review-actions {
  margin-top: 20px;
}
</style>
