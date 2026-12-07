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

Воркер параллельно создаёт каждую заявку в Macro CRM через API v2
(метод `estateBuy/create`, тип `buy`): имя, телефон, email, тег «Сайт»,
в примечании — форма, удобное время и страница, плюс UTM-метки, IP и браузер.
Заявка распределяется по настройкам сайта `zhit-horosho.ru` из «Компания → Интеграции».
В сообщении Telegram внизу строка «✅ Добавлена в Macro CRM (заявка №…)» или «⚠️
не принял, в Telegram-группу приходит отдельное сообщение «⚠️ … Не попала в Macro CRM» с причиной.

1. API-ключ: тот же, что в GitHub-секрете `MACRO_API_KEY` (Macro: Компания → API-ключи).
   GitHub значение секрета не показывает, поэтому скопируйте ключ из Macro.
   У ключа должен быть доступ к методу `estateBuy/create`.
2. В Cloudflare: Worker → Settings → Variables and Secrets:
   - `MACRO_API_KEY` (Secret) — ключ `macro-…`;
   - `MACRO_COMPLEX_ID` (Text, необязательно) — ID ЖК, тот же, что в GitHub-переменной;
   - `MACRO_HOST` (Text, необязательно) — по умолчанию `https://api.macro.sbercrm.com/v2`;
   - `MACRO_DOMAIN` (Text, необязательно) — по умолчанию `zhit-horosho.ru`.
3. Обновить код воркера (Edit code → вставить `worker/telegram-lead.js` → Deploy)
   и отправить тестовую заявку. Ответ Macro виден в логах воркера
   (Observability / `wrangler tail`, строка `macro <статус> <ответ>`).

Документация API: https://api.macro.sbercrm.com/docs/api/v2
