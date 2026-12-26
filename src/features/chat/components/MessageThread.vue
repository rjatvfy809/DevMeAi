<script setup lang="ts">
import { Paperclip, Trash2 } from '@lucide/vue'
import type { Message } from '@/types'
import { downloadFile } from '@/shared/lib/file'

defineProps<{
  history: Message[]
  disabled: boolean
  pendingAuthor?: string
}>()

defineEmits<{
  requestDelete: [id: number | null]
}>()
</script>

<template>
  <div v-if="history.length || pendingAuthor" class="thread" aria-live="polite">
    <button
      v-if="history.length"
      type="button"
      class="clear-chat"
      :disabled="disabled"
      @click="$emit('requestDelete', null)"
    >
      <Trash2 :size="16" />
      Очистить чат
    </button>

    <article v-for="item in history" :key="item.id" class="snap-item" :class="{ reply: item.reply }">
      <div class="tools">
        <b>{{ item.author }}</b>
        <button
          type="button"
          class="delete-message"
          :disabled="disabled"
          :aria-label="`Удалить сообщение · ${item.author}`"
          @click="$emit('requestDelete', item.id)"
        >
          <Trash2 :size="16" />
        </button>
      </div>

      <p v-if="item.text">{{ item.text }}</p>
      <small v-if="item.sources?.length">Контекст · {{ item.sources.join(', ') }}</small>

      <button
        v-for="(file, index) in item.files"
        :key="index"
        type="button"
        class="saved-file"
        @click="downloadFile(file)"
      >
        <Paperclip :size="16" />
        {{ file.name }}
      </button>
    </article>

    <article v-if="pendingAuthor" class="reply pending-reply snap-item" role="status">
      <b>
        {{ pendingAuthor }}<span class="animated-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
      </b>
    </article>
  </div>
</template>

<style scoped>
.thread {
  display: grid;
  gap: 14px;
  min-width: 0;
  overflow-wrap: anywhere;
  margin-top: 32px;
}

.thread article {
  min-width: 0;
}

.thread p {
  white-space: pre-wrap;
}

.clear-chat {
  justify-self: end;
  padding: 8px 14px;
}

.delete-message {
  padding: 8px;
}

.saved-file {
  margin-top: 10px;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.reply b {
  color: var(--accent);
}

.pending-reply b {
  gap: 0;
}

.animated-dots {
  display: inline-flex;
  margin-left: 1px;
}

.animated-dots span {
  animation: dot-pulse 1.2s infinite;
  opacity: 0.2;
}

.animated-dots span:nth-child(2) {
  animation-delay: 0.2s;
}

.animated-dots span:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes dot-pulse {
  0%,
  80%,
  100% {
    opacity: 0.2;
  }
  40% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .animated-dots span {
    animation: none;
    opacity: 1;
  }
}
</style>
