<script setup lang="ts">
import { useId } from 'vue'
import type { StageDefinition } from '../data/roles'

defineProps<{
  stages: StageDefinition[]
  title: string
  subtitle: string
  compact?: boolean
}>()

const gradientId = useId()
</script>

<template>
  <div class="hub" :class="{ 'diagram-center': compact }">
    <svg viewBox="0 0 300 300" aria-hidden="true">
      <defs>
        <linearGradient :id="gradientId">
          <stop offset=".5" stop-color="#81dfff" />
          <stop offset=".5" stop-color="#c6a4ff" />
        </linearGradient>
      </defs>
      <g
        v-for="(stage, index) in stages"
        :key="stage.title"
        :transform="`rotate(${index * 45} 150 150)`"
      >
        <path
          d="M 162 19 A132 132 0 0 1 233 48"
          fill="none"
          :stroke="stage.mode === 'human' ? '#81dfff' : '#c6a4ff'"
          stroke-width="4"
        />
        <path d="M236 51l-11 -2 6 -8Z" fill="white" />
        <circle
          cx="150"
          cy="18"
          r="9"
          stroke="#122839"
          stroke-width="2"
          :fill="
            stage.mode === 'both'
              ? `url(#${gradientId})`
              : stage.mode === 'human'
                ? '#81dfff'
                : '#c6a4ff'
          "
        />
      </g>
    </svg>
    <div class="glass hub-core">
      <strong>{{ title }}</strong>
      <small>{{ subtitle }}</small>
    </div>
  </div>
</template>

<style scoped>
.hub {
  grid-area: 2 / 2 / 5 / 3;
  aspect-ratio: 1;
  position: relative;
  display: grid;
  place-items: center;
}

.hub svg {
  position: absolute;
  inset: 0;
  width: 100%;
}

.hub-core {
  width: 77%;
  aspect-ratio: 1;
  border-radius: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px;
  text-align: center;
  overflow: hidden;
}

.diagram-center {
  width: 314px;
  height: 314px;
}

.diagram-center strong {
  font-size: 22px;
  line-height: 1.15;
}

@media (max-width: 820px) {
  .hub:not(.diagram-center) {
    grid-area: 1 / 1 / 2 / 3;
    width: 270px;
    justify-self: center;
  }
}
</style>
