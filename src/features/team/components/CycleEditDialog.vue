<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import type { TeamEdge, TeamNode } from '@/types'
import { MAX_CYCLES } from '@/features/pipeline/types'

const props = defineProps<{
  developers: TeamNode[]
  checkers: TeamNode[]
  findReverseEdge: (checkerId: string, developerId: string) => TeamEdge | undefined
}>()

const emit = defineEmits<{
  save: [payload: { developerId: string; checkerId: string; repeats: number }]
  remove: [payload: { developerId: string; checkerId: string }]
}>()

const dialog = ref<HTMLDialogElement>()
const developerId = ref('')
const checkerId = ref('')
const repeats = ref<number | string>(3)

const existingReverse = computed(() =>
  props.findReverseEdge(checkerId.value, developerId.value),
)
const validCount = computed(() => Number.isSafeInteger(repeats.value) && Number(repeats.value) > 0 && Number(repeats.value) <= MAX_CYCLES)

watch(
  [developerId, checkerId],
  () => {
    repeats.value = existingReverse.value?.data?.repeats ?? 3
  },
  { flush: 'sync' },
)

function open(devId?: string, qaId?: string) {
  developerId.value = devId ?? props.developers[0]?.id ?? ''
  checkerId.value = qaId ?? props.checkers[0]?.id ?? ''
  repeats.value = existingReverse.value?.data?.repeats ?? 3
  dialog.value?.showModal()
}

function close() {
  dialog.value?.close()
}

function handleSave() {
  if (!validCount.value || !developerId.value || !checkerId.value) return
  emit('save', {
    developerId: developerId.value,
    checkerId: checkerId.value,
    repeats: Number(repeats.value),
  })
  close()
}

function handleRemove() {
  emit('remove', {
    developerId: developerId.value,
    checkerId: checkerId.value,
  })
  close()
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialog" class="glass" aria-label="Цикл доработки">
    <div class="tools">
      <b>Цикл доработки</b>
      <button type="button" class="icon-btn" aria-label="Закрыть" @click="close">
        <X />
      </button>
    </div>

    <p v-if="!developers.length || !checkers.length">
      Добавьте в команду разработчика и тестировщика или ревьюера.
    </p>

    <template v-else>
      <label>
        Разработчик
        <select v-model="developerId">
          <option v-for="(node, index) in developers" :key="node.id" :value="node.id">
            {{ index + 1 }} · {{ node.data?.name }}
          </option>
        </select>
      </label>

      <label>
        Кто возвращает задачу
        <select v-model="checkerId">
          <option v-for="(node, index) in checkers" :key="node.id" :value="node.id">
            {{ index + 1 }} · {{ node.data?.name }}
          </option>
        </select>
      </label>

      <label>
        Количество повторов
        <input
          v-model.number="repeats"
          type="number"
          min="1"
          :max="MAX_CYCLES"
          step="1"
          @keydown.enter="handleSave"
        />
      </label>

      <small>
        {{
          validCount
            ? `После первой проверки задача вернётся разработчику. Дополнительных проходов: ${repeats}.`
            : `Введите целое число от 1 до ${MAX_CYCLES}.`
        }}
      </small>

      <div class="tools cycle-buttons">
        <button type="button" :disabled="!validCount" @click="handleSave">
          {{ existingReverse?.data?.repeats ? 'Сохранить' : 'Замкнуть цикл' }}
        </button>
        <button
          v-if="existingReverse?.data?.repeats"
          type="button"
          @click="handleRemove"
        >
          Разомкнуть
        </button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.cycle-buttons {
  margin-top: 18px;
}

.icon-btn {
  padding: 10px;
}

.icon-btn :deep(svg) {
  width: 18px;
  height: 18px;
}
</style>
