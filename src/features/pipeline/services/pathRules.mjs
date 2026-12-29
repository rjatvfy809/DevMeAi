// Правила для путей из ответа модели. Общие для браузера и bridge.

// Управляющие, невидимые и меняющие направление текста символы: имя на экране не совпадает с настоящим.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g

export const UNSAFE_PATH_REASON = 'в имени файла есть управляющие или невидимые символы.'
export const PATH_CONFLICT_REASON = 'путь одновременно используется как файл и как папка.'

export const hasUnsafeChars = (path) => path.search(UNSAFE) >= 0

/** Делает невидимые символы видимыми, чтобы их можно было показать человеку. */
export const printablePath = (path) =>
  path.replace(UNSAFE, (char) => `⟨U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`)

/** Пути, которые нужны и как файл, и как папка для другого файла из того же набора. */
export function fileFolderConflicts(paths) {
  // Без учёта регистра: в Windows и macOS `A` и `a` — одно имя.
  const keys = paths.map((path) => path.toLowerCase())
  return new Set(
    paths.filter((_, index) =>
      keys.some((other, at) =>
        at !== index && (other.startsWith(`${keys[index]}/`) || keys[index].startsWith(`${other}/`)),
      ),
    ),
  )
}
