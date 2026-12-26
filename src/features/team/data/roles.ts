import type { Component } from 'vue'
import { MarkerType, Position } from '@vue-flow/core'
import {
  Activity,
  ClipboardCheck,
  CodeXml,
  FlaskConical,
  PencilRuler,
  Rocket,
  ScanEye,
  UserRound,
} from '@lucide/vue'
import type { RoleKind, TeamEdge, TeamRoleData } from '../../../types/index.ts'
import { instructionsFor } from './rolePrompts.ts'

export interface RoleDefinition {
  shortPrompt: string
  output: string
  parameterLabel: string
  defaultParameter: string
}

export const ROLES: Record<RoleKind, RoleDefinition> = {
  'Аналитик': {
    shortPrompt: 'Уточни цель и разбей задачу на требования.',
    output: 'Спецификация',
    parameterLabel: 'Критерии приёмки',
    defaultParameter: 'Проверяемые сценарии',
  },
  'Архитектор': {
    shortPrompt: 'Определи компоненты и контракты между ними.',
    output: 'Схема системы',
    parameterLabel: 'Ограничения',
    defaultParameter: 'Локальная обработка',
  },
  'Исследователь': {
    shortPrompt: 'Найди подтверждения в документах и укажи источники.',
    output: 'Сводка с цитатами',
    parameterLabel: 'Число фрагментов',
    defaultParameter: '5',
  },
  'Разработчик': {
    shortPrompt: 'Реализуй требования с учётом архитектуры.',
    output: 'Изменения кода',
    parameterLabel: 'Стек',
    defaultParameter: 'Vue 3, TypeScript',
  },
  'ML-инженер': {
    shortPrompt: 'Подбери модель и способ оценки качества.',
    output: 'План эксперимента',
    parameterLabel: 'Метрика',
    defaultParameter: 'Recall@5',
  },
  'Тестировщик': {
    shortPrompt: 'Проверь требования и граничные случаи.',
    output: 'Отчёт о проверках',
    parameterLabel: 'Виды тестов',
    defaultParameter: 'Модульные, интеграционные',
  },
  'Ревьюер': {
    shortPrompt: 'Проверь изменения и опиши риски.',
    output: 'Замечания по приоритету',
    parameterLabel: 'Фокус проверки',
    defaultParameter: 'Ошибки и регрессии',
  },
  'DevOps-инженер': {
    shortPrompt: 'Подготовь выпуск и план отката.',
    output: 'План релиза',
    parameterLabel: 'Среда',
    defaultParameter: 'Тестовая',
  },
  'Инженер поддержки': {
    shortPrompt: 'Проверь ошибки и собери обратную связь.',
    output: 'Список проблем',
    parameterLabel: 'Источники',
    defaultParameter: 'Логи и обращения',
  },
  'Пользователь': {
    shortPrompt: 'Задайте цель и критерии успеха.',
    output: 'Описание задачи',
    parameterLabel: 'Приоритет',
    defaultParameter: 'Высокий',
  },
  'Менеджер продукта': {
    shortPrompt: 'Сверь результат с ожиданиями пользователя.',
    output: 'Решение о приёмке',
    parameterLabel: 'Участники',
    defaultParameter: 'PM, QA, стейкхолдеры',
  },
  'Своя роль': {
    shortPrompt: '',
    output: '',
    parameterLabel: 'Дополнительные условия',
    defaultParameter: '',
  },
}

export const ROLE_KINDS = Object.keys(ROLES) as RoleKind[]

export const ACCEPTANCE_DESCRIPTIONS = [
  'Сверьте результат с задачей и примите работу.',
  'ИИ сверяет результат с задачей и принимает решение.',
] as const

export type StageMode = 'human' | 'agent' | 'both'

export interface StageDefinition {
  title: string
  icon: Component
  description: string
  kind: RoleKind
  mode: StageMode
}

export function buildStages(acceptanceByAI: boolean): StageDefinition[] {
  return [
    {
      title: 'Вы',
      icon: UserRound,
      description: 'Опишите задачу и решите, какой результат нужен.',
      kind: 'Пользователь',
      mode: 'human',
    },
    {
      title: 'Проектирование',
      icon: PencilRuler,
      description: 'Выберите архитектуру и согласуйте план работ.',
      kind: 'Архитектор',
      mode: 'both',
    },
    {
      title: 'Реализация',
      icon: CodeXml,
      description: 'Разработчик пишет код по согласованному плану.',
      kind: 'Разработчик',
      mode: 'agent',
    },
    {
      title: 'Код-ревью',
      icon: ScanEye,
      description: 'Ревьюер проверяет изменения и возвращает замечания.',
      kind: 'Ревьюер',
      mode: 'agent',
    },
    {
      title: 'Тестирование',
      icon: FlaskConical,
      description: 'Тестировщик проверяет сценарии и фиксирует ошибки.',
      kind: 'Тестировщик',
      mode: 'agent',
    },
    {
      title: 'Приёмка',
      icon: ClipboardCheck,
      description: ACCEPTANCE_DESCRIPTIONS[Number(acceptanceByAI)]!,
      kind: 'Менеджер продукта',
      mode: acceptanceByAI ? 'agent' : 'human',
    },
    {
      title: 'Релиз',
      icon: Rocket,
      description: 'Подтвердите выпуск после успешных проверок.',
      kind: 'DevOps-инженер',
      mode: acceptanceByAI ? 'agent' : 'human',
    },
    {
      title: 'Наблюдение',
      icon: Activity,
      description: 'Команда отслеживает ошибки и собирает отзывы.',
      kind: 'Инженер поддержки',
      mode: 'agent',
    },
  ]
}

export const CIRCULAR_POSITIONS: ReadonlyArray<readonly [number, number]> = [
  [328, 0],
  [620, 143],
  [656, 306],
  [620, 469],
  [328, 612],
  [36, 469],
  [0, 306],
  [36, 143],
]

export const STAGE_OWNERS = [
  'Вы · PM',
  'Архитектор',
  'Разработчик',
  'Ревьюер',
  'Тестировщик',
  'PM · QA · Стейкхолдеры',
  'DevOps',
  'Поддержка',
] as const

export const STAGE_INPUT_POSITIONS = [
  Position.Left,
  Position.Left,
  Position.Top,
  Position.Top,
  Position.Right,
  Position.Right,
  Position.Bottom,
  Position.Bottom,
] as const

export const STAGE_OUTPUT_POSITIONS = [
  Position.Right,
  Position.Bottom,
  Position.Bottom,
  Position.Left,
  Position.Left,
  Position.Top,
  Position.Top,
  Position.Right,
] as const

export function createRoleData(kind: RoleKind): TeamRoleData {
  const def = ROLES[kind]
  return {
    kind,
    name: String(kind),
    instructions: instructionsFor(kind),
    output: def.output,
    parameter: def.defaultParameter,
    model: '',
    tools: '',
  }
}

export function decorateEdge(edge: TeamEdge): TeamEdge {
  const repeats = edge.data?.repeats
  if (!repeats) return edge

  return {
    ...edge,
    type: 'smoothstep',
    sourceHandle: 'return',
    targetHandle: 'retry',
    pathOptions: { offset: edge.source === 'stage3' ? 32 : 78, borderRadius: 16 },
    label: `↻ × ${repeats}`,
    labelStyle: { fill: '#fff', fontWeight: 700 },
    labelBgStyle: { fill: '#493568' },
    labelBgBorderRadius: 10,
    style: { stroke: '#d2baff', strokeWidth: 2 },
    markerEnd: { type: MarkerType.ArrowClosed, color: '#d2baff' },
  }
}

export function hasForwardPath(links: TeamEdge[], source: string, target: string): boolean {
  const connects = (from: string, to: string) =>
    links.some((edge) => edge.source === from && edge.target === to)

  return (
    connects(source, target) ||
    (source === 'stage2' &&
      target === 'stage4' &&
      connects(source, 'stage3') &&
      connects('stage3', target))
  )
}
