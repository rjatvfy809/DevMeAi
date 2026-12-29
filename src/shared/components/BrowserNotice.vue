<script setup lang="ts">
import { ref } from 'vue'
import { browserProblem, type BrowserProblem } from '../lib/browserSupport'

const messages: Record<BrowserProblem, { title: string; text: string }> = {
  mobile: {
    title: 'DevMeAi рассчитан на компьютер',
    text: 'На телефоне и планшете не получится подключить папку проекта. Откройте этот сайт в Google Chrome или Microsoft Edge на компьютере.',
  },
  insecure: {
    title: 'Откройте сайт по HTTPS',
    text: 'По незащищённому адресу браузер не даёт доступ к папке проекта.',
  },
  unsupported: {
    title: 'Этот браузер не поддерживается',
    text: 'Подключить папку проекта и записать в неё изменения здесь не получится. Откройте сайт в Google Chrome или Microsoft Edge на компьютере. В Brave доступ к папкам по умолчанию отключён.',
  },
}

const problem = ref(
  browserProblem({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    secure: window.isSecureContext,
    hasDirectoryPicker: 'showDirectoryPicker' in window,
  }),
)
</script>

<template>
  <aside v-if="problem" class="glass browser-notice" role="alert">
    <div>
      <b>{{ messages[problem].title }}</b>
      <p>{{ messages[problem].text }}</p>
    </div>
    <button type="button" @click="problem = null">Понятно</button>
  </aside>
</template>

<style scoped>
.browser-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
  width: min(940px, 94%);
  /* The header is positioned over the page, so start below it. */
  margin: 88px auto 0;
  scroll-margin-top: 88px;
  padding: 16px 20px;
  border-color: var(--accent);
}

.browser-notice p {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 15px;
}
</style>
