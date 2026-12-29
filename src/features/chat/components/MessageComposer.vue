<script setup lang="ts">
import { ref } from 'vue'
import { ArrowUp, Mic, Paperclip, Square, X } from '@lucide/vue'
import type { AttachmentItem } from '@/types'

const message = defineModel<string>({ required: true })

import { MAX_MESSAGE_CHARS, isBlank } from '../data/limits'

const props = defineProps<{
  attachments: AttachmentItem[]
  saving: boolean
  recording: boolean
  waiting: boolean
  progress: string
  error: string
  /** Демо: кнопка вложения не открывает выбор файла на компьютере. */
  simulated?: boolean
}>()

const emit = defineEmits<{
  attachFiles: [files: FileList]
  removeAttachment: [index: number]
  toggleRecording: []
  submit: [event?: KeyboardEvent]
  pickSimulatedFile: []
}>()

const fileInput = ref<HTMLInputElement>()
const textarea = ref<HTMLTextAreaElement>()

function pickFile() {
  if (props.simulated) emit('pickSimulatedFile')
  else fileInput.value?.click()
}

function handleFileSelect() {
  const picker = fileInput.value
  if (!picker?.files) return
  emit('attachFiles', picker.files)
  picker.value = ''
}

function focusField() {
  textarea.value?.focus({ preventScroll: true })
  textarea.value?.closest('.composer')?.scrollIntoView({ block: 'nearest' })
}

defineExpose({ focusField })
</script>

<template>
  <div class="glass composer">
    <small v-if="progress" role="status">{{ progress }}</small>

    <textarea
      ref="textarea"
      v-model="message"
      :readonly="saving"
      rows="3"
      :maxlength="MAX_MESSAGE_CHARS"
      aria-label="Сообщение"
      placeholder="Опишите задачу…"
      @keydown.enter="$emit('submit', $event)"
    />
    <small v-if="message.length >= MAX_MESSAGE_CHARS" role="status">
      Предел — {{ MAX_MESSAGE_CHARS.toLocaleString('ru') }} символов: всё, что не поместилось, отрезано.
    </small>

    <div
      v-for="({ file, url }, index) in attachments"
      :key="url"
      class="attachment glass"
      :inert="saving"
    >
      <img v-if="file.type.startsWith('image/')" :src="url" alt="" />
      <video v-else-if="file.type.startsWith('video/')" :src="url" controls preload="metadata" />
      <audio v-else-if="file.type.startsWith('audio/')" :src="url" controls />
      <span>{{ file.name }}</span>
      <button
        type="button"
        :aria-label="`Убрать ${file.name}`"
        @click="$emit('removeAttachment', index)"
      >
        <X :size="16" />
      </button>
    </div>

    <div class="tools composer-tools" :inert="saving">
      <input
        v-if="!simulated"
        ref="fileInput"
        hidden
        multiple
        type="file"
        accept="image/*,video/*,audio/*,text/*,.txt,.md"
        @change="handleFileSelect"
      />
      <button
        type="button"
        aria-label="Прикрепить изображение, видео или текстовый файл"
        @click="pickFile"
      >
        <Paperclip />
      </button>
      <button
        type="button"
        :disabled="waiting"
        :class="{ recording }"
        :aria-label="recording ? 'Остановить запись' : 'Записать аудио'"
        @click="$emit('toggleRecording')"
      >
        <Square v-if="recording" />
        <Mic v-else />
      </button>
      <small aria-live="polite">
        {{
          recording
            ? 'Идёт запись…'
            : waiting
              ? 'Ожидание микрофона…'
              : 'Shift + Enter — новая строка'
        }}
      </small>
      <button
        type="button"
        class="send"
        aria-label="Отправить сообщение"
        :disabled="saving || waiting || recording || (isBlank(message) && !attachments.length)"
        @click="$emit('submit')"
      >
        <ArrowUp />
      </button>
    </div>

    <div v-if="error" role="alert">{{ error }}</div>
  </div>
</template>

<style scoped>
.composer {
  margin-top: 32px;
  padding: 20px;
}

.composer:focus-within {
  border-color: var(--accent);
}

.composer textarea {
  display: block;
  width: 100%;
  min-height: 4.5em;
  font: 17px / 1.5 var(--font-sans);
  resize: vertical;
  color: white;
  border: 0;
  background: none;
  outline: none;
  padding: 0;
  margin-bottom: 16px;
}

.composer textarea::placeholder {
  color: var(--muted);
}

.composer-tools {
  justify-content: flex-start;
}

.composer button {
  padding: 12px;
}

.composer small {
  flex: 1;
  font-size: 12px;
}

.send {
  margin-left: auto;
  background-color: var(--accent);
  color: #082635;
}

.recording {
  background-color: #b32d46;
}

.attachment {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 10px;
  margin-bottom: 10px;
}

.attachment span {
  flex: 1;
  overflow-wrap: anywhere;
}

.attachment :is(img, video, audio) {
  max-width: 100%;
  max-height: 140px;
}
</style>
