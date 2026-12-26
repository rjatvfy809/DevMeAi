import { ref } from 'vue'
import type { ConsentChoice } from '../../types/index.ts'

const CONSENT_STORAGE_KEY = 'devmeai-choice-v1'
const CONSENT_TTL_MS = 180 * 86_400_000

function readSavedConsent(): ConsentChoice | null {
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY)
    const saved = JSON.parse(raw || 'null') as { choice?: string; expires?: number } | null
    if (
      saved &&
      typeof saved.expires === 'number' &&
      saved.expires > Date.now() &&
      (saved.choice === 'essential' || saved.choice === 'persistent')
    ) {
      return saved.choice
    }
  } catch {
    // Restricted browsers can still run in session-only mode.
  }
  return null
}

export const choice = ref<ConsentChoice | null>(readSavedConsent())

export const persistent = (): boolean => choice.value === 'persistent'

const sessionMemory = new Map<string, string>()

export function decide(value: ConsentChoice): void {
  const date = Date.now()
  try {
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ choice: value, date, expires: date + CONSENT_TTL_MS }),
    )
    if (value === 'persistent') {
      for (const [k, v] of sessionMemory.entries()) {
        localStorage.setItem(k, v)
      }
    }
  } catch {
    // Session only.
  }
  choice.value = value
}

export const preferences = {
  getItem(name: string): string | null | undefined {
    try {
      if (persistent()) return localStorage.getItem(name) ?? sessionStorage.getItem(name)
      return sessionMemory.get(name) ?? sessionStorage.getItem(name)
    } catch {
      return sessionMemory.get(name)
    }
  },
  setItem(name: string, value: string): void {
    sessionMemory.set(name, value)
    try {
      sessionStorage.setItem(name, value)
      if (persistent()) {
        localStorage.setItem(name, value)
      }
    } catch {
      // Session memory fallback remains active.
    }
  },
}

export function usePreferences() {
  return {
    choice,
    persistent,
    decide,
    preferences,
  }
}
