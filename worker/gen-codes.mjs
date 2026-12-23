import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const [count, max, days, ...note] = process.argv.slice(2);
if (!(+count > 0 && +max > 0 && +days > 0)) {
  console.error('usage: node gen-codes.mjs <count> <maxUsesPerCode> <days> <note>');
  process.exit(1);
}
const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I L O 0 1
// shortcut: byte % 31 has slight modulo bias, irrelevant for giveaway codes.
const code = () => 'CONDYLE-' + [...randomBytes(6)].map((b) => A[b % A.length]).join('');
const lines = [];
for (let i = 0; i < +count; i++) {
  const c = code();
  const json = JSON.stringify({ days: +days, uses: 0, max: +max, note: note.join(' ') });
  lines.push(c, `npx wrangler kv key put --remote --binding=CODES "${c}" '${json.replace(/'/g, `'\\''`)}'`);
}
const out = lines.join('\n') + '\n';
console.log(out);
const f = `codes-${Date.now()}.txt`;
writeFileSync(f, out);
console.log('saved', f);
