import { onUnmounted, ref } from 'vue'
import type { AttachmentItem } from '@/types'

export function useAttachments() {
  const attachments = ref<AttachmentItem[]>([])

  function attach(file: File) {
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
