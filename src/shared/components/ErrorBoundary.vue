<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue'
import { explainError } from '../lib/error'
import { reportError } from '../lib/errorReport'

const props = withDefaults(
  defineProps<{
    fallbackTitle?: string
  }>(),
  {
    fallbackTitle: 'Произошла ошибка в этом разделе.',
  },
)

const errorMessage = ref('')

onErrorCaptured((error) => {
  console.error(error)
  reportError('boundary', error)
  errorMessage.value = explainError(error, props.fallbackTitle)
  return false
})

function reset() {
  errorMessage.value = ''
}
</script>

<template>
  <div v-if="errorMessage" class="glass error-boundary" role="alert">
    <b>{{ fallbackTitle }}</b>
    <p>{{ errorMessage }}</p>
    <button type="button" @click="reset">Попробовать снова</button>
  </div>
  <slot v-else />
</template>

<style scoped>
.error-boundary {
  margin-top: 24px;
  padding: 20px;
  display: grid;
  gap: 12px;
  justify-items: start;
}
</style>
