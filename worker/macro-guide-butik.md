# Как подключить Macro CRM к сайту Бутик по API

Гайд по тому, как сделано на «Жить хорошо»: заявка с сайта попадает в Macro CRM
через API и дублируется в Telegram. Для Бутика схема та же.

## Как это работает

```
Форма на сайте  →  Cloudflare Worker  →  Macro CRM (API v2)
                                      →  Telegram (дубль)
```

Форма отправляет JSON не в Macro, а в Worker. Worker держит API-ключ,
отправляет заявку в Macro и пишет в Telegram, как она ушла (`✅` или `⚠️`).

**Почему не напрямую из браузера.** API-ключ Macro нельзя класть в код сайта:
он виден всем в исходниках, и любой сможет слать заявки от имени компании.
Кроме того, Macro не отдаёт CORS-заголовки для чужих сайтов, и запрос из
браузера всё равно заблокируется. Поэтому между сайтом и Macro нужен
небольшой серверный слой. Worker бесплатный и ставится за 10 минут.

## Шаг 1. Получить API-ключ в Macro

1. Macro → **Компания → API-ключи** → создать ключ.
2. Включить доступ к методу **`estateBuy/create`**. Без этого вернётся 403.
3. Скопировать ключ вида `macro-…`. Показывается один раз, сохраните в
   менеджер паролей.

## Шаг 2. Добавить сайт в Macro

1. Macro → **Компания → Интеграции** → добавить сайт, например `a-butik.ru`
   (для GitHub Pages-версии — домен, с которого идут заявки).
2. Это поле `domain` в запросе. По настройкам этого сайта Macro решает,
   какому менеджеру отдать заявку и с какой воронкой.

## Шаг 3. Узнать ID ЖК (необязательно)

ID ЖК кладётся в поле «интересующий ЖК» в карточке заявки. Его можно взять из
Macro (карточка дома → ID в адресной строке) или из ссылок каталога вида
`.../macrocatalog/houses/<ID>/...`. Для «Жить хорошо» это `7280119`.

## Шаг 4. Создать Worker в Cloudflare

1. Cloudflare → **Workers & Pages → Create → Worker**, имя, например
   `butik-leads`. Нажать **Deploy**.
2. **Edit code** и вставить код из `worker/telegram-lead.js` (он уже умеет
   Macro и Telegram). **Deploy**.
3. **Settings → Variables and Secrets** добавить:

| Имя | Тип | Значение |
|---|---|---|
| `MACRO_API_KEY` | Secret | ключ `macro-…` из шага 1 |
| `MACRO_DOMAIN` | Variable | сайт из шага 2, например `a-butik.ru` |
| `MACRO_COMPLEX_ID` | Variable | ID ЖК из шага 3 (можно пропустить) |
| `ALLOWED_ORIGINS` | Variable | адреса сайта через запятую, например `https://a-butik.ru,https://ulluniversetap-oss.github.io` |
| `TG_BOT_TOKEN` | Secret | токен бота от @BotFather |
| `TG_CHAT_ID` | Secret | ID группы, например `-100…` |

В коде Worker поменять заголовок сообщения: строка `🏠 <b>Новая заявка — ЖК «Жить хорошо»</b>` захардкожена. Telegram в Worker обязателен: без `TG_*` он вернёт ошибку 502 (в Macro заявка при этом уже уйдёт).

Адрес Worker будет вида `https://butik-leads.<ваш-аккаунт>.workers.dev`.

## Шаг 5. Отправлять формы в Worker

В JS сайта форма делает один POST:

```js
const LEAD_ENDPOINT = 'https://butik-leads.<ваш-аккаунт>.workers.dev';

async function sendLead({ name, phone, source }) {
  const res = await fetch(LEAD_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      phone,
      source,                 // откуда заявка: «Главная», «Аукцион» и т. п.
      page: location.href,
      utm: location.search,   // строка меток, уходит в Macro
    }),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'lead failed');
}
```

Обязателен только `phone` (10–15 цифр). Остальное необязательно: `name`, `source`, `email`, `callback` (удобное время), `page`, `utm` (строка с метками). Поле `website` — ловушка для ботов: в форме оно скрыто и должно оставаться пустым.

## Шаг 6. Проверить

1. Отправить тестовую заявку с сайта.
2. В Telegram должно прийти сообщение со строкой
   `✅ Добавлена в Macro CRM (заявка №…)`.
3. В Macro заявка появится в **Заявки** с меткой «Сайт».
4. Если в Telegram `⚠️ Не попала в Macro CRM (HTTP …)`, смотрите причину:

| Ответ | Причина |
|---|---|
| 401 / 403 | неверный ключ или у ключа нет доступа к `estateBuy/create` |
| 400 `Duplicate request` | повтор по тому же клиенту в течение 60 секунд, при тесте берите разные номера |
| 422 | неверные данные: телефон, `domain` или ID ЖК |
| таймаут | Macro отвечает дольше 8 секунд, заявка в Telegram всё равно уйдёт |

## Что приходит в Macro

Worker вызывает `POST https://api.macro.sbercrm.com/v2/estateBuy/create`
с заголовком `Authorization: Bearer macro-…`. В теле: имя, телефон, текст
(форма, время звонка, страница), метка «Сайт», UTM и IP/User-Agent,
плюс ЖК, если задан `MACRO_COMPLEX_ID`. Ответ: `{estate:{id}, contact:{id},
manager:{id}}`.

Документация API: https://api.macro.sbercrm.com/docs/api/v2

## Важно

- Секреты (`MACRO_API_KEY`, `TG_BOT_TOKEN`) лежат только в Cloudflare и в
  репозиторий не попадают.
- Worker не подключён к git: после правок кода вставляйте его в Cloudflare
  вручную (**Edit code → Deploy**).
- Для каждого сайта удобнее отдельный Worker со своими переменными, чтобы
  заявки не смешивались по `domain` и ЖК.
- Если Бутик работает на Bitrix (a-butik.ru), вместо Worker можно сделать
  такой же запрос из серверного PHP-обработчика формы. Принцип тот же:
  ключ на сервере, один POST в `estateBuy/create`.
