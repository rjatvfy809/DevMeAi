// Выдуманные данные для демо: ни сети, ни моделей, ни файлов пользователя.
import type {
  BridgeHealth,
  CommitResult,
  FileChange,
  MonitoringReport,
  PlannedTask,
  QaCheck,
  ReleasePlan,
  RequirementItem,
  ReviewVerdict,
} from '@/features/pipeline/types'
import type { Message } from '@/types'

export interface DemoStep {
  id:
    | 'team'
    | 'setup'
    | 'project'
    | 'task'
    | 'plan'
    | 'develop'
    | 'review'
    | 'rework'
    | 'check'
    | 'accept'
    | 'release'
    | 'monitor'
    | 'chat'
    | 'finish'
  title: string
  hint: string
  /** Роль, чью «работу» демо изображает перед показом результата. */
  worker?: string
}

export const DEMO_STEPS: DemoStep[] = [
  {
    id: 'team',
    title: 'Команда ИИ',
    hint: 'Задачу по очереди ведут роли. Вы ставите её, утверждаете план и принимаете результат.',
  },
  {
    id: 'setup',
    title: 'Настройка команды',
    hint: 'Так команду подстраивают под себя в разделе «Команда ИИ».',
  },
  {
    id: 'project',
    title: 'Проект и локальный индекс',
    hint: 'Нажмите «Подключить демо-папку». Ваши папки демо не открывает.',
  },
  {
    id: 'task',
    title: 'Постановка задачи',
    hint: 'Нажмите Enter или кнопку отправки. Shift + Enter переносит строку.',
  },
  {
    id: 'plan',
    title: 'План архитектора',
    hint: 'Отметьте, что делать и проверять, затем нажмите «Передать разработчику».',
    worker: 'Архитектор',
  },
  {
    id: 'develop',
    title: 'Изменения разработчика',
    hint: 'Каждое изменение видно построчно ещё до записи в файлы.',
    worker: 'Разработчик',
  },
  {
    id: 'review',
    title: 'Ревьюер находит ошибку',
    hint: 'С замечаниями работа возвращается разработчику сама.',
    worker: 'Ревьюер',
  },
  {
    id: 'rework',
    title: 'Доработка',
    hint: 'Число таких кругов ограничено настройкой «Цикл».',
    worker: 'Разработчик',
  },
  {
    id: 'check',
    title: 'Повторное ревью и тестирование',
    hint: 'ИИ-тестировщик проверяет по чек-листу, но тесты проекта не запускает.',
    worker: 'Тестировщик',
  },
  {
    id: 'accept',
    title: 'Приёмка',
    hint: 'Откройте diff задачи и нажмите «Принять и закоммитить».',
  },
  {
    id: 'release',
    title: 'Релиз',
    hint: 'Команды выполняются только по вашему нажатию через локальный bridge.',
    worker: 'DevOps-инженер',
  },
  {
    id: 'monitor',
    title: 'Наблюдение после релиза',
    hint: 'Нажмите «Проанализировать с ИИ», затем создайте задачу на исправление.',
  },
  {
    id: 'chat',
    title: 'Вопрос с вложением и голосом',
    hint: 'Сообщение с вложением идёт одной роли напрямую, без этапов.',
  },
  {
    id: 'finish',
    title: 'Теперь на своём проекте',
    hint: 'Это всё. Дальше то же самое, но с настоящими моделями.',
  },
]

export const DEMO_TASK = 'Добавь функцию суммы корзины в src/cart.js и покажи её в итоге заказа'

export const DEMO_QUESTION = 'Что в этих заметках относится к корзине?'

export const DEMO_FILES: { path: string; hidden?: boolean }[] = [
  { path: 'src/cart.js' },
  { path: 'src/checkout.js' },
  { path: 'README.md' },
  { path: 'package.json' },
  { path: '.env', hidden: true },
]

export const DEMO_BRIDGE: BridgeHealth = {
  online: true,
  authorized: true,
  cwd: '/demo/shop',
  branch: 'main',
}

const FIRST_DRAFT: FileChange[] = [
  {
    path: 'src/cart.js',
    taskId: 'T1',
    summary: 'Функция суммы корзины',
    diff: [
      '--- a/src/cart.js',
      '+++ b/src/cart.js',
      '@@ -1,3 +1,7 @@',
      ' export const cart = []',
      ' ',
      '+export function total(items) {',
      '+  return items.map((i) => i.price * i.qty).reduce((a, b) => a + b)',
      '+}',
      '+',
      ' export function add(item) {',
    ].join('\n'),
  },
]

const FINAL_DRAFT: FileChange[] = [
  {
    ...FIRST_DRAFT[0]!,
    summary: 'Функция суммы корзины, пустая корзина даёт 0',
    diff: FIRST_DRAFT[0]!.diff.replace('(a, b) => a + b)', '(a, b) => a + b, 0)'),
  },
  {
    path: 'src/checkout.js',
    taskId: 'T2',
    summary: 'Сумма в итоге заказа',
    diff: [
      '--- a/src/checkout.js',
      '+++ b/src/checkout.js',
      '@@ -1,4 +1,5 @@',
      "+import { total } from './cart.js'",
      ' export function summary(items) {',
      '-  return `Товаров: ${items.length}`',
      '+  return `Товаров: ${items.length} · Итого: ${total(items)} ₽`',
      ' }',
    ].join('\n'),
  },
]

export function createDemoData() {
  const requirements: RequirementItem[] = [
    { id: 'R1', text: 'Сумма учитывает цену и количество', met: true },
    { id: 'R2', text: 'Пустая корзина даёт 0', met: true },
  ]
  const tasks: PlannedTask[] = [
    {
      id: 'T1',
      title: 'Функция total',
      description: 'Посчитать сумму позиций корзины',
      files: ['src/cart.js'],
      selected: true,
    },
    {
      id: 'T2',
      title: 'Итог заказа',
      description: 'Вывести сумму на странице оформления',
      files: ['src/checkout.js'],
      selected: true,
    },
  ]
  const qaChecks: QaCheck[] = [
    { id: 'Q1', title: 'Пустая корзина', criteria: 'total([]) возвращает 0', selected: true },
    { id: 'Q2', title: 'Две позиции', criteria: 'Сумма равна цене × количеству', selected: true },
  ]
  const rejected: ReviewVerdict = {
    approved: false,
    summary: 'Функция падает на пустой корзине.',
    issues: ['reduce без начального значения бросает TypeError на пустом массиве'],
  }
  const review: ReviewVerdict = { approved: true, summary: 'Замечание исправлено.', issues: [] }
  const qa: ReviewVerdict = {
    approved: true,
    summary: 'Оба пункта чек-листа выполняются по коду.',
    issues: [],
  }
  const commit: CommitResult = {
    mode: 'bridge',
    summary: 'Демо: коммит a1b2c3d «Добавить сумму корзины» (ничего не записано)',
    hash: 'a1b2c3d',
  }
  const release: ReleasePlan = {
    summary: 'Проверить сборку и тесты перед выкладкой.',
    commands: ['npm test', 'npm run build'],
    rollback: 'git revert a1b2c3d',
  }
  const report: MonitoringReport = {
    severity: 'Высокая',
    rootCause: 'total вызывается до загрузки корзины и получает undefined.',
    files: ['src/checkout.js'],
    workaround: 'Показывать итог после загрузки корзины.',
    followUpTask: 'Считать сумму для незагруженной корзины равной 0',
  }
  const history: Message[] = []

  return {
    requirements,
    tasks,
    qaChecks,
    firstDraft: FIRST_DRAFT,
    finalDraft: FINAL_DRAFT,
    rejected,
    review,
    qa,
    commit,
    release,
    report,
    history,
  }
}
