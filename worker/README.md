# Заявки с сайта → Telegram-группа и Macro CRM

Сайт отправляет заявку (имя, телефон и т. д.) в Cloudflare Worker, а тот — в Telegram.
Токен бота лежит только в воркере и в код сайта не попадает.

## Настройка (один раз)

1. **Бот.** В Telegram откройте `@BotFather` → `/newbot` → получите токен вида `123456:ABC...`.
2. **Группа.** Создайте группу для заявок, добавьте в неё бота (можно сделать администратором).
3. **ID группы.** Напишите любое сообщение в группу, затем откройте в браузере
   `https://api.telegram.org/bot<ТОКЕН>/getUpdates` и найдите `"chat":{"id":-100...}` — это `TG_CHAT_ID`.
4. **Воркер.** На dash.cloudflare.com → Workers & Pages → Create → Create Worker →
   назовите `zhit-horosho-leads` → Deploy → Edit code → вставьте содержимое
   `worker/telegram-lead.js` → Deploy.
5. **Переменные.** Worker → Settings → Variables and Secrets:
   - `TG_BOT_TOKEN` (Secret) — токен бота;
   - `TG_CHAT_ID` (Secret) — ID группы;
   - `ALLOWED_ORIGINS` (Text) — адреса сайта через запятую, например
     `https://zhit-horosho.ru,https://www.zhit-horosho.ru`.
6. **Адрес воркера** (вида `https://zhit-horosho-leads.<аккаунт>.workers.dev`) впишите в
   `index.html` в константу `LEAD_ENDPOINT` (поиск по `LEAD_ENDPOINT`) и залейте сайт.

## Проверка

```bash
curl -X POST https://zhit-horosho-leads.<аккаунт>.workers.dev \
  -H "Origin: https://zhit-horosho.ru" -H "Content-Type: application/json" \
  -d '{"source":"тест","name":"Тест","phone":"+7 (900) 000-00-00"}'
```

В группе должно появиться сообщение. Ответ `{"ok":true}`.

## Macro CRM

Воркер параллельно отправляет каждую заявку в Macro CRM (тип «заявка на покупку»,
тег «Сайт», в комментарии — форма, удобное время и страница, плюс UTM-метки).
Если секреты не заданы, заявки идут только в Telegram. Если Macro заявку не принял,
в Telegram-группу приходит отдельное сообщение «⚠️ … не попала в Macro CRM».

1. В Macro CRM: **Компания → Интеграции** → добавить сайт (название любое).
   Скопировать «Сайт (домен)» и «Защищенный ключ (app_secret)».
2. В Cloudflare: Worker → Settings → Variables and Secrets:
   - `MACRO_DOMAIN` (Secret) — «Сайт (домен)»;
   - `MACRO_APP_SECRET` (Secret) — app_secret;
   - `MACRO_LEAD_URL` (Text, необязательно) — адрес API, по умолчанию
     `https://api.macroserver.ru/estate/request/`.
3. Обновить код воркера (Edit code → вставить `worker/telegram-lead.js` → Deploy)
   и отправить тестовую заявку тем же `curl`, что выше. Ответ Macro виден в логах
   воркера (Observability / `wrangler tail`, строка `macro <статус> <ответ>`).
