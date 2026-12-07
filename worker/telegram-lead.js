/**
 * Cloudflare Worker: принимает заявки с сайта и отправляет их в Telegram-группу.
 *
 * Секреты и переменные (Workers → Settings → Variables and Secrets):
 *   TG_BOT_TOKEN     — токен бота от @BotFather            (Secret)
 *   TG_CHAT_ID       — ID группы, например -1001234567890  (Secret)
 *   ALLOWED_ORIGINS  — адреса сайта через запятую,
 *                      например: https://zhit-horosho.ru,https://www.zhit-horosho.ru
 *
 * Токен хранится только здесь и в код сайта не попадает.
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

    const tg = await fetch('https://api.telegram.org/bot' + env.TG_BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TG_CHAT_ID,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!tg.ok) return json({ ok: false, error: 'telegram' }, 502, cors);
    return json({ ok: true }, 200, cors);
  },
};
