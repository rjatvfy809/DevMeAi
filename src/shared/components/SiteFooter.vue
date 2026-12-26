<script setup lang="ts">
import { ref } from 'vue'
import type { ConsentChoice } from '@/types'
import { usePreferences } from '../composables/usePreferences'

const { choice, decide } = usePreferences()
const policyDialog = ref<HTMLDialogElement>()
const showConsent = ref(!choice.value)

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
          <button type="button" @click="policyDialog?.showModal()">Политика обработки данных</button>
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
      <button type="button" class="link" @click="policyDialog?.showModal()">
        Подробнее об обработке данных
      </button>
    </div>
    <div class="choices">
      <button type="button" @click="selectConsent('essential')">Только необходимые</button>
      <button type="button" @click="selectConsent('persistent')">Разрешить хранение</button>
    </div>
  </aside>

  <dialog ref="policyDialog" class="glass privacy" aria-label="Политика обработки данных">
    <b>Политика обработки данных DevMeAi</b>
    <p>
      Информация для локальной версии. До публичного запуска необходимо указать оператора
      персональных данных и адрес для обращений.
    </p>
    <p>
      DevMeAi не устанавливает рекламные или аналитические cookie. Для запоминания выбора браузер
      хранит настройку и время решения в localStorage. Измените решение в разделе «Настройки cookie»
      внизу страницы.
    </p>
    <p>
      При разрешении хранения настройки команды сохраняются в localStorage. В IndexedDB сохраняются
      сообщения, вложения, ссылки на подключённые папки, пути, фрагменты документов и векторный
      индекс для повторного поиска. Данные доступны в этом профиле браузера до удаления.
    </p>
    <p>
      Отказ останавливает дальнейшее сохранение. Для удаления прежних данных очистите хранилище сайта
      в браузере. Сообщения также можно удалять в чате. Настройки восстановления применяются при
      следующем открытии страницы.
    </p>
    <p>
      Файлы читаются на устройстве. Микрофон используется по вашему запросу. При выборе облачной
      модели и отправке сообщения соответствующий провайдер и его поставщики могут обрабатывать
      запрос, инструкции, историю, вложения и выбранные фрагменты за пределами РФ. Не отправляйте
      персональные или конфиденциальные данные.
    </p>
    <p>
      Для входа и работы внешних сервисов могут использоваться их собственные cookie и токены. При
      открытии каталога моделей запрашивается публичный список Polza.ai. Внешние сайты получают
      сетевые данные, включая IP-адрес.
    </p>
    <button type="button" @click="policyDialog?.close()">Закрыть</button>
  </dialog>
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

.foot-legal button,
.consent button.link {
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

.foot-legal button:hover,
.consent button.link {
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

.choices {
  display: grid;
  gap: 8px;
  flex: none;
}

.choices button {
  font-size: 14px;
  padding: 10px 16px;
}

dialog.privacy {
  width: min(580px, 94vw);
  max-height: 85dvh;
}

.privacy p {
  font-size: 15px;
  margin: 16px 0;
  color: var(--muted);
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
