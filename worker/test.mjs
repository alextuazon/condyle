import assert from 'node:assert/strict';
import worker, { signToken, verifyToken } from './index.js';

const S = 'secret', t = Math.floor(Date.now() / 1000);
const tok = await signToken({ sid: 'cs_x', exp: t + 100 }, S);
assert.equal((await verifyToken(tok, S)).sid, 'cs_x', 'valid');
assert.equal((await verifyToken(await signToken({ sid: 'cs_x', exp: null }, S), S)).exp, null, 'lifetime');
assert.equal(await verifyToken(tok, 'other'), null, 'wrong key');
const [p, s] = tok.split('.');
const forged = Buffer.from(JSON.stringify({ sid: 'cs_x', exp: null })).toString('base64url');
assert.equal(await verifyToken(forged + '.' + s, S), null, 'tampered payload');
assert.equal(await verifyToken(p + '.' + s.slice(0, -2) + 'AA', S), null, 'tampered sig');
assert.equal(await verifyToken(await signToken({ sid: 'cs_x', exp: t - 1 }, S), S), null, 'expired');
assert.equal(await verifyToken('garbage', S), null, 'garbage');
// both addresses may call; a buyer goes back to the one they came from; anyone else gets the main one
const env = { PAGES: 'https://new.example/ https://old.example/condyle/', PRICE_LIFE: 'price_x', STRIPE_SECRET: 'x' }, real = globalThis.fetch; let sent;
globalThis.fetch = async (u, o) => { sent = o.body; return Response.json({ client_secret: 'cs' }); };
for (const [from, origin, back] of [['https://new.example', 'https://new.example', 'https://new.example/'], ['https://old.example', 'https://old.example', 'https://old.example/condyle/'], ['https://evil.example', 'https://new.example', 'https://new.example/'], [null, 'https://new.example', 'https://new.example/']]) {
  const r = await worker.fetch(new Request('https://w/session?plan=life', { headers: from ? { Origin: from } : {} }), env);
  assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), origin); assert.equal(sent.get('return_url'), back + '?session_id={CHECKOUT_SESSION_ID}');
}
globalThis.fetch = real;
console.log('ok');
