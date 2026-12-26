<script setup lang="ts">
import { Plus, Settings2 } from '@lucide/vue'
import type { RoleKind, TeamRoleData } from '@/types'
import { ACCEPTANCE_DESCRIPTIONS, type StageDefinition } from '../data/roles'
import OrbitHub from './OrbitHub.vue'

defineProps<{
  stages: StageDefinition[]
  acceptanceAI: boolean
  findAssignedRole: (kind: RoleKind) => TeamRoleData | undefined
}>()

defineEmits<{
  configure: [kind: RoleKind]
  'update:acceptanceAI': [value: boolean]
}>()
</script>

<template>
  <div class="orbit">
    <OrbitHub
      :stages="stages"
      title="Команда ИИ"
      subtitle="Вы принимаете решения на ключевых этапах"
    />

    <div
      v-for="(stage, index) in stages"
      :key="stage.title"
      class="glass stage"
      :class="stage.mode"
    >
      <div class="stage-title">
        <small>0{{ index + 1 }}</small>
        <component :is="stage.icon" :size="index === 0 ? 32 : 19" aria-hidden="true" />
        {{ stage.title }}
      </div>

      <div v-if="index === 5" class="acceptance-copy">
        <small
          v-for="(text, descIndex) in ACCEPTANCE_DESCRIPTIONS"
          :key="text"
          :aria-hidden="descIndex !== Number(acceptanceAI)"
        >
          {{ text }}
        </small>
      </div>
      <small v-else>{{ stage.description }}</small>

      <button
        v-if="index !== 0 && index !== 5"
        type="button"
        @click="$emit('configure', stage.kind)"
      >
        <Settings2 v-if="findAssignedRole(stage.kind)" :size="14" />
        <Plus v-else :size="14" />
        {{ findAssignedRole(stage.kind)?.name || stage.kind }}
      </button>

      <div v-else-if="index === 5" class="acceptance-controls">
        <button
          type="button"
          class="acceptance"
          role="switch"
          aria-label="Приёмка с помощью ИИ"
          :aria-checked="acceptanceAI"
          @click="$emit('update:acceptanceAI', !acceptanceAI)"
        >
          <span>Вы</span>
          <i aria-hidden="true"></i>
          <span>ИИ</span>
        </button>

        <button
          v-if="acceptanceAI"
          type="button"
          class="acceptance-role-btn"
          @click="$emit('configure', stage.kind)"
        >
          <Settings2 v-if="findAssignedRole(stage.kind)" :size="14" />
          <Plus v-else :size="14" />
          {{ findAssignedRole(stage.kind)?.name || stage.kind }}
        </button>
      </div>
    </div>
  </div>
  <small>
    Нажмите «+» под этапом, чтобы добавить роль. В редакторе можно настроить связи между ролями.
  </small>
</template>

<style scoped>
.orbit {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 18px;
  margin: 12px 0 10px;
  align-items: center;
}

.stage {
  padding: 10px 14px;
  border-radius: 18px;
  background-color: #06182788;
  overflow-wrap: anywhere;
}

.stage:nth-child(2) {
  grid-area: 1 / 2;
  text-align: center;
}

.stage:nth-child(2) .stage-title {
  justify-content: center;
  font-size: 23px;
}

.stage:nth-child(3) {
  grid-area: 2 / 3;
}
.stage:nth-child(4) {
  grid-area: 3 / 3;
}
.stage:nth-child(5) {
  grid-area: 4 / 3;
}
.stage:nth-child(6) {
  grid-area: 5 / 2;
}
.stage:nth-child(7) {
  grid-area: 4 / 1;
}
.stage:nth-child(8) {
  grid-area: 3 / 1;
}
.stage:nth-child(9) {
  grid-area: 2 / 1;
}

.stage-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  font-size: 17px;
  font-weight: 650;
  gap: 7px;
}

.stage-title small {
  font-size: 12px;
  margin: 0;
  opacity: 0.8;
}

.stage span {
  display: block;
  font-size: 13px;
  margin-top: 8px;
}

.stage button {
  padding: 5px 10px;
  font-size: 13px;
  margin-top: 10px;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.human :deep(svg),
.human span {
  color: #81dfff;
}

.agent :deep(svg) {
  color: #c6a4ff;
}

.both :deep(svg) {
  color: #adf9ee;
}

.acceptance-copy {
  display: grid;
}

.acceptance-copy small {
  grid-area: 1 / 1;
}

.acceptance-copy [aria-hidden='true'] {
  visibility: hidden;
}

.acceptance-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

.stage button.acceptance:enabled {
  transform: none;
  transition: none;
}

.stage button.acceptance {
  background: none;
  border: 0;
  box-shadow: none;
  backdrop-filter: none;
  padding: 6px 2px;
  margin-top: 0;
  gap: 10px;
}

.stage button.acceptance-role-btn {
  margin-top: 0;
}

.acceptance span {
  margin: 0;
  color: var(--muted);
}

.acceptance i {
  display: block;
  width: 44px;
  height: 24px;
  border-radius: 20px;
  background: #81dfff44;
  box-shadow: var(--shine);
}

.acceptance i::before {
  content: '';
  display: block;
  width: 18px;
  height: 18px;
  margin: 3px;
  background: #81dfff;
  border-radius: 50%;
}

.acceptance[aria-checked='true'] i {
  background: #c6a4ff44;
}

.acceptance[aria-checked='true'] i::before {
  transform: translateX(20px);
  background: #c6a4ff;
}

.acceptance[aria-checked='false'] span:first-child {
  color: #81dfff;
}

.acceptance[aria-checked='true'] span:last-child {
  color: #c6a4ff;
}

@media (prefers-reduced-motion: no-preference) {
  .acceptance i::before {
    transition: transform 0.2s;
  }
}

@media (max-width: 820px) {
  .orbit {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .orbit .stage:nth-child(n) {
    grid-area: auto;
    align-self: stretch;
  }
}

@media (max-width: 580px) {
  .orbit {
    display: flex;
    flex-direction: column;
  }
}
</style>
