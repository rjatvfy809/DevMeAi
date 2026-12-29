import { computed, ref, watch, type Ref } from 'vue'
import type { AttachmentItem, ChatRole, ContextMatch, Entry, Message } from '@/types'
import { persistent } from '@/shared/composables/usePreferences'
import { pushErrorToast } from '@/shared/composables/useToast'
import { explainError } from '@/shared/lib/error'
import { reportError } from '@/shared/lib/errorReport'
import { embed } from '@/features/indexing/services/engine'
import { rank } from '@/features/indexing/services/indexer'
import { deleteMessages, readMessages, saveMessages } from '../services/messages'
import { authorize, connected, sendPolza } from '../services/polza'
import { channelFor, modelFor, sendChat } from '../services/puter'
import { MAX_MESSAGE_CHARS, TOO_LONG, isBlank } from '../data/limits'

const MIN_SIMILARITY_SCORE = 0.75
const MAX_CONTEXT_MATCHES = 3

export interface UseChatOptions {
  roles: () => ChatRole[]
  entries: () => Entry[]
  indexing: () => boolean
  attachments: Ref<AttachmentItem[]>
  clearAttachments: () => void
  onConfigureRole: (id: string) => void
  onOpenReview: () => void
  onCloseReview: () => void
  isReviewOpen: () => boolean
}

export function useChat(options: UseChatOptions) {
  const message = ref('')
  const chosenRoleId = ref('')
  const useIndex = ref(true)
  const history = ref<Message[]>([])
  const saving = ref(true)
  const error = ref('')
  const progress = ref('')
  const pendingAuthor = ref('')
  const reviewError = ref('')

  watch(error, (msg) => {
    if (msg) pushErrorToast(msg)
  })
  watch(reviewError, (msg) => {
    if (msg) pushErrorToast(msg)
  })
  const matches = ref<ContextMatch[]>([])
  const recipient = ref<ChatRole>()
  const signedIn = ref(false)
  const rememberedProvider = ref('')

  let puterClient: typeof import('@heyputer/puter.js').puter | undefined

  const activeRole = computed(() => {
    const roles = options.roles()
    return (
      roles.find((role) => role.id === chosenRoleId.value) ??
      roles.find((role) => role.kind === 'Архитектор') ??
      roles[0]
    )
  })

  const provider = computed(() =>
    recipient.value?.model.startsWith('polza:') ? 'Polza.ai' : 'Puter',
  )

  const rememberConfirmation = computed({
    get: () => rememberedProvider.value === provider.value,
    set: (enabled: boolean) => {
      rememberedProvider.value = enabled ? provider.value : ''
    },
  })

  ;(persistent() ? readMessages() : Promise.resolve([]))
    .then((items) => {
      history.value = items
    })
    .catch(() => {
      error.value = 'Не удалось открыть историю сообщений.'
    })
    .finally(() => {
      saving.value = false
    })

  async function eraseMessage(targetId: number | null): Promise<void> {
    if (saving.value) return
    saving.value = true
    try {
      if (targetId === null || targetId > 0) {
        await deleteMessages(targetId)
      }
      history.value =
        targetId === null ? [] : history.value.filter((item) => item.id !== targetId)
      error.value = ''
    } catch {
      error.value = 'Не удалось удалить сообщения из браузера.'
    } finally {
      saving.value = false
    }
  }

  async function prepareSubmit(busyGuards: { recording: boolean; waiting: boolean }) {
    const question = message.value.trim()
    if (
      saving.value ||
      busyGuards.recording ||
      busyGuards.waiting ||
      (isBlank(question) && options.attachments.value.length === 0)
    ) {
      return
    }

    const selected = activeRole.value
    error.value = ''

    // Надиктованный текст обходит ограничение поля ввода.
    if (question.length > MAX_MESSAGE_CHARS) {
      error.value = TOO_LONG
      return
    }
    if (!selected) {
      error.value = 'Добавьте роль в редакторе.'
      return
    }
    if (!modelFor(selected)) {
      error.value = 'Этой модели нет в Puter. Выберите другую модель в настройках роли.'
      options.onConfigureRole(selected.id)
      return
    }
    if (options.indexing() && useIndex.value) {
      error.value = 'Завершите индексацию или отключите контекст репозитория в настройках чата.'
      return
    }

    recipient.value = { ...selected }
    matches.value = []
    reviewError.value = ''
    saving.value = true

    try {
      progress.value = 'Подготовка сообщения…'
      const indexedEntries = options.entries()
      if (useIndex.value && indexedEntries.length > 0 && question) {
        progress.value = 'Локальный поиск…'
        const vector = await embed(`query: ${question}`, (text) => {
          progress.value = text
        })
        matches.value = rank(indexedEntries, vector)
          .filter((match) => match.score >= MIN_SIMILARITY_SCORE)
          .slice(0, MAX_CONTEXT_MATCHES)
          .map((match) => ({ path: match.path, text: match.text, include: true }))
      }

      // После поиска: вход мог произойти в окне доступа перед загрузкой модели.
      if (provider.value === 'Polza.ai') {
        signedIn.value = connected()
      } else {
        puterClient ??= (await import('@heyputer/puter.js')).puter
        signedIn.value = puterClient.auth.isSignedIn()
      }

      const needsConfirmation =
        !signedIn.value ||
        matches.value.length > 0 ||
        options.attachments.value.length > 0 ||
        !rememberConfirmation.value

      if (needsConfirmation) {
        options.onOpenReview()
      } else {
        await deliver()
      }
    } catch (err) {
      reportError('chat', err)
      error.value = explainError(err)
    } finally {
      progress.value = ''
      saving.value = false
    }
  }

  async function deliver(): Promise<boolean> {
    if (!recipient.value) return false
    const selected = recipient.value
    const question = message.value.trim()
    const files = options.attachments.value.map((item) => item.file)
    const selectedSources = matches.value.filter((match) => match.include)

    saving.value = true
    reviewError.value = ''

    try {
      if (provider.value === 'Polza.ai') {
        if (!connected()) await authorize()
        signedIn.value = connected()
      } else if (puterClient && !puterClient.auth.isSignedIn()) {
        progress.value = 'Вход в Puter…'
        await puterClient.auth.signIn()
        signedIn.value = puterClient.auth.isSignedIn()
        if (!signedIn.value) {
          throw new Error('Вход в Puter не завершён.')
        }
      }

      progress.value = ''
      pendingAuthor.value = selected.name
      options.onCloseReview()
      const context = selectedSources.map((match) => `${match.path}\n${match.text}`)
      const answer =
        provider.value === 'Polza.ai'
          ? await sendPolza(selected, history.value, question, files, context)
          : await sendChat(puterClient!, selected, history.value, question, files, context)

      const channel = channelFor(selected)
      const newMessages: Omit<Message, 'id'>[] = [
        {
          reply: false,
          author: 'Вы',
          text: question,
          files,
          channel,
          sources: selectedSources.map((match) => match.path),
        },
        {
          reply: true,
          author: `${selected.name} · ${selected.model || 'Gemini'}`,
          text: answer,
          files: [],
          channel,
        },
      ]

      try {
        if (persistent()) {
          history.value.push(...(await saveMessages(newMessages)))
        } else {
          const tempId = -Date.now()
          history.value.push(...newMessages.map((item, idx) => ({ ...item, id: tempId - idx })))
        }
      } catch {
        const tempId = -Date.now()
        history.value.push(...newMessages.map((item, idx) => ({ ...item, id: tempId - idx })))
        error.value = 'Ответ получен, но история не сохранена в браузере.'
      }

      options.onCloseReview()
      options.clearAttachments()
      message.value = ''
      return true
    } catch (err) {
      reportError('chat', err)
      const formatted = explainError(err)
      if (options.isReviewOpen()) {
        reviewError.value = formatted
      } else {
        error.value = formatted
      }
      return false
    } finally {
      saving.value = false
      progress.value = ''
      pendingAuthor.value = ''
    }
  }

  return {
    message,
    chosenRoleId,
    useIndex,
    activeRole,
    history,
    saving,
    error,
    progress,
    pendingAuthor,
    reviewError,
    matches,
    recipient,
    signedIn,
    provider,
    rememberConfirmation,
    eraseMessage,
    prepareSubmit,
    deliver,
  }
}
