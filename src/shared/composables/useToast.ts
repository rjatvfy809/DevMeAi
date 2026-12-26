import { ref } from 'vue'
import { logUiError } from '../lib/aiLogger'

export interface ToastItem {
  id: number
  message: string
}

const DEFAULT_DURATION_MS = 20 * 60 * 1_000
const toasts = ref<ToastItem[]>([])
let nextId = 1

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter((item) => item.id !== id)
}

export function pushErrorToast(message: string, durationMs = DEFAULT_DURATION_MS): void {
  const text = message.trim()
  if (!text) return
  if (toasts.value.some((item) => item.message === text)) return

  const id = nextId++
  toasts.value.push({ id, message: text })
  logUiError(text)

  if (durationMs > 0) {
    setTimeout(() => dismissToast(id), durationMs)
  }
}

export function useToast() {
  return {
    toasts,
    pushErrorToast,
    dismissToast,
  }
}
