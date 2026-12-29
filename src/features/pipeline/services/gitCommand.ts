// Текст и пути приходят от модели: в подсказке для терминала они не должны стать командой.
const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

/** Команда для bash/zsh, которая коммитит только файлы задачи, включая новые. */
export function commitCommand(message: string, paths: string[]): string {
  const files = paths.map(quote).join(' ')
  return `git add -- ${files} && git commit -m ${quote(message)} -- ${files}`
}
