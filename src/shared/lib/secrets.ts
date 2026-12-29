/** Явные секреты в тексте сообщения: модели их отдавать не стоит без подтверждения. */
const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'закрытый ключ'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'ключ AWS'],
  [/\b(?:gh[oprsu]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/, 'токен GitHub'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'ключ API'],
  [/\bAIza[0-9A-Za-z_-]{30,}/, 'ключ Google'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'токен Slack'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'токен доступа (JWT)'],
  [
    // Значение из букв и цифр; `token = readTokenFromStorage()` секретом не считается.
    /(?:api[_-]?key|secret|token|password|passwd|пароль)["']?\s*[:=]\s*["']?(?=[\w+/=-]*\d)(?=[\w+/=-]*[A-Za-z])[\w+/=-]{16,}(?![\w+/=.(-])/i,
    'пароль или ключ',
  ],
]

export function findSecret(text: string): string | undefined {
  return PATTERNS.find(([pattern]) => pattern.test(text))?.[1]
}
