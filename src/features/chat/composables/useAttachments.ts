import { onUnmounted, ref } from 'vue'
import type { AttachmentItem } from '@/types'
import { pushErrorToast } from '@/shared/composables/useToast'
import { MAX_ATTACHMENT_MB, MAX_ATTACHMENTS, MAX_ATTACHMENTS_MB } from '../data/limits'

const MB = 1024 * 1024

export function useAttachments() {
  const attachments = ref<AttachmentItem[]>([])

  function attach(file: File) {
    const total = attachments.value.reduce((sum, item) => sum + item.file.size, file.size)
    const refusal =
      attachments.value.length >= MAX_ATTACHMENTS
        ? `не больше ${MAX_ATTACHMENTS} вложений`
        : file.size > MAX_ATTACHMENT_MB * MB
          ? `файл больше ${MAX_ATTACHMENT_MB} МБ`
          : total > MAX_ATTACHMENTS_MB * MB
            ? `вместе вложения больше ${MAX_ATTACHMENTS_MB} МБ`
            : ''
    if (refusal) {
      pushErrorToast(`Не приложен «${file.name}»: ${refusal}.`)
      return
    }
    attachments.value.push({ file, url: URL.createObjectURL(file) })
  }

  function attachMany(files: FileList | File[]) {
    Array.from(files).forEach(attach)
  }

  function remove(index: number) {
    const [removed] = attachments.value.splice(index, 1)
    if (removed) {
      URL.revokeObjectURL(removed.url)
    }
  }

  function clear() {
    attachments.value.forEach((item) => URL.revokeObjectURL(item.url))
    attachments.value = []
  }

  onUnmounted(clear)

  return {
    attachments,
    attach,
    attachMany,
    remove,
    clear,
  }
}
