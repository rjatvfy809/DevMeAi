<script setup lang="ts">
import { computed } from 'vue'
import { parseUnifiedDiff } from '../services/diff'

const props = defineProps<{
  path: string
  summary?: string
  diff: string
}>()

const lines = computed(() => parseUnifiedDiff(props.diff))
</script>

<template>
  <div class="diff-box">
    <div class="diff-header">
      <code>{{ path }}</code>
      <small v-if="summary">{{ summary }}</small>
    </div>
    <pre class="diff-code"><code><span
      v-for="(line, index) in lines"
      :key="index"
      class="diff-line"
      :class="line.kind"
    >{{ line.text }}</span></code></pre>
  </div>
</template>

<style scoped>
.diff-box {
  border: var(--edge);
  border-radius: 14px;
  overflow: hidden;
  background: #06131fdd;
  margin-top: 10px;
}

.diff-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 12px;
  background: #0c2235;
  border-bottom: var(--edge);
}

.diff-header code {
  color: var(--accent);
  font-size: 13px;
}

.diff-header small {
  margin: 0;
  font-size: 12px;
}

.diff-code {
  margin: 0;
  padding: 10px 0;
  overflow-x: auto;
  font: 13px / 1.45 var(--font-mono);
}

.diff-line {
  display: block;
  padding: 0 12px;
  white-space: pre;
}

.diff-line.add {
  background: #144d3877;
  color: #a9ffd6;
}

.diff-line.del {
  background: #611d2b77;
  color: #ffb8c4;
}

.diff-line.hunk {
  background: #193c5877;
  color: #8ce4ff;
}

.diff-line.meta {
  color: #9bb5c7;
  font-weight: 600;
}
</style>
