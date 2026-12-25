const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const key = (secret, usage) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
const now = () => Math.floor(Date.now() / 1000);

// claims: {sid|code, exp}; exp = unix seconds or null (lifetime)
export async function signToken(claims, secret) {
  const p = b64u(enc.encode(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign('HMAC', await key(secret, 'sign'), enc.encode(p));
  return p + '.' + b64u(sig);
}

// returns claims or null. Signature check via subtle.verify (constant time).
export async function verifyToken(token, secret, at = now()) {
  try {
    const [p, s, extra] = String(token).split('.');
    if (!p || !s || extra !== undefined) return null;
    if (!(await crypto.subtle.verify('HMAC', await key(secret, 'verify'), unb64u(s), enc.encode(p)))) return null;
    const c = JSON.parse(new TextDecoder().decode(unb64u(p)));
    if (c.exp !== null && !(typeof c.exp === 'number' && c.exp > at)) return null;
    return c;
  } catch { return null; }
}

async function claim(url, env) {
  const id = url.searchParams.get('session_id') || '';
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return [400, { ok: false, error: 'bad session_id' }];
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + id, { headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET } });
  if (!r.ok) return [402, { ok: false, error: 'session not found' }];
  const s = await r.json();
  if (!['paid', 'no_payment_required'].includes(s.payment_status) || s.status !== 'complete') return [402, { ok: false, error: 'not paid' }];
  const exp = s.metadata?.plan === 'term' || (s.payment_link && s.payment_link === env.SEMESTER_LINK) ? s.created + 120 * 86400 : null;
  return [200, { ok: true, token: await signToken({ sid: id, exp }, env.TOKEN_SECRET), exp }];
}

// Starts an embedded Checkout session; the page mounts it inline.
async function session(url, env, page) {
  const plan = url.searchParams.get('plan');
  const price = { life: env.PRICE_LIFE, term: env.PRICE_TERM }[plan];
  if (!price) return [400, { ok: false, error: 'bad plan' }];
  const body = new URLSearchParams({ ui_mode: 'embedded_page', mode: 'payment', 'line_items[0][price]': price, 'line_items[0][quantity]': '1', return_url: page + '?session_id={CHECKOUT_SESSION_ID}', allow_promotion_codes: 'true', 'metadata[plan]': plan });
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET }, body });
  const j = await r.json();
  return r.ok ? [200, { ok: true, secret: j.client_secret }] : [502, { ok: false, error: 'checkout unavailable' }];
}

async function redeem(url, env) {
  const code = (url.searchParams.get('code') || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,40}$/.test(code)) return [400, { ok: false, error: 'bad code' }];
  const rec = await env.CODES.get(code, 'json');
  if (!rec || rec.uses >= rec.max) return [403, { ok: false, error: 'invalid or used up code' }];
  // shortcut: KV get-then-put is not atomic, concurrent redeems can overshoot max, upgrade to a Durable Object if that matters.
  await env.CODES.put(code, JSON.stringify({ ...rec, uses: rec.uses + 1 }));
  const exp = now() + rec.days * 86400;
  return [200, { ok: true, token: await signToken({ code, exp }, env.TOKEN_SECRET), exp }];
}

async function check(url, env) {
  const c = await verifyToken(url.searchParams.get('token'), env.TOKEN_SECRET);
  return c ? [200, { ok: true, exp: c.exp }] : [401, { ok: false, error: 'invalid or expired token' }];
}

// Anonymous daily counters in KV. shortcut: get-then-put is not atomic and KV free tier caps writes at 1000/day, so counts are approximate; move to Analytics Engine if traffic grows.
const EVENTS = ['view', 'paywall', 'checkout_life', 'checkout_term', 'unlocked'];
async function event(url, env) {
  const n = url.searchParams.get('n');
  if (!EVENTS.includes(n)) return [400, { ok: false }];
  const k = `stat:${new Date().toISOString().slice(0, 10)}:${n}`;
  await env.CODES.put(k, String(+(await env.CODES.get(k) || 0) + 1), { expirationTtl: 90 * 86400 });
  return [200, { ok: true }];
}

async function stats(url, env) {
  if (!env.STATS_KEY || url.searchParams.get('key') !== env.STATS_KEY) return [401, { ok: false }];
  const days = {};
  for (let i = 0; i < 7; i++) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days[d] = {}; for (const n of EVENTS) { const v = await env.CODES.get(`stat:${d}:${n}`); if (v) days[d][n] = +v; } }
  return [200, { ok: true, days }];
}

const routes = { '/e': event, '/stats': stats, '/session': session, '/claim': claim, '/redeem': redeem, '/check': check };

export default {
  async fetch(req, env) {
    const pages = env.PAGES.split(' '), page = pages.find((p) => new URL(p).origin === req.headers.get('Origin')) || pages[0]; // the addresses Condyle is played at; a buyer returns to the one they came from
    const cors = { 'Access-Control-Allow-Origin': new URL(page).origin, 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url);
    const h = req.method === 'GET' && routes[url.pathname];
    let status = 404, body = { ok: false, error: 'not found' };
    if (h) try { [status, body] = await h(url, env, page); } catch { status = 500; body = { ok: false, error: 'server error' }; }
    return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  },
};
