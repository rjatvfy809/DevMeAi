<script setup lang="ts">
import { ref, watch } from 'vue'
import { explainError } from '@/shared/lib/error'
import {
  accessChecking,
  accessPrompt,
  loadPuter,
  signInForAccess,
  type AccessProvider,
} from '@/shared/lib/gate'

const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const error = ref('')

watch(accessPrompt, (prompt) => {
  if (!prompt) {
    dialog.value?.close()
    return
  }
  error.value = ''
  busy.value = false
  // SDK загружается заранее, чтобы окно входа открылось сразу по щелчку.
  void loadPuter().catch(() => {})
  dialog.value?.showModal()
})

async function signIn(provider: AccessProvider) {
  const prompt = accessPrompt.value
  if (!prompt || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await signInForAccess(provider)
    // Пока шёл вход, окно могли закрыть.
    if (accessPrompt.value === prompt) prompt.done()
  } catch (err) {
    if (accessPrompt.value === prompt) error.value = explainError(err)
  } finally {
    if (accessPrompt.value === prompt) busy.value = false
  }
}
</script>

<template>
  <p v-if="accessChecking" class="access-check glass" role="status">
    Проверяем, что вы не робот…
  </p>
  <dialog
    ref="dialog"
    class="glass access"
    aria-labelledby="access-title"
    @cancel.prevent="accessPrompt?.cancel()"
    @close="!dialog?.open && accessPrompt?.cancel()"
  >
    <b id="access-title">Войдите, чтобы продолжить</b>
    <p>
      Модель поиска и модули команды загружаются после входа в один из сервисов. Вход проверяется
      коротким запросом к модели из вашего браузера; ключ входа на сервер DevMeAi не передаётся.
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">Завершите вход в открывшемся окне…</p>
    <div>
      <button type="button" :disabled="busy" @click="signIn('puter')">Войти в Puter</button>
      <button type="button" :disabled="busy" @click="signIn('polza')">Войти в Polza.ai</button>
      <button type="button" class="later" @click="accessPrompt?.cancel()">Отмена</button>
    </div>
  </dialog>
</template>

<style scoped>
dialog.access {
  margin: auto;
  width: min(440px, calc(100vw - 32px));
  padding: 24px;
}

dialog.access::backdrop {
  background: rgb(0 0 0 / 55%);
}

p {
  margin: 12px 0;
  line-height: 1.5;
}

.error {
  color: #ffb4a8;
}

div {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

button {
  min-height: 40px;
  padding: 0 16px;
  border: 1px solid rgb(255 255 255 / 24%);
  border-radius: 10px;
  color: inherit;
  background: rgb(255 255 255 / 10%);
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}

.later {
  margin-left: auto;
  background: none;
}

.access-check {
  position: fixed;
  z-index: 50;
  bottom: 16px;
  left: 50%;
  translate: -50% 0;
  margin: 0;
  padding: 10px 16px;
}
</style>
