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
 * Macro CRM (необязательно; без этих секретов заявки идут только в Telegram):
 *   MACRO_DOMAIN      — «Сайт (домен)» из Macro: Компания → Интеграции  (Secret)
 *   MACRO_APP_SECRET  — «Защищенный ключ (app_secret)» оттуда же        (Secret)
 *   MACRO_LEAD_URL    — необязательно, по умолчанию
 *                       https://api.macroserver.ru/estate/request/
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

async function md5hex(str) {
  // В Cloudflare Workers crypto.subtle поддерживает MD5.
  const buf = await crypto.subtle.digest('MD5', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Заявка в Macro CRM: POST form-urlencoded,
// token = md5(domain + time + app_secret), time — unix timestamp в секундах.
async function sendToMacro(env, d) {
  const domain = String(env.MACRO_DOMAIN || '').trim();
  const secret = String(env.MACRO_APP_SECRET || '').trim();
  if (!domain || !secret) return { skipped: true };

  const time = String(Math.floor(Date.now() / 1000));
  const p = new URLSearchParams();
  p.set('domain', domain);
  p.set('time', time);
  p.set('token', await md5hex(domain + time + secret));
  p.set('action', 'buy');
  p.set('name', String(d.name || 'Без имени').slice(0, 80));
  p.set('phone', String(d.phone || '').slice(0, 30));
  if (d.email) p.set('email', String(d.email).slice(0, 100));
  p.set('tags', 'Сайт');

  const msg = ['Заявка с сайта zhit-horosho.ru', 'Форма: ' + (d.source || 'не указана')];
  if (d.callback) msg.push('Удобное время: ' + d.callback);
  if (d.page) msg.push('Страница: ' + d.page);
  p.set('message', msg.join('\n').slice(0, 1000));

  // UTM-метки: сайт присылает их строкой вида utm_source=...&utm_medium=...
  if (d.utm) {
    try {
      const u = new URLSearchParams(String(d.utm).replace(/^\?/, ''));
      for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
        const v = u.get(k);
        if (v) p.set(k, v.slice(0, 200));
      }
    } catch (e) {}
  }

  const url = env.MACRO_LEAD_URL || 'https://api.macroserver.ru/estate/request/';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: p.toString(),
  });
  const text = (await res.text()).slice(0, 500);
  console.log('macro', res.status, text);
  let bad = !res.ok;
  try {
    const j = JSON.parse(text);
    if (j && (j.success === false || j.error || j.errors)) bad = true;
  } catch (e) {}
  return bad ? { ok: false, status: res.status, text } : { ok: true };
}

export default {
  async fetch(request, env, ctx) {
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

    // Macro отправляем параллельно и не заставляем посетителя ждать.
    // Если Macro не принял заявку — пишем об этом в ту же группу,
    // чтобы заявка не потерялась.
    const macro = sendToMacro(env, d)
      .catch((e) => ({ ok: false, text: String(e && e.message || e) }))
      .then((r) => {
        if (r.skipped || r.ok) return;
        return sendTg(
          '⚠️ Заявка от ' + esc(d.phone, 30) + ' не попала в Macro CRM' +
          (r.status ? ' (HTTP ' + r.status + ')' : '') + ': ' + esc(r.text || '', 300)
        );
      })
      .catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(macro);

    const tg = await sendTg(lines.join('\n'));
    if (!tg.ok) {
      await macro; // хотя бы Macro пусть отработает
      return json({ ok: false, error: 'telegram' }, 502, cors);
    }
    return json({ ok: true }, 200, cors);
  },
};
