import { computed, ref, watch } from 'vue'
import type { ChatRole, RoleKind, TeamEdge, TeamNode, TeamRoleData } from '@/types'
import { preferences } from '@/shared/composables/usePreferences'
import { pushErrorToast } from '@/shared/composables/useToast'
import { upgradeInstructions } from '../data/rolePrompts'
import {
  buildStages,
  CIRCULAR_POSITIONS,
  createRoleData,
  decorateEdge,
  hasForwardPath,
  ROLES,
  STAGE_OWNERS,
} from '../data/roles'
import { MAX_CYCLES } from '@/features/pipeline/types'

const LEGACY_LAYOUT_KEY = 'devmeai-team-v1'
const CIRCULAR_LAYOUT_KEY = 'devmeai-team-circle-v1'
const ACCEPTANCE_STORAGE_KEY = 'devmeai-acceptance-ai'
const ROLE_MODELS_STORAGE_KEY = 'devmeai-role-models-v1'
const CURRENT_CYCLE_VERSION = 2

function readSavedRoleModels(): Record<string, string> {
  try {
    const raw = preferences.getItem(ROLE_MODELS_STORAGE_KEY)
    const parsed = JSON.parse(raw || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    // Испорченная запись не должна стать «моделью» роли.
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    )
  } catch {
    return {}
  }
}

function saveRoleModels(nodesList: TeamNode[]): void {
  try {
    const map = readSavedRoleModels()
    for (const node of nodesList) {
      if (node.type === 'role' && node.data?.kind) {
        if (node.data.model) {
          map[node.id] = node.data.model
          map[`kind:${node.data.kind}`] = node.data.model
        } else {
          delete map[node.id]
          delete map[`kind:${node.data.kind}`]
        }
      }
    }
    preferences.setItem(ROLE_MODELS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage errors in restricted browsers.
  }
}

function applySavedRoleModels(nodesList: TeamNode[]): void {
  const saved = readSavedRoleModels()
  for (const node of nodesList) {
    if (node.type === 'role' && node.data && !node.data.model) {
      const remembered = saved[node.id] ?? saved[`kind:${node.data.kind}`]
      if (remembered) {
        node.data.model = remembered
      }
    }
  }
}

interface SavedLayout {
  cycleVersion?: number
  nodes: TeamNode[]
  edges: TeamEdge[]
}

const createTestingReturnEdge = (): TeamEdge => ({
  id: 'testing-return',
  source: 'stage4',
  target: 'stage2',
  data: { repeats: 3 },
})

const createReviewReturnEdge = (): TeamEdge => ({
  id: 'review-return',
  source: 'stage3',
  target: 'stage2',
  data: { repeats: 3 },
})

function normalizeLegacyNode(node: TeamNode): void {
  const { data, type } = node
  if (!data) return

  if (type === 'role' && !data.name?.trim()) data.name = data.kind
  if (data.kind === 'Тестировщик' && data.name === 'Тестировщик · QA') {
    data.name = 'Тестировщик'
  }
  if (data.kind === 'Инженер поддержки' && data.name === 'Поддержка · Разработчик') {
    data.name = 'Поддержка'
  }
  if (data.kind === 'DevOps-инженер' && data.name === 'DevOps · Разработчик') {
    data.name = 'DevOps'
  }
  if (
    (data.kind === 'Архитектор' || data.kind === 'Ревьюер') &&
    data.name === `${data.kind} · Разработчик`
  ) {
    data.name = data.kind
  }
  if (type === 'role' && ROLES[data.kind]) {
    data.instructions = upgradeInstructions(data.kind, data.instructions, ROLES[data.kind].shortPrompt)
  }
}

export function useTeamGraph() {
  const warning = ref('')
  watch(warning, (msg) => {
    if (msg) pushErrorToast(msg)
  })
  const overview = ref(false)
  const layoutKey = ref(CIRCULAR_LAYOUT_KEY)
  const acceptanceAI = ref(false)

  try {
    acceptanceAI.value = preferences.getItem(ACCEPTANCE_STORAGE_KEY) === 'true'
  } catch {
    // Setting remains available for the current session.
  }

  watch(acceptanceAI, (enabled) => {
    try {
      preferences.setItem(ACCEPTANCE_STORAGE_KEY, String(enabled))
    } catch {
      warning.value = 'Не удалось сохранить режим приёмки в браузере.'
    }
  })

  const stages = computed(() => buildStages(acceptanceAI.value))
  const isCircularLayout = computed(() => layoutKey.value === CIRCULAR_LAYOUT_KEY)

  function loadLayout(key: string): SavedLayout {
    try {
      const saved = preferences.getItem(key)
      if (saved) {
        const layout = JSON.parse(saved) as SavedLayout
        for (const node of layout.nodes) {
          normalizeLegacyNode(node)
        }

        if (
          key === CIRCULAR_LAYOUT_KEY &&
          !layout.cycleVersion &&
          hasForwardPath(layout.edges, 'stage2', 'stage4') &&
          !layout.edges.some((edge) => edge.source === 'stage4' && edge.target === 'stage2')
        ) {
          layout.edges.push(createTestingReturnEdge())
        }

        if (
          key === CIRCULAR_LAYOUT_KEY &&
          (layout.cycleVersion ?? 0) < CURRENT_CYCLE_VERSION &&
          hasForwardPath(layout.edges, 'stage2', 'stage3') &&
          !layout.edges.some((edge) => edge.source === 'stage3' && edge.target === 'stage2')
        ) {
          layout.edges.push(createReviewReturnEdge())
        }

        return layout
      }
    } catch {
      warning.value = 'Не удалось восстановить схему'
    }

    if (key === CIRCULAR_LAYOUT_KEY) {
      const cards: TeamNode[] = stages.value.map((stage, index) => ({
        id: `stage${index}`,
        type: 'role',
        position: { x: CIRCULAR_POSITIONS[index]![0], y: CIRCULAR_POSITIONS[index]![1] },
        data: { ...createRoleData(stage.kind), stage: index, name: STAGE_OWNERS[index]! },
      }))

      return {
        nodes: [
          ...cards,
          { id: 'center', type: 'center', position: { x: 304, y: 201 }, data: createRoleData('Своя роль') },
        ],
        edges: [
          ...cards.map((card, index) => ({
            id: `step${index}`,
            source: card.id,
            target: cards[(index + 1) % cards.length]!.id,
          })),
          createTestingReturnEdge(),
          createReviewReturnEdge(),
        ],
      }
    }

    const presets: RoleKind[] = ['Аналитик', 'Разработчик', 'Тестировщик']
    return {
      nodes: presets.map((kind, index) => ({
        id: String(index),
        type: 'role',
        position: { x: index * 270, y: 0 },
        data: createRoleData(kind),
      })),
      edges: [0, 1].map((index) => ({
        id: `link${index}`,
        source: String(index),
        target: String(index + 1),
      })),
    }
  }

  const initial = loadLayout(layoutKey.value)
  applySavedRoleModels(initial.nodes)
  const nodes = ref<TeamNode[]>(initial.nodes)
  const edges = ref<TeamEdge[]>(initial.edges.map(decorateEdge))

  function lockCenterNode() {
    const center = nodes.value.find((node) => node.id === 'center')
    if (center) {
      Object.assign(center, {
        draggable: false,
        selectable: false,
        deletable: false,
        connectable: false,
      })
    }
  }

  lockCenterNode()

  const participants = computed<ChatRole[]>(() =>
    nodes.value.flatMap((node) =>
      node.type === 'role' && node.data && node.data.kind !== 'Пользователь'
        ? [
            {
              id: node.id,
              name: node.data.name,
              kind: node.data.kind,
              instructions: node.data.instructions,
              model: node.data.model,
            },
          ]
        : [],
    ),
  )

  const developers = computed(() => nodes.value.filter((node) => node.data?.kind === 'Разработчик'))
  const checkers = computed(() =>
    nodes.value.filter(
      (node) => node.data?.kind === 'Тестировщик' || node.data?.kind === 'Ревьюер',
    ),
  )

  const cycleLimits = computed(() => {
    const devIds = new Set(developers.value.map((n) => n.id))
    const reviewerIds = new Set(
      nodes.value.filter((n) => n.data?.kind === 'Ревьюер').map((n) => n.id),
    )
    const qaIds = new Set(
      nodes.value.filter((n) => n.data?.kind === 'Тестировщик').map((n) => n.id),
    )
    const reviewEdge = edges.value.find(
      (e) => e.data?.repeats && reviewerIds.has(e.source) && devIds.has(e.target),
    )
    const qaEdge = edges.value.find(
      (e) => e.data?.repeats && qaIds.has(e.source) && devIds.has(e.target),
    )
    return {
      review: Math.min(reviewEdge?.data?.repeats ?? 0, MAX_CYCLES),
      testing: Math.min(qaEdge?.data?.repeats ?? 0, MAX_CYCLES),
    }
  })

  function findAssignedRole(kind: RoleKind): TeamRoleData | undefined {
    return nodes.value.find((node) => node.data?.kind === kind)?.data
  }

  function findRoleById(id: string): TeamRoleData | undefined {
    return nodes.value.find((node) => node.id === id)?.data
  }

  function addRoleNode(kind: RoleKind): TeamRoleData {
    let slot = isCircularLayout.value ? 18 : 0
    while (
      nodes.value.some(
        (node) =>
          Math.abs(node.position.x - (slot % 3) * 270) < 220 &&
          Math.abs(node.position.y - Math.floor(slot / 3) * 140) < 100,
      )
    ) {
      slot++
    }

    const data = createRoleData(kind)
    const remembered = readSavedRoleModels()[`kind:${kind}`]
    if (remembered) data.model = remembered
    nodes.value.push({
      id: crypto.randomUUID(),
      type: 'role',
      position: { x: (slot % 3) * 270, y: Math.floor(slot / 3) * 140 },
      data,
    })
    return data
  }

  function applyModelToAllRoles(model: string) {
    for (const node of nodes.value) {
      if (node.type === 'role' && node.data && node.data.kind !== 'Пользователь') {
        node.data.model = model
      }
    }
    saveRoleModels(nodes.value)
  }

  function switchLayout() {
    layoutKey.value = isCircularLayout.value ? LEGACY_LAYOUT_KEY : CIRCULAR_LAYOUT_KEY
    const layout = loadLayout(layoutKey.value)
    applySavedRoleModels(layout.nodes)
    nodes.value = layout.nodes
    lockCenterNode()
    edges.value = layout.edges.map(decorateEdge)
  }

  function findReverseEdge(checkerId: string, developerId: string): TeamEdge | undefined {
    return edges.value.find((edge) => edge.source === checkerId && edge.target === developerId)
  }

  function saveCycle(developerId: string, checkerId: string, repeats: number) {
    const existing = findReverseEdge(checkerId, developerId)
    const nextLinks = edges.value.filter((edge) => edge.id !== existing?.id)

    if (!hasForwardPath(nextLinks, developerId, checkerId)) {
      nextLinks.push({ id: crypto.randomUUID(), source: developerId, target: checkerId })
    }

    nextLinks.push(
      decorateEdge({
        id: crypto.randomUUID(),
        source: checkerId,
        target: developerId,
        data: { repeats },
      }),
    )
    edges.value = nextLinks
  }

  function removeCycle(checkerId: string, developerId: string) {
    const existing = findReverseEdge(checkerId, developerId)
    if (!existing) return
    edges.value = edges.value.filter((edge) => edge.id !== existing.id)
  }

  // Drop dangling return edges when their forward path is deleted.
  watch(
    edges,
    (links) => {
      const valid = links.filter(
        (edge) => !edge.data?.repeats || hasForwardPath(links, edge.target, edge.source),
      )
      if (valid.length !== links.length) {
        edges.value = valid
      }
    },
    { deep: true },
  )

  watch(
    [nodes, edges],
    () => {
      saveRoleModels(nodes.value)
      try {
        preferences.setItem(
          layoutKey.value,
          JSON.stringify({
            cycleVersion: CURRENT_CYCLE_VERSION,
            nodes: nodes.value.map(({ id, position, data, type }) => ({
              id,
              position,
              data,
              type,
            })),
            edges: edges.value.map(({ id, source, target, data }) => ({
              id,
              source,
              target,
              data,
            })),
          }),
        )
      } catch {
        warning.value = 'Схема не сохранена. Проверьте доступ к хранилищу браузера.'
      }
    },
    { deep: true },
  )

  return {
    warning,
    overview,
    layoutKey,
    isCircularLayout,
    acceptanceAI,
    stages,
    nodes,
    edges,
    participants,
    developers,
    checkers,
    cycleLimits,
    findAssignedRole,
    findRoleById,
    addRoleNode,
    applyModelToAllRoles,
    switchLayout,
    findReverseEdge,
    saveCycle,
    removeCycle,
  }
}
