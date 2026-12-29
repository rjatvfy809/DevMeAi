<script setup lang="ts">
import { ref } from 'vue'
import { setBridgeToken } from '../services/bridgeClient'

defineProps<{ busy: boolean; rejected?: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const token = ref('')

function save() {
  if (!token.value.trim()) return
  setBridgeToken(token.value)
  token.value = ''
  emit('saved')
}
</script>

<template>
  <div class="bridge-token">
    <label>
      Токен bridge (строка Token в терминале, где запущен npm run bridge)
      <input
        v-model="token"
        type="password"
        autocomplete="off"
        :disabled="busy"
        @keydown.enter.prevent="save"
      />
    </label>
    <button type="button" :disabled="busy || !token.trim()" @click="save">Подключить</button>
    <p v-if="rejected" role="alert">
      Токен не подошёл. Скопируйте строку Token заново: после перезапуска bridge она меняется.
    </p>
  </div>
</template>

<style scoped>
.bridge-token {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.bridge-token label {
  display: grid;
  gap: 6px;
  flex: 1;
  min-width: 220px;
  font-size: 13px;
}

.bridge-token p {
  flex-basis: 100%;
  margin: 0;
  font-size: 13px;
}

.bridge-token input {
  padding: 10px 12px;
  border-radius: 12px;
  border: var(--edge);
  background: #07132066;
  color: var(--ink);
}
</style>
