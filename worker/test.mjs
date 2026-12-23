import assert from 'node:assert/strict';
import { signToken, verifyToken } from './index.js';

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
console.log('ok');
