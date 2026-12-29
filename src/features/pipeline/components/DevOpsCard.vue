<script setup lang="ts">
import { ref } from 'vue'
import { Activity, RefreshCw, Terminal } from '@lucide/vue'
import type { BridgeHealth, CommandRunResult, CommitResult, ReleasePlan } from '../types'
import BridgeTokenField from './BridgeTokenField.vue'

defineProps<{
  commitResult?: CommitResult
  releasePlan?: ReleasePlan
  releaseLogs: CommandRunResult[]
  bridge: BridgeHealth
  busy: boolean
}>()

const emit = defineEmits<{
  runCommand: [command: string]
  refreshBridge: []
  proceedMonitoring: []
}>()

const customCommand = ref('')

function handleCustomRun() {
  const cmd = customCommand.value.trim()
  if (!cmd) return
  emit('runCommand', cmd)
  customCommand.value = ''
}
</script>

<template>
  <div class="devops">
    <div>
      <b class="role-heading">DevOps-инженер</b>
      <small>Релиз и локальные проверки через Node-bridge.</small>
    </div>

    <div v-if="commitResult" class="commit-banner">
      {{ commitResult.summary }}
    </div>

    <div class="bridge-bar">
      <div>
        <b>Локальный Node-bridge</b>
        <small>
          {{
            !bridge.online
              ? 'Не запущен. Выполните в терминале проекта: npm run bridge'
              : bridge.authorized
                ? `Подключён · ${bridge.cwd} (${bridge.branch || 'git'})`
                : 'Запущен, но нужен токен.'
          }}
        </small>
      </div>
      <button type="button" :disabled="busy" @click="$emit('refreshBridge')">
        <RefreshCw :size="15" />
        Проверить
      </button>
    </div>
    <BridgeTokenField
      v-if="bridge.online && !bridge.authorized"
      :busy="busy"
      :rejected="bridge.rejected"
      @saved="$emit('refreshBridge')"
    />

    <div v-if="releasePlan" class="plan-box">
      <p>{{ releasePlan.summary }}</p>

      <div class="commands-list">
        <div v-for="cmd in releasePlan.commands" :key="cmd" class="command-row">
          <code>{{ cmd }}</code>
          <button
            type="button"
            :disabled="busy || !bridge.authorized"
            @click="$emit('runCommand', cmd)"
          >
            <Terminal :size="15" />
            Запустить
          </button>
        </div>
      </div>

      <div class="custom-cmd">
        <input
          v-model="customCommand"
          placeholder="Своя команда (например git status или npm run build)"
          :disabled="busy || !bridge.authorized"
          @keydown.enter.prevent="handleCustomRun"
        />
        <button
          type="button"
          :disabled="busy || !bridge.authorized || !customCommand.trim()"
          @click="handleCustomRun"
        >
          Выполнить
        </button>
      </div>

      <small>План отката: <code>{{ releasePlan.rollback }}</code></small>
    </div>

    <div v-if="releaseLogs.length" class="logs">
      <div
        v-for="(entry, index) in releaseLogs"
        :key="index"
        class="log-entry"
        :class="{ ok: entry.ok }"
      >
        <div class="log-head">
          <code>$ {{ entry.command }}</code>
          <small>код {{ entry.exitCode }}</small>
        </div>
        <pre v-if="entry.output">{{ entry.output }}</pre>
      </div>
    </div>

    <div class="tools devops-actions">
      <button type="button" class="primary" :disabled="busy" @click="$emit('proceedMonitoring')">
        <Activity :size="16" />
        Перейти к наблюдению (08)
      </button>
    </div>
  </div>
</template>

<style scoped>
.devops {
  display: grid;
  gap: 16px;
}

.role-heading {
  color: var(--accent);
  font-size: 16px;
}

.commit-banner {
  padding: 12px 14px;
  border-radius: 14px;
  background: #103b3888;
  border: var(--edge);
  color: #b7ffec;
  font-size: 14px;
}

.bridge-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  border-radius: 14px;
  background: #06182788;
  border: var(--edge);
}

.commands-list {
  display: grid;
  gap: 8px;
  margin: 12px 0;
}

.command-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #06131fdd;
  border: var(--edge);
}

.command-row code {
  color: var(--accent);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.command-row button {
  padding: 8px 14px;
  font-size: 13px;
}

.custom-cmd {
  display: flex;
  gap: 8px;
  margin: 12px 0;
}

.custom-cmd input {
  padding: 10px 12px;
  border-radius: 12px;
  border: var(--edge);
  background: #07132066;
}

.logs {
  display: grid;
  gap: 10px;
}

.log-entry {
  border-radius: 12px;
  border: var(--edge);
  background: #3a181e99;
  overflow: hidden;
}

.log-entry.ok {
  background: #08232d99;
}

.log-head {
  display: flex;
  justify-content: space-between;
  padding: 8px 12px;
  background: #00000033;
  font-size: 13px;
}

.log-entry pre {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  overflow-x: auto;
  white-space: pre-wrap;
  max-height: 220px;
}

.devops-actions {
  justify-content: flex-end;
}

.primary {
  background-color: var(--accent);
  color: #082635;
}

.primary :deep(svg) {
  color: #082635;
}

.primary:hover:enabled {
  background-color: #c7fcff;
}
</style>
