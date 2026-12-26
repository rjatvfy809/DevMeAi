import type { Edge, Node } from '@vue-flow/core'

export type ConsentChoice = 'essential' | 'persistent'

export type RoleKind =
  | 'Аналитик'
  | 'Архитектор'
  | 'Исследователь'
  | 'Разработчик'
  | 'ML-инженер'
  | 'Тестировщик'
  | 'Ревьюер'
  | 'DevOps-инженер'
  | 'Инженер поддержки'
  | 'Пользователь'
  | 'Менеджер продукта'
  | 'Своя роль'

export interface ChatRole {
  id: string
  name: string
  instructions: string
  model: string
  kind: string
}

export interface TeamRoleData {
  kind: RoleKind
  name: string
  instructions: string
  output: string
  parameter: string
  model: string
  tools: string
  stage?: number
}

export type TeamNode = Pick<Node<TeamRoleData>, 'id' | 'type' | 'position' | 'data'> & {
  draggable?: boolean
  selectable?: boolean
  deletable?: boolean
  connectable?: boolean
}

export type TeamEdge = Pick<Edge, 'id' | 'source' | 'target'> & {
  data?: { repeats?: number }
  type?: string
  sourceHandle?: string
  targetHandle?: string
  pathOptions?: { offset: number; borderRadius: number }
  label?: string
  labelStyle?: Record<string, string | number>
  labelBgStyle?: Record<string, string | number>
  labelBgBorderRadius?: number
  style?: Record<string, string | number>
  markerEnd?: Edge['markerEnd']
}

export interface Turn {
  question: string
  answer: string
  name: string
  service: string
  files: string[]
  sources: string[]
}

export interface Media {
  mimeType: string
  data: string
}

export interface RequestData {
  service: string
  model: string
  token: string
  folder: string
  system: string
  prompt: string
  history: Turn[]
  media: Media[]
}

export interface Message {
  id: number
  reply: boolean
  author: string
  text: string
  files: File[]
  channel?: string
  sources?: string[]
}

export interface Passage {
  text: string
  page?: number
}

export interface IndexedChunk extends Passage {
  vector: Float32Array
}

export interface Entry {
  path: string
  size: number
  modified: number
  chunks: IndexedChunk[]
}

export interface RankedMatch extends Passage {
  path: string
  score: number
}

export interface AttachmentItem {
  file: File
  url: string
}

export interface ContextMatch {
  path: string
  text: string
  include: boolean
}
