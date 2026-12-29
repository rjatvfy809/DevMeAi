<script setup lang="ts">
import { ref } from 'vue'

const dialog = ref<HTMLDialogElement>()

defineExpose({ open: () => dialog.value?.showModal() })
</script>

<template>
  <dialog ref="dialog" class="glass guide" aria-labelledby="guide-title">
    <b id="guide-title">Как начать</b>
    <p>
      Понадобятся компьютер с Google Chrome или Microsoft Edge и аккаунт Puter или Polza.ai.
      Запросы к моделям расходуют квоту или баланс этого аккаунта.
    </p>
    <ol>
      <li>
        В разделе «Команда ИИ» откройте настройки архитектора и выберите провайдера и модель. По
        умолчанию выбрана Gemini через Puter.
      </li>
      <li>
        Нажмите «Подключить папку», выберите корень проекта и разрешите чтение. Начните с копии или
        с репозитория, где все изменения закоммичены.
      </li>
      <li>
        Опишите задачу без вложений и нажмите Enter (Shift + Enter — новая строка). При первом
        обращении сервис попросит войти.
      </li>
      <li>
        Проверьте требования и план архитектора и нажмите «Передать разработчику». Дальше идут
        реализация, ревью и тестирование.
      </li>
      <li>
        Откройте изменения в задачах. «Принять и закоммитить» записывает файлы в папку (браузер
        спросит разрешение) или скачивает .patch.
      </li>
    </ol>
    <p>
      Пример задачи: «Добавь в поле поиска кнопку очистки. После нажатия поле должно получить фокус».
    </p>
    <p>
      Выбранные фрагменты файлов уходят провайдеру модели. Не подключайте проекты с персональными
      данными и чужими секретами. Ответ ИИ-тестировщика не заменяет запуск тестов.
    </p>
    <button type="button" @click="dialog?.close()">Понятно</button>
  </dialog>
</template>

<style scoped>
dialog.guide {
  width: min(580px, 94vw);
  max-height: 85dvh;
}

.guide p,
.guide li {
  font-size: 15px;
  color: var(--muted);
}

.guide ol {
  padding-left: 20px;
  display: grid;
  gap: 8px;
}
</style>
