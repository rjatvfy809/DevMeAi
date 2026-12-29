// Файлы, которые редактор, git, CI или пакетный менеджер выполняют сами, без команды человека.
// Модель не получает их содержимое и не пишет в них. Список общий для браузера и bridge.
const DIRECTORIES = new Set([
  '.github',
  '.husky',
  '.githooks',
  '.vscode',
  '.idea',
  '.circleci',
  '.devcontainer',
  '.claude',
  '.cursor',
  'node_modules',
])

const FILES = new Set([
  '.gitlab-ci.yml',
  '.npmrc',
  '.yarnrc.yml',
  '.pnpmfile.cjs',
  '.envrc',
  '.pre-commit-config.yaml',
  'lefthook.yml',
])

export const AUTORUN_REASON =
  'файл из списка автозапуска (CI, хуки, настройки редактора): DevMeAi его не записывает. Проверьте diff и внесите вручную.'

export function isAutorunPath(path) {
  const segments = path
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment && segment !== '.')
    // Windows отбрасывает точки и пробелы в конце имени.
    .map((segment) => segment.replace(/[. ]+$/, '').toLowerCase())
  return segments.some((segment) => DIRECTORIES.has(segment)) || FILES.has(segments.at(-1))
}
