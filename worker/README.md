# Заявки с сайта → Telegram-группа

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
