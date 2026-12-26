<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { CircleDot, Repeat2, Workflow } from '@lucide/vue'
import type { RoleKind, TeamRoleData } from '@/types'
import { useTeamGraph } from '../composables/useTeamGraph'
import CycleEditDialog from './CycleEditDialog.vue'
import RoleEditDialog from './RoleEditDialog.vue'
import StageOrbit from './StageOrbit.vue'
import TeamGraphEditor from './TeamGraphEditor.vue'

const {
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
} = useTeamGraph()

const roleDialog = ref<InstanceType<typeof RoleEditDialog>>()
const cycleDialog = ref<InstanceType<typeof CycleEditDialog>>()
const editor = ref<InstanceType<typeof TeamGraphEditor>>()

function openRoleEditor(role: TeamRoleData) {
  roleDialog.value?.open(role)
}

function editRole(id: string) {
  const role = findRoleById(id)
  if (role) openRoleEditor(role)
}

async function configureStageRole(kind: RoleKind) {
  const existing = findAssignedRole(kind)
  if (existing) {
    openRoleEditor(existing)
    return
  }
  const created = addRoleNode(kind)
  await nextTick()
  openRoleEditor(created)
}

async function handleSaveCycle(payload: { developerId: string; checkerId: string; repeats: number }) {
  saveCycle(payload.developerId, payload.checkerId, payload.repeats)
  if (!overview.value) {
    await nextTick()
    editor.value?.fit()
  }
}

function handleRemoveCycle(payload: { developerId: string; checkerId: string }) {
  removeCycle(payload.checkerId, payload.developerId)
}

defineExpose({ participants, acceptanceAI, cycleLimits, editRole })
</script>

<template>
  <section aria-label="Команда ИИ">
    <div class="glass team">
      <div class="team-topbar">
        <h2>Команда ИИ</h2>

        <div class="modes-track" role="group" aria-label="Режим просмотра">
          <button type="button" :aria-pressed="overview" @click="overview = true">
            <CircleDot />
            Этапы
          </button>
          <button type="button" :aria-pressed="!overview" @click="overview = false">
            <Workflow />
            Редактор связей
          </button>
        </div>

        <button
          v-if="!overview"
          type="button"
          class="cycle-btn"
          @click="cycleDialog?.open()"
        >
          <Repeat2 />
          Цикл
        </button>
      </div>

      <StageOrbit
        v-if="overview"
        :stages="stages"
        :acceptance-a-i="acceptanceAI"
        :find-assigned-role="findAssignedRole"
        @configure="configureStageRole"
        @update:acceptance-a-i="acceptanceAI = $event"
      />

      <TeamGraphEditor
        v-else
        ref="editor"
        v-model:nodes="nodes"
        v-model:edges="edges"
        :layout-key="layoutKey"
        :is-circular-layout="isCircularLayout"
        :stages="stages"
        :developers="developers"
        :checkers="checkers"
        @switch-layout="switchLayout"
        @add-role="addRoleNode"
        @edit-role="openRoleEditor"
        @open-cycle="cycleDialog?.open($event.developerId, $event.checkerId)"
      />

      <small v-if="warning" role="alert">{{ warning }}</small>
    </div>

    <CycleEditDialog
      ref="cycleDialog"
      :developers="developers"
      :checkers="checkers"
      :find-reverse-edge="findReverseEdge"
      @save="handleSaveCycle"
      @remove="handleRemoveCycle"
    />

    <RoleEditDialog ref="roleDialog" @apply-model-all="applyModelToAllRoles" />
  </section>
</template>

<style scoped>
.team {
  padding: 16px 20px;
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  scrollbar-width: thin;
}

.team-topbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 12px;
}

.team-topbar h2 {
  margin: 0;
  margin-right: auto;
}

.modes-track {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: #05142099;
  border: var(--edge);
}

.modes-track button {
  padding: 8px 16px;
  font-size: 14px;
  border: none;
  box-shadow: none;
  background: none;
  backdrop-filter: none;
  color: var(--muted);
}

.modes-track button:hover:enabled {
  transform: none;
  background: #ffffff14;
  color: var(--ink);
}

.modes-track button[aria-pressed='true'] {
  background: #a5f4ff;
  color: #092638;
  box-shadow: var(--shine);
}

.modes-track :deep(svg),
.cycle-btn :deep(svg) {
  width: 17px;
  height: 17px;
}

.cycle-btn {
  padding: 10px 16px;
  font-size: 14px;
}

@media (max-width: 720px) {
  .team-topbar h2 {
    flex-basis: 100%;
  }

  .modes-track {
    flex: 1;
  }

  .modes-track button {
    flex: 1;
    padding: 8px 12px;
    font-size: 13px;
  }
}

@media (max-width: 580px) {
  .team {
    padding: 12px;
  }

  .cycle-btn {
    width: 100%;
  }
}
</style>
