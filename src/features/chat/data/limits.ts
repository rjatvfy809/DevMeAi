/** Длиннее вкладка подвисает, а модели такую задачу всё равно не переварят. */
export const MAX_MESSAGE_CHARS = 50_000
export const TOO_LONG = `Сообщение длиннее ${MAX_MESSAGE_CHARS} символов. Сократите его.`
export const MAX_ATTACHMENTS = 5
export const MAX_ATTACHMENT_MB = 10
export const MAX_ATTACHMENTS_MB = 20

/** Невидимые символы не в счёт: сообщение из них одних выглядит пустым. */
export const isBlank = (text: string) => !text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim()
