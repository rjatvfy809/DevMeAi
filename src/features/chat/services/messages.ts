import type { Message } from '../../../types/index.ts'
import { withDatabase } from '../../../shared/lib/idb.ts'

export type { Message }

const CHAT_DB_NAME = 'devmeai-chat'
const CHAT_DB_VERSION = 1
const MESSAGES_STORE = { name: 'messages', keyPath: 'id', autoIncrement: true } as const

export function readMessages(): Promise<Message[]> {
  return withDatabase(CHAT_DB_NAME, CHAT_DB_VERSION, MESSAGES_STORE, 'readonly', (store) => {
    const request = store.getAll()
    return () => request.result as Message[]
  })
}

export function saveMessages(items: Omit<Message, 'id'>[]): Promise<Message[]> {
  return withDatabase(CHAT_DB_NAME, CHAT_DB_VERSION, MESSAGES_STORE, 'readwrite', (store) => {
    const requests = items.map((item) => store.add(item))
    return () => items.map((item, idx) => ({ ...item, id: Number(requests[idx]!.result) }))
  })
}

export function deleteMessages(id: number | null): Promise<void> {
  return withDatabase(CHAT_DB_NAME, CHAT_DB_VERSION, MESSAGES_STORE, 'readwrite', (store) => {
    if (id === null) {
      store.clear()
    } else {
      store.delete(id)
    }
    return () => undefined
  })
}
