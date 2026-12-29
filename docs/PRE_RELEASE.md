# Перед релизом

## Что решено

- Бесплатная бета.
- Сайт и модель поиска лежат на одном VPS в России, раздаёт nginx.
- Оператор — физическое лицо.
- Целевые браузеры — Chrome и Edge на компьютере.

## Без этого публиковать нельзя

- [ ] **Puter.** Его условия (§6 и §8) разрешают личное некоммерческое использование и запрещают коммерческое и сторонние приложения без письменного согласия. Получить согласие или убрать Puter из беты.
- [ ] **Документы.** Вписать ФИО, e-mail для обращений и дату в [политику](../public/privacy.html) и [условия](../public/terms.html), затем `npm run release-check`.
- [ ] **Юрист и Роскомнадзор (152-ФЗ).** Уведомление об обработке (ст. 22) и о трансграничной передаче (ст. 12), локализация (ч. 5 ст. 18). Показать юристу тексты, основания обработки и сроки хранения, в том числе возраст 18+.
- [ ] **Polza.ai.** Подтвердить, что сторонний сайт может пользоваться их OAuth и API (support@polza.ai).

## Сервер

- [ ] Домен, VPS в РФ, HTTPS с автоматическим продлением сертификата. Без HTTPS не работают доступ к папке и вход Polza.ai.
- [ ] Сборка: `git lfs pull`, `npm ci`, `npm test`, `npm run build`. Проверить, что модель в `dist/models/` занимает около 118 МБ, а не является указателем LFS.
- [ ] Выложить `dist/` и настроить nginx (заготовка ниже). Карты кода `*.map` сохранить у себя для каждой выложенной сборки: по ним читаются отчёты о сбоях.
- [ ] Приём отчётов: служба systemd (ниже).
- [ ] Сроки хранения из политики: журнал nginx — 30 дней, отчёты — 90 дней.
- [ ] Content-Security-Policy: подобрать в режиме `Report-Only`, проверив Puter, Polza.ai и WebAssembly. Не ставить `Cross-Origin-Opener-Policy: same-origin`: он ломает окно входа.
- [ ] В сетевой панели браузера убедиться, что шрифты, модель и WebAssembly грузятся только со своего домена.

```nginx
# в блоке http
limit_req_zone $binary_remote_addr zone=reports:1m rate=10r/m;

server {
    listen 443 ssl;
    server_name ДОМЕН;
    root /var/www/devmeai;          # содержимое dist/
    charset utf-8;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    add_header Strict-Transport-Security "max-age=31536000" always;

    location ~ \.map$ { return 404; }
    # старые mime.types не знают .mjs и .md
    location ~ \.mjs$ { types { } default_type text/javascript; }
    location = /licenses.md { types { } default_type text/plain; }

    location = /api/client-error {
        access_log off;             # IP отправителя не записывается
        limit_req zone=reports burst=10 nodelay;
        limit_req_log_level info;
        client_max_body_size 4k;
        proxy_pass http://127.0.0.1:4178;
    }

    location / { try_files $uri $uri/ =404; }
}
```

Если добавите `add_header` или `expires` внутри `location` (кеш `/assets/` и `/models/`), заголовки из `server` там нужно повторить.

```ini
# /etc/systemd/system/devmeai-errors.service
[Service]
ExecStart=/usr/bin/node /opt/devmeai/error-collector.mjs
Environment=ERROR_LOG=/var/log/devmeai/client-errors.jsonl
DynamicUser=yes
LogsDirectory=devmeai
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```
# /etc/logrotate.d/devmeai
/var/log/devmeai/client-errors.jsonl {
    daily
    rotate 90
    maxage 90
    dateext
    missingok
    notifempty
}
```

Приёмник сам переименовывает файл больше 10 МБ в `client-errors.jsonl.1`; добавьте для него ежедневное `find /var/log/devmeai -name '*.1' -mtime +90 -delete`. Для nginx в `/etc/logrotate.d/nginx` выставить `daily`, `rotate 30`, `maxage 30`.

## Продукт

- [ ] **Bridge.** Принимает запросы только с localhost, поэтому с домена сайта не заработает, а интерфейс предлагает `npm run bridge`. Выбрать: скрыть в бете (запись в папку и `.patch` остаются) или разрешить домен, учесть запрос Chrome на доступ к локальной сети и дать пользователям способ получить bridge.
- [ ] Лицензия самого проекта (файла `LICENSE` нет).
- [ ] Подтвердить права на `coast.webp`, логотипы и шрифты.
- [ ] Картинка и адрес для превью ссылок (`og:image`, `og:url` в `index.html`).
- [ ] У ссылки Gmail в подвале нет получателя: вписать адрес или убрать.
- [ ] Канал поддержки, куда пишут о проблемах.

## Живая проверка на домене (Chrome и Edge)

- [ ] Вход Puter и Polza.ai, ответ модели, задача команды от плана до результата.
- [ ] Подключение папки, индексация, запись изменений.
- [ ] Первая загрузка модели на обычном интернете: сколько ждать и понятен ли прогресс.
- [ ] Отчёт о сбое доходит до файла; отключение в настройках его останавливает.
- [ ] Предупреждение в Firefox, Safari и на телефоне.

## Порядок

Сначала закрытая бета на несколько человек, затем открытая.
