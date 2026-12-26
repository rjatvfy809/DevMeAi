<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import {
  Handle,
  MarkerType,
  Position,
  VueFlow,
  useVueFlow,
  type Connection,
} from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { Maximize, Minus, Plus, Settings2, Trash2 } from '@lucide/vue'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import type { RoleKind, TeamEdge, TeamNode, TeamRoleData } from '@/types'
import {
  ROLE_KINDS,
  STAGE_INPUT_POSITIONS,
  STAGE_OUTPUT_POSITIONS,
  type StageDefinition,
} from '../data/roles'
import OrbitHub from './OrbitHub.vue'

const nodes = defineModel<TeamNode[]>('nodes', { required: true })
const edges = defineModel<TeamEdge[]>('edges', { required: true })

const props = defineProps<{
  layoutKey: string
  isCircularLayout: boolean
  stages: StageDefinition[]
  developers: TeamNode[]
  checkers: TeamNode[]
}>()

const emit = defineEmits<{
  switchLayout: []
  addRole: [kind: RoleKind]
  editRole: [role: TeamRoleData]
  openCycle: [payload: { developerId: string; checkerId: string }]
}>()

const selectedKind = ref<RoleKind>('Исследователь')
const canvas = ref<HTMLElement>()

const {
  getViewport,
  setViewport,
  addEdges,
  zoomIn,
  zoomOut,
  removeNodes,
  removeEdges,
  getSelectedEdges,
  getSelectedNodes,
} = useVueFlow()

let frameId = 0

function fit() {
  cancelAnimationFrame(frameId)
  frameId = requestAnimationFrame(() => {
    const area = canvas.value
    if (!area) return
    const box = area.getBoundingClientRect()
    // Vue Flow's fitView only measures nodes. Return paths can extend past them.
    const parts = Array.from(
      area.querySelectorAll('.vue-flow__node, .vue-flow__edge-path, .vue-flow__edge-textwrapper'),
      (el) => el.getBoundingClientRect(),
    )
    if (!parts.length || box.width <= 40 || box.height <= 40) return

    const left = Math.min(...parts.map((rect) => rect.left))
    const right = Math.max(...parts.map((rect) => rect.right))
    const top = Math.min(...parts.map((rect) => rect.top))
    const bottom = Math.max(...parts.map((rect) => rect.bottom))

    const view = getViewport()
    const zoom = Math.max(
      0.05,
      Math.min(
        1.1,
        (view.zoom * (box.width - 40)) / (right - left),
        (view.zoom * (box.height - 40)) / (bottom - top),
      ),
    )
    const scale = zoom / view.zoom
    void setViewport({
      zoom,
      x: box.width / 2 - ((left + right) / 2 - box.left - view.x) * scale,
      y: box.height / 2 - ((top + bottom) / 2 - box.top - view.y) * scale,
    })
  })
}

watch(
  canvas,
  (area, _, onCleanup) => {
    if (!area) return
    const observer = new ResizeObserver(fit)
    observer.observe(area)
    onCleanup(() => {
      observer.disconnect()
      cancelAnimationFrame(frameId)
    })
  },
  { flush: 'post' },
)

watch(() => edges.value.map((edge) => edge.id).join(','), fit, { flush: 'post' })

function handleConnect(connection: Connection) {
  const isCheckerToDeveloper =
    props.checkers.some((node) => node.id === connection.source) &&
    props.developers.some((node) => node.id === connection.target)

  if (isCheckerToDeveloper) {
    emit('openCycle', { developerId: connection.target, checkerId: connection.source })
  } else {
    addEdges(connection)
  }
}

function handleRemoveSelected() {
  removeEdges(getSelectedEdges.value)
  removeNodes(getSelectedNodes.value.filter((node) => node.id !== 'center'))
}

async function handleSwitchLayout() {
  emit('switchLayout')
  await nextTick()
  fit()
}

async function handleAddRole() {
  emit('addRole', selectedKind.value)
  await nextTick()
  requestAnimationFrame(fit)
}

defineExpose({ fit })
</script>

<template>
  <div class="editor-toolbar">
    <button type="button" class="toolbar-btn" @click="handleSwitchLayout">
      {{ isCircularLayout ? 'Свободная схема' : 'Круговая схема' }}
    </button>

    <div class="add-group">
      <select v-model="selectedKind" aria-label="Тип роли" class="role-select">
        <option v-for="kindName in ROLE_KINDS" :key="kindName" :value="kindName">
          {{ kindName }}
        </option>
      </select>

      <button type="button" class="toolbar-btn" @click="handleAddRole">
        <Plus :size="16" />
        Добавить роль
      </button>
    </div>

    <div class="actions" role="group" aria-label="Управление масштабом и элементами">
      <button type="button" aria-label="Уменьшить" @click="zoomOut()"><Minus /></button>
      <button type="button" aria-label="Увеличить" @click="zoomIn()"><Plus /></button>
      <button type="button" aria-label="Показать всю схему" @click="fit"><Maximize /></button>
      <button
        type="button"
        aria-label="Удалить выделенное"
        :disabled="!getSelectedEdges.length && !getSelectedNodes.length"
        @click="handleRemoveSelected"
      >
        <Trash2 />
      </button>
    </div>
  </div>

  <div ref="canvas" class="canvas" :class="{ round: isCircularLayout }">
    <VueFlow
      :key="layoutKey"
      v-model:nodes="nodes"
      v-model:edges="edges"
      :zoom-on-scroll="false"
      :min-zoom="0.05"
      :default-edge-options="{
        markerEnd: MarkerType.ArrowClosed,
        style: { stroke: '#9ffaff', strokeWidth: 2 },
      }"
      :is-valid-connection="(connection) => connection.source !== connection.target"
      @connect="handleConnect"
      @edge-double-click="
        ({ edge }) =>
          edge.data?.repeats && emit('openCycle', { developerId: edge.target, checkerId: edge.source })
      "
      @nodes-initialized="fit"
    >
      <Background pattern-color="#ffffff55" :gap="18" />

      <template #node-center>
        <OrbitHub
          compact
          :stages="stages"
          title="Фабрика под контролем"
          subtitle="Вы принимаете решения на ключевых этапах"
        />
      </template>

      <template #node-role="{ data }">
        <Handle type="target" :position="STAGE_INPUT_POSITIONS[data.stage] ?? Position.Left" />
        <Handle type="source" :position="STAGE_OUTPUT_POSITIONS[data.stage] ?? Position.Right" />
        <Handle
          v-if="data.kind === 'Тестировщик' || data.kind === 'Ревьюер'"
          id="return"
          type="source"
          :position="data.stage === 3 ? Position.Right : Position.Bottom"
          :connectable="false"
        />
        <Handle
          v-if="data.kind === 'Разработчик'"
          id="retry"
          type="target"
          :position="data.stage === 2 ? Position.Right : Position.Bottom"
          :connectable="false"
        />

        <div v-if="data.stage != null" class="glass card phase" :class="stages[data.stage]!.mode">
          <div>
            <div class="stage-title">
              <small>0{{ data.stage + 1 }}</small>
              <component
                :is="stages[data.stage]!.icon"
                :size="data.stage === 0 ? 27 : 18"
                aria-hidden="true"
              />
              {{ stages[data.stage]!.title }}
            </div>
            <small>{{ stages[data.stage]!.description }}</small>
            <b>{{ data.name }}</b>
          </div>
          <button
            type="button"
            class="nodrag"
            :aria-label="`Настройки — ${data.name}`"
            @click="$emit('editRole', data)"
          >
            <Settings2 />
          </button>
        </div>

        <div v-else class="glass card">
          <div>
            <b>{{ data.name || data.kind }}</b>
            <small>{{ data.output || 'Укажите результат' }}</small>
          </div>
          <button
            type="button"
            class="nodrag"
            :aria-label="`Настройки — ${data.name}`"
            @click="$emit('editRole', data)"
          >
            <Settings2 />
          </button>
        </div>
      </template>
    </VueFlow>
  </div>

  <small>
    Перетащите связь от выхода одной роли ко входу следующей. Настройки сохраняются в браузере.
    Схема служит для планирования.
  </small>
</template>

<style scoped>
.editor-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 18px;
  background: #05142080;
  border: var(--edge);
}

.add-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 220px;
}

.toolbar-btn {
  padding: 9px 14px;
  font-size: 14px;
  white-space: nowrap;
}

.actions,
.card {
  display: flex;
  align-items: center;
  gap: 6px;
}

.actions {
  margin-left: auto;
  padding: 3px;
  border-radius: 999px;
  background: #071928aa;
  border: var(--edge);
}

.actions button {
  padding: 8px;
  border: none;
  box-shadow: none;
  background: none;
  backdrop-filter: none;
}

.actions button:hover:enabled {
  transform: none;
  background: #ffffff1f;
}

.card button {
  padding: 10px;
}

.editor-toolbar :deep(svg),
.card :deep(svg) {
  width: 17px;
  height: 17px;
}

.role-select {
  padding: 9px 14px;
  border-radius: 999px;
  border: var(--edge);
  background: #071928aa;
  color: white;
  font: 14px var(--font-sans);
  flex: 1;
  min-width: 140px;
  max-width: 240px;
}

.canvas {
  height: min(340px, calc(100dvh - 260px));
  margin: 12px 0;
  background: #04172966;
  border-radius: 18px;
  overflow: hidden;
}

.canvas.round {
  height: clamp(300px, min(72vw, calc(100dvh - 250px)), 640px);
}

.card {
  width: 212px;
  padding: 16px;
  justify-content: space-between;
  background-color: #19344acc;
}

.card div {
  min-width: 0;
}

.card b,
.card small {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.phase {
  width: 266px;
  height: 128px;
  padding: 12px;
  position: relative;
}

.stage-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  padding-right: 30px;
  font-size: 16px;
  font-weight: 650;
  gap: 5px;
}

.stage-title small {
  font-size: 12px;
  margin: 0;
  opacity: 0.8;
}

.phase button {
  position: absolute;
  right: 7px;
  top: 8px;
  padding: 6px;
}

.phase small {
  white-space: normal;
  line-height: 1.3;
}

.phase b {
  color: #b5eaff;
  margin-top: 6px;
  font-size: 14px;
}

.human :deep(svg) {
  color: #81dfff;
}

.agent :deep(svg) {
  color: #c6a4ff;
}

.both :deep(svg) {
  color: #adf9ee;
}

.canvas :deep(.vue-flow__handle) {
  width: 13px;
  height: 13px;
  background: var(--accent);
  border: 2px solid #23576b;
}

.canvas :deep(.vue-flow__handle.source) {
  background: #c6a4ff;
}

.canvas :deep(.vue-flow__handle.target) {
  background: #81dfff;
}

.canvas :deep(.vue-flow__handle-bottom) {
  background: #d2baff;
}

.canvas :deep(.selected .card) {
  outline: 2px solid var(--accent);
}

.canvas :deep(.vue-flow__edge.selected path.vue-flow__edge-path) {
  stroke: #f2ddff !important;
  stroke-width: 4 !important;
}

@media (max-width: 640px) {
  .editor-toolbar {
    padding: 8px;
  }

  .add-group {
    flex-basis: 100%;
    flex-wrap: wrap;
  }

  .role-select {
    max-width: none;
    flex-basis: 100%;
  }

  .actions {
    margin-left: 0;
    width: 100%;
    justify-content: space-around;
  }

  .canvas {
    height: 270px;
  }
}
</style>
