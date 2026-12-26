interface ErrorLike {
  message?: string
  error?: { message?: string }
}

export function explainError(
  error: unknown,
  fallback = 'Проверьте доступ к провайдеру и оставшуюся квоту.',
): string {
  if (error instanceof Error && error.message) {
    return error.message
  }
  const detail = error as ErrorLike | null | undefined
  return detail?.error?.message || detail?.message || fallback
}
