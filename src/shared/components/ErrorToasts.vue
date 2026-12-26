<script setup lang="ts">
import { AlertCircle, X } from '@lucide/vue'
import { useToast } from '../composables/useToast'

const { toasts, dismissToast } = useToast()
</script>

<template>
  <Teleport to="body">
    <TransitionGroup name="toast" tag="div" class="toast-stack" aria-live="assertive">
      <div v-for="item in toasts" :key="item.id" class="error-toast" role="alert">
        <AlertCircle class="toast-icon" :size="18" aria-hidden="true" />
        <span class="toast-text">{{ item.message }}</span>
        <button
          type="button"
          class="toast-close"
          aria-label="Закрыть уведомление об ошибке"
          @click="dismissToast(item.id)"
        >
          <X :size="15" />
        </button>
      </div>
    </TransitionGroup>
  </Teleport>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 120;
  display: grid;
  gap: 10px;
  width: min(390px, calc(100vw - 32px));
  pointer-events: none;
}

.error-toast {
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 13px 14px;
  border-radius: 18px;
  border: 1px solid rgb(255 154 168 / 42%);
  background:
    linear-gradient(125deg, #ff788e2e, transparent 45%, #ff2e4c18),
    #3d111bd9;
  backdrop-filter: blur(18px) saturate(140%);
  box-shadow: var(--shine);
  color: #ffe3e7;
  font: 14px / 1.45 var(--font-sans);
}

.toast-icon {
  color: #ff94a4;
  flex: none;
  margin-top: 2px;
}

.toast-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.toast-close {
  flex: none;
  padding: 5px;
  border: none;
  background: #ffffff14;
  box-shadow: none;
  backdrop-filter: none;
  color: #ffd0d7;
}

.toast-close:hover:enabled {
  background: #ffffff29;
  transform: none;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(14px) scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .toast-enter-active,
  .toast-leave-active {
    transition: none;
  }
}
</style>
