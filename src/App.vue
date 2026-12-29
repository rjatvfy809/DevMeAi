<script setup lang="ts">
import { ref } from 'vue'
import ErrorBoundary from '@/shared/components/ErrorBoundary.vue'
import ErrorToasts from '@/shared/components/ErrorToasts.vue'
import SiteFooter from '@/shared/components/SiteFooter.vue'
import BrowserNotice from '@/shared/components/BrowserNotice.vue'
import StartGuide from '@/shared/components/StartGuide.vue'
import AccessDialog from '@/shared/components/AccessDialog.vue'
import DemoTour from '@/features/demo/components/DemoTour.vue'
import { useSmartSectionScroll } from '@/shared/composables/useSmartSectionScroll'
import RepositoryPanel from '@/features/indexing/components/RepositoryPanel.vue'
import { useRepositoryIndex } from '@/features/indexing/composables/useRepositoryIndex'
import TeamSection from '@/features/team/components/TeamSection.vue'
import ChatSection from '@/features/chat/components/ChatSection.vue'

const teamRef = ref<InstanceType<typeof TeamSection>>()
const guideRef = ref<InstanceType<typeof StartGuide>>()
const demoRef = ref<InstanceType<typeof DemoTour>>()

useSmartSectionScroll()

const {
  entries,
  directory,
  folderName,
  statusText,
  busy,
  pending,
  error,
  failedFiles,
  selectDirectory,
  startIndex,
} = useRepositoryIndex()

/** После записи файлов индекс устарел; без индекса заново его не строим. */
function refreshIndex() {
  if (entries.value.length) void startIndex()
}
</script>

<template>
  <header>
    <nav aria-label="Главная навигация">
      <img src="/devmeai-logo.svg" width="158" height="40" alt="DevMeAi" />
    </nav>
  </header>

  <BrowserNotice />

  <main>
    <section class="hero snap-section">
      <h1>AI for <span>everything</span></h1>
      <p>
        Команда ИИ (архитектор, разработчик, ревьюер и тестировщик) планирует и готовит изменения в
        вашем проекте, а поиск по файлам работает прямо в браузере
      </p>
      <div class="hero-actions">
        <button type="button" class="hero-guide" @click="demoRef?.open()">Демо</button>
        <button type="button" class="hero-guide" @click="guideRef?.open()">Как начать</button>
      </div>
    </section>

    <div class="snap-section">
      <ErrorBoundary fallback-title="Ошибка в редакторе команды ИИ.">
        <TeamSection ref="teamRef" />
      </ErrorBoundary>
    </div>

    <div class="snap-section workspace-screen">
      <ErrorBoundary fallback-title="Ошибка при работе с репозиторием.">
        <RepositoryPanel
          :folder-name="folderName"
          :status-text="statusText"
          :has-directory="Boolean(directory)"
          :busy="busy"
          :pending="pending"
          :error="error"
          :failed-files="failedFiles"
          @select="selectDirectory"
          @start-index="startIndex"
        />
      </ErrorBoundary>

      <ErrorBoundary fallback-title="Ошибка в модуле чата.">
        <ChatSection
          :entries="entries"
          :indexing="busy || pending"
          :directory="directory"
          :roles="teamRef?.participants ?? []"
          :acceptance-a-i="teamRef?.acceptanceAI ?? false"
          :cycle-limits="teamRef?.cycleLimits ?? { review: 3, testing: 3 }"
          @configure="teamRef?.editRole($event)"
          @files-written="refreshIndex"
        />
      </ErrorBoundary>
    </div>
  </main>

  <SiteFooter />
  <StartGuide ref="guideRef" />
  <ErrorBoundary fallback-title="Ошибка в демо.">
    <DemoTour ref="demoRef" @guide="guideRef?.open()" />
  </ErrorBoundary>
  <ErrorToasts />
  <AccessDialog />
</template>
