<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ConsentChoice } from '@/types'
import { usePreferences } from '../composables/usePreferences'
import { chooseReporting, reportingChoice } from '../lib/errorReport'

const { choice, decide } = usePreferences()
const showConsent = ref(!choice.value)
const reports = ref(reportingChoice())
watch(reports, chooseReporting)

function selectConsent(value: ConsentChoice) {
  decide(value)
  showConsent.value = false
}
</script>

<template>
  <footer class="site-footer">
    <div class="foot-inner">
      <div class="foot-top">
        <div class="foot-brand">
          <b>DevMeAi</b>
          <small>Команда ИИ и локальный поиск прямо в браузере</small>
        </div>

        <div class="foot-socials" role="navigation" aria-label="Социальные сети и контакты">
          <a href="https://t.me/dev_me_ai" target="_blank" rel="noopener noreferrer">
            <img src="/icons/telegram.svg" width="16" height="16" alt="" aria-hidden="true" />
            Telegram
          </a>
          <a href="https://www.threads.com/@dev_me_ai" target="_blank" rel="noopener noreferrer">
            <img src="/icons/threads.svg" width="16" height="16" alt="" aria-hidden="true" />
            Threads
          </a>
          <a href="https://www.youtube.com/@dev_me_ai" target="_blank" rel="noopener noreferrer">
            <img src="/icons/youtube.svg" width="16" height="16" alt="" aria-hidden="true" />
            YouTube
          </a>
          <a
            href="https://mail.google.com/mail/?view=cm&amp;fs=1"
            target="_blank"
            rel="noopener noreferrer"
          >
            <img src="/icons/gmail.svg" width="16" height="16" alt="" aria-hidden="true" />
            Gmail
          </a>
        </div>
      </div>

      <div class="foot-bottom">
        <small>© DevMeAi</small>
        <div class="foot-legal">
          <a href="/privacy.html" target="_blank" rel="noopener">Политика обработки данных</a>
          <a href="/terms.html" target="_blank" rel="noopener">Условия использования</a>
          <a href="/notices.txt" target="_blank" rel="noopener">Лицензии</a>
          <button type="button" @click="showConsent = true">Настройки cookie</button>
        </div>
      </div>
    </div>
  </footer>

  <aside v-if="showConsent" class="glass consent" aria-label="Cookie и хранение данных">
    <div>
      <b>Cookie и хранение данных</b>
      <small>
        Разрешить DevMeAi сохранять на этом устройстве историю чата, вложения, настройки команды и
        индекс документов? Без согласия новые данные останутся только в этой вкладке. Выбор запомним
        на 180 дней.
      </small>
      <label class="reports">
        <input v-model="reports" type="checkbox" />
        Отправлять отчёты о сбоях сайта без кода, имён файлов и текста запросов
      </label>
      <a class="link" href="/privacy.html" target="_blank" rel="noopener">
        Подробнее об обработке данных
      </a>
    </div>
    <div class="choices">
      <button type="button" @click="selectConsent('essential')">Только необходимые</button>
      <button type="button" @click="selectConsent('persistent')">Разрешить хранение</button>
    </div>
  </aside>
</template>

<style scoped>
.site-footer {
  border-top: var(--edge);
  padding: 20px 5%;
  background: #081928bf;
  backdrop-filter: blur(18px);
}

.foot-inner {
  width: min(940px, 100%);
  margin: 0 auto;
  display: grid;
  gap: 14px;
}

.foot-top,
.foot-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
}

.foot-brand {
  display: grid;
  gap: 2px;
}

.foot-brand b {
  font-size: 16px;
  letter-spacing: -0.02em;
}

.foot-brand small,
.foot-bottom small {
  margin: 0;
  font-size: 13px;
}

.foot-socials {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.foot-socials a {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 13px;
  border-radius: 999px;
  border: var(--edge);
  background: #ffffff0d;
  color: var(--muted);
  font: 500 13px var(--font-sans);
  text-decoration: none;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s;
}

.foot-socials a:hover {
  background: #ffffff1f;
  border-color: var(--accent);
  color: var(--ink);
}

.foot-socials a img {
  flex: none;
  opacity: 0.85;
  transition: opacity 0.15s;
}

.foot-socials a:hover img {
  opacity: 1;
}

.foot-bottom {
  padding-top: 12px;
  border-top: 1px solid rgb(226 248 255 / 14%);
}

.foot-legal {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 18px;
}

.foot-legal a,
.foot-legal button,
.consent a.link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font: 13px var(--font-sans);
  background: none;
  border: none;
  padding: 3px 0;
  text-decoration: none;
  box-shadow: none;
  backdrop-filter: none;
}

.foot-legal a:hover,
.foot-legal button:hover,
.consent a.link {
  color: var(--accent);
  text-decoration: underline;
  transform: none;
}

.consent {
  position: fixed;
  z-index: 100;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  width: min(940px, 94%);
  gap: 20px;
  padding: 20px;
  background-color: #0e2033ed;
  max-height: 75dvh;
  overflow: auto;
}

.consent .reports {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 8px 0;
  font-size: 13px;
  color: var(--muted);
}

.reports input {
  flex: none;
  width: auto;
  margin-top: 2px;
  accent-color: var(--accent);
}

.choices {
  display: grid;
  gap: 8px;
  flex: none;
}

.choices button {
  font-size: 14px;
  padding: 10px 16px;
}

@media (max-width: 680px) {
  .consent {
    display: grid;
    gap: 10px;
    padding: 14px;
  }

  .choices {
    grid-template-columns: 1fr 1fr;
  }

  .choices button {
    padding: 8px;
    font-size: 13px;
  }
}
</style>
