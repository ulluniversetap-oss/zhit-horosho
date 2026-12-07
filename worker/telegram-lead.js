/**
 * Cloudflare Worker: принимает заявки с сайта и отправляет их в Telegram-группу
 * и (если настроено) в Macro CRM.
 *
 * Секреты и переменные (Workers → Settings → Variables and Secrets):
 *   TG_BOT_TOKEN     — токен бота от @BotFather            (Secret)
 *   TG_CHAT_ID       — ID группы, например -1001234567890  (Secret)
 *   ALLOWED_ORIGINS  — адреса сайта через запятую,
 *                      например: https://zhit-horosho.ru,https://www.zhit-horosho.ru
 *
 * Macro CRM, API v2, метод estateBuy/create (без MACRO_API_KEY заявки идут
 * только в Telegram):
 *   MACRO_API_KEY     — API-ключ «macro-…» из Macro: Компания → API-ключи,
 *                       с доступом к estateBuy/create  (Secret)
 *   MACRO_HOST        — необязательно, по умолчанию https://api.macro.sbercrm.com/v2
 *   MACRO_DOMAIN      — необязательно, сайт из «Компания → Интеграции»,
 *                       по умолчанию zhit-horosho.ru (по его настройкам
 *                       распределяется заявка)
 *   MACRO_COMPLEX_ID  — необязательно, ID ЖК: попадёт в «интересующий ЖК»
 *
 * Токены хранятся только здесь и в код сайта не попадают.
 */

const MAX_BODY = 4096;

function corsHeaders(origin, allowed) {
  const ok = allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

// Telegram parse_mode=HTML: экранируем всё, что пришло от пользователя.
function esc(v, max = 300) {
  return String(v == null ? '' : v)
    .slice(0, max)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Заявка в Macro CRM через API v2: POST {host}/estateBuy/create, JSON, Bearer-ключ.
// Ответ 200: { estate: {id}, contact: {id}, manager: {id} };
// ошибки: 400/422 { error: true, message }.
async function sendToMacro(env, d, request) {
  const key = String(env.MACRO_API_KEY || '').trim();
  if (!key) return { skipped: true };
  const host = String(env.MACRO_HOST || 'https://api.macro.sbercrm.com/v2').replace(/\/+$/, '');
  const domain = String(env.MACRO_DOMAIN || 'zhit-horosho.ru').trim();

  const msg = ['Заявка с сайта ' + domain, 'Форма: ' + (d.source || 'не указана')];
  if (d.callback) msg.push('Удобное время: ' + d.callback);
  if (d.page) msg.push('Страница: ' + d.page);

  const utm = { channel_medium: 'website', channel_name: domain, channel_type: 'www' };
  // UTM-метки: сайт присылает их строкой вида utm_source=...&utm_medium=...
  if (d.utm) {
    try {
      const u = new URLSearchParams(String(d.utm).replace(/^\?/, ''));
      for (const [k, v] of u) {
        if (/^(utm|yandex|google)_[a-z0-9_]+$/i.test(k) && v) utm[k] = v.slice(0, 200);
      }
    } catch (e) {}
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) utm.ip = ip;
  const ua = request.headers.get('User-Agent');
  if (ua) utm.user_agent = ua.slice(0, 300);

  const body = {
    action: 'buy',
    domain,
    name: String(d.name || '').slice(0, 80) || undefined,
    phones: [String(d.phone || '').slice(0, 30)],
    email: d.email ? String(d.email).slice(0, 100) : undefined,
    message: msg.join('\n').slice(0, 2000),
    tags: 'Сайт',
    utm,
  };
  const complex = parseInt(env.MACRO_COMPLEX_ID, 10);
  if (complex > 0) body.estate_buy_complexInterest = complex;

  const res = await fetch(host + '/estateBuy/create', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = (await res.text()).slice(0, 500);
  console.log('macro', res.status, text);
  let j = null;
  try { j = JSON.parse(text); } catch (e) {}
  if (!res.ok || !j || j.error) return { ok: false, status: res.status, text: (j && j.message) || text };
  return { ok: true, id: j.estate && j.estate.id };
}

export default {
  async fetch(request, env) {
    const allowed = String(env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, allowed);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, cors);
    if (!allowed.includes(origin)) return json({ ok: false, error: 'origin' }, 403, cors);

    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: 'too_large' }, 413, cors);

    let d;
    try {
      d = JSON.parse(raw);
    } catch (e) {
      return json({ ok: false, error: 'json' }, 400, cors);
    }

    // Ловушка для ботов: настоящий пользователь это поле не видит и не заполняет.
    if (d.website) return json({ ok: true }, 200, cors);

    const digits = String(d.phone || '').replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      return json({ ok: false, error: 'phone' }, 400, cors);
    }

    const lines = [
      '🏠 <b>Новая заявка — ЖК «Жить хорошо»</b>',
      '',
      '📝 Форма: ' + esc(d.source || 'не указана', 80),
      '👤 Имя: ' + esc(d.name || '—', 80),
      '📞 Телефон: ' + esc(d.phone, 30),
    ];
    if (d.email) lines.push('✉️ E-mail: ' + esc(d.email, 100));
    if (d.callback) lines.push('🕒 Удобное время: ' + esc(d.callback, 80));
    if (d.page) lines.push('🔗 Страница: ' + esc(d.page, 200));
    if (d.utm) lines.push('📈 Метки: ' + esc(d.utm, 300));

    const sendTg = (text) =>
      fetch('https://api.telegram.org/bot' + env.TG_BOT_TOKEN + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: env.TG_CHAT_ID,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });

    // Сначала ждём ответ Macro (не дольше 8 секунд), затем одним сообщением
    // отправляем заявку в Telegram со строкой о том, попала ли она в Macro.
    let macro;
    try {
      macro = await Promise.race([
        sendToMacro(env, d, request),
        new Promise((r) => setTimeout(() => r({ ok: false, text: 'нет ответа за 8 секунд' }), 8000)),
      ]);
    } catch (e) {
      macro = { ok: false, text: String((e && e.message) || e) };
    }
    if (!macro.skipped) {
      lines.push('');
      lines.push(
        macro.ok
          ? '✅ Добавлена в Macro CRM' + (macro.id ? ' (заявка №' + esc(macro.id, 20) + ')' : '')
          : '⚠️ Не попала в Macro CRM' + (macro.status ? ' (HTTP ' + macro.status + ')' : '') +
            ': ' + esc(macro.text || '', 300)
      );
    }

    const tg = await sendTg(lines.join('\n'));
    if (!tg.ok) return json({ ok: false, error: 'telegram' }, 502, cors);
    return json({ ok: true }, 200, cors);
  },
};
