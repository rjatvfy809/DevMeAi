<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { Check, ChevronDown, Search } from '@lucide/vue'
import fallbackCatalog from '../data/polza-models.json'
import { models } from '../services/puter'

const value = defineModel<string>({ required: true })

const labelId = useId()
const valueId = useId()
const catalogId = useId()

const panel = ref<HTMLElement>()
const searchInput = ref<HTMLInputElement>()
const query = ref('')
const activeTab = ref(0)
const catalog = ref(fallbackCatalog.map(([id, name]) => ({ id: id!, name: name! })))

const options = computed(() => [
  {
    label: 'Puter',
    items: [
      { id: '', name: 'По умолчанию · Gemini' },
      ...Array.from(models, ([id, model]) => ({ id, name: `${id} · ${model}` })),
    ],
  },
  {
    label: 'Polza.ai',
    items: catalog.value.map((item) => ({ id: `polza:${item.id}`, name: item.name })),
  },
])

const filteredGroups = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return options.value
    .filter((_, index) => index === activeTab.value)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        [group.label, item.name, item.id].join(' ').toLowerCase().includes(needle),
      ),
    }))
})

const selectedName = computed(
  () => options.value.flatMap((group) => group.items).find((item) => item.id === value.value)?.name ?? value.value,
)

let hasRefreshed = false

async function handleOpen() {
  query.value = ''
  activeTab.value = value.value.startsWith('polza:') ? 1 : 0
  await nextTick()
  searchInput.value?.focus()

  if (hasRefreshed) return
  try {
    const response = await fetch('https://polza.ai/api/v1/models', {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(6000),
    })
    const { data } = (await response.json()) as {
      data?: Array<{ type: string; id: string; name: string }>
    }
    const chatModels = data?.filter((model) => model.type === 'chat' && model.id && model.name)
    if (chatModels?.length) {
      catalog.value = chatModels
      hasRefreshed = true
    }
  } catch {
    // Offline snapshot remains usable.
  }
}

function moveFocus(step: number) {
  const rows = Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('.model-scroll button') ?? [])
  const currentIndex = rows.findIndex((el) => el === document.activeElement)
  const targetIndex =
    currentIndex < 0 ? (step > 0 ? 0 : rows.length - 1) : (currentIndex + step + rows.length) % rows.length
  rows[targetIndex]?.focus()
}

function choose(id: string) {
  value.value = id
  panel.value?.hidePopover()
}
</script>

<template>
  <div class="model-picker">
    <span :id="labelId">Модель</span>
    <button
      type="button"
      class="model-trigger"
      :popovertarget="catalogId"
      :aria-labelledby="`${labelId} ${valueId}`"
    >
      <span :id="valueId">
        <em>{{ value.startsWith('polza:') ? 'Polza.ai' : 'Puter' }}</em>
        {{ selectedName }}
      </span>
      <ChevronDown :size="18" />
    </button>

    <div
      :id="catalogId"
      ref="panel"
      popover="auto"
      class="glass model-catalog"
      @toggle="($event as ToggleEvent).newState === 'open' && handleOpen()"
      @keydown.down.prevent="moveFocus(1)"
      @keydown.up.prevent="moveFocus(-1)"
    >
      <div class="provider-tabs" role="group" aria-label="Провайдер">
        <button
          v-for="(group, index) in options"
          :key="group.label"
          type="button"
          :aria-pressed="activeTab === index"
          @click="activeTab = index; query = ''; searchInput?.focus()"
        >
          {{ group.label }}
        </button>
      </div>

      <div class="model-search">
        <Search :size="17" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="query"
          aria-label="Поиск модели"
          placeholder="Модель или провайдер"
        />
      </div>

      <div class="model-scroll">
        <div
          v-for="group in filteredGroups"
          :key="group.label"
          role="group"
          :aria-label="group.label"
        >
          <div class="catalog-heading">
            Модели <span>{{ group.items.length }}</span>
          </div>
          <button
            v-for="model in group.items"
            :key="model.id"
            type="button"
            :aria-pressed="value === model.id"
            @click="choose(model.id)"
          >
            {{ model.name }}
            <Check v-if="value === model.id" :size="17" />
          </button>
        </div>
        <small v-if="filteredGroups.every((group) => !group.items.length)">Модель не найдена</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.model-picker {
  color: var(--muted);
  font-size: 14px;
  margin: 14px 0;
}

.model-trigger {
  anchor-name: --model;
  width: 100%;
  justify-content: space-between;
  text-align: left;
  border-radius: 14px;
  padding: 12px;
}

.model-trigger span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.model-trigger em {
  display: inline-block;
  font: 600 12px var(--font-sans);
  padding: 4px 8px;
  background: #92eeff26;
  color: var(--accent);
  border-radius: 8px;
  margin-right: 6px;
}

.model-catalog.glass {
  width: min(400px, 92vw);
  background: #102538f7;
  color: white;
  padding: 16px;
  border-radius: 20px;
  max-height: 80dvh;
}

.model-catalog:popover-open {
  display: flex;
  flex-direction: column;
}

.model-catalog > :not(.model-scroll) {
  flex: none;
}

@supports (position-area: top) {
  .model-catalog.glass {
    position-anchor: --model;
    position-area: top;
    position-try-fallbacks: flip-block;
    inset: auto;
    margin: 6px 0;
    width: anchor-size(width);
    max-height: min(75dvh, 100% - 12px);
  }
}

.provider-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  background: #051420ad;
  border-radius: 18px;
  padding: 4px;
}

.provider-tabs button {
  padding: 10px;
  border: none;
  border-radius: 14px;
  box-shadow: none;
  background: none;
  color: #ccdae9;
}

.provider-tabs button[aria-pressed='true'] {
  background: #aaf4fa;
  color: #082438;
  box-shadow: var(--shine);
}

.model-search {
  display: flex;
  align-items: center;
  margin: 16px 0 12px;
  padding: 2px 12px;
  gap: 8px;
  border-radius: 14px;
  border: var(--edge);
  background: #051420ad;
  color: var(--muted);
  transition: border-color 0.15s, background-color 0.15s, box-shadow 0.15s;
}

.model-search:focus-within {
  border-color: var(--accent);
  background: #071e30;
  color: var(--accent);
  box-shadow: 0 0 0 2px #acfcff38;
}

.model-search input {
  margin: 0;
  padding: 9px 0;
  background: transparent;
  border: none;
  border-radius: 0;
  color: var(--ink);
}

.model-search input:focus {
  outline: none;
}

.model-scroll {
  max-height: min(320px, 48dvh);
  overflow: auto;
  scrollbar-width: thin;
  scrollbar-color: #60859b transparent;
  overscroll-behavior: contain;
}

.catalog-heading {
  display: flex;
  justify-content: space-between;
  font-weight: 600;
  align-items: center;
  border-bottom: 1px solid #ffffff24;
  margin-bottom: 6px;
  letter-spacing: 0.04em;
  background: #102538;
  color: #94e7f9;
  padding: 8px 11px;
  font-size: 14px;
  position: sticky;
  top: 0;
  z-index: 1;
}

.catalog-heading span {
  padding: 2px 9px;
  border-radius: 12px;
  background: #94e7f91a;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.model-scroll button {
  width: 100%;
  background: none;
  border: 0;
  box-shadow: none;
  backdrop-filter: none;
  font: 400 14px var(--font-sans);
  padding: 10px;
  justify-content: space-between;
  text-align: left;
  border-radius: 10px;
  scroll-margin-top: 42px;
}

.model-scroll button:hover:enabled,
.model-scroll button:focus-visible {
  background: #ffffff16;
  transform: none;
  outline-offset: -2px;
}

.model-scroll button[aria-pressed='true'] {
  background: #3ec7da33;
  color: #affeef;
}
</style>
