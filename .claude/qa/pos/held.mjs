// Whether stock held up on one restaurant slows or refuses its orders: ordinary rounds of 25 orders and rounds with stock's tables
// locked, turn by turn, so whatever else the computer does falls on both. Needs PG, set up by duel.mjs, and the servers on 4374
// and 4375. ROUNDS of each (default 6).
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { Client } = createRequire(`${process.cwd()}/`)('pg');
const HOSTS = ['http://localhost:4374', 'http://localhost:4375'];
const KITCHEN = 'kitchen'.padEnd(43, 'x');
const link = (n) => createHash('sha256').update(`t${n}`).digest('hex').slice(0, 22);
const db = new Client({ connectionString: process.env.PG });
await db.connect();
const { body: menus } = (await db.query(`SELECT body FROM documents WHERE name = 'menus'`)).rows[0];
const PRICE = menus.menus.r1.categories.flatMap((c) => c.items).find((item) => item.id === 'paneer-roll').prices[0].paise;
let times = [], refused = 0, address = 0;
async function call(host, path, body) {
  for (;;) {
    const start = performance.now();
    address += 1;
    const response = await fetch(host + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.2.${(address >> 8) & 255}.${address & 255}` }, body: JSON.stringify(body) });
    const text = await response.text();
    // One display can only tap so often a minute: wait as told, and leave that out of the times.
    if (response.status === 429) { await new Promise((resolve) => setTimeout(resolve, 1_000 * Number(response.headers.get('retry-after') ?? 5) + 200)); continue; }
    times.push(performance.now() - start);
    if (response.status !== 503) return JSON.parse(text);
    refused += 1;
  }
}
async function one(i) {
  const host = HOSTS[i % 2];
  const placed = await call(host, `/api/t/${link((i % 12) + 1)}/orders`, { secret: randomBytes(32).toString('base64url'), service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: 'paneer-roll', size: '', quantity: 2, note: '' }], seenTotalPaise: 2 * PRICE });
  if (!placed.data) throw new Error(JSON.stringify(placed));
  const { rows } = await db.query(`SELECT id, body->'lines'->0->>'id' AS line FROM orders WHERE restaurant_id = 'r1' AND number = $1 ORDER BY placed_at DESC LIMIT 1`, [placed.data.number]);
  const moves = `/api/kitchen/${KITCHEN}/moves`;
  await call(host, moves, { type: 'start', lineIds: [rows[0].line] });
  await call(host, moves, { type: 'done', lineIds: [rows[0].line] });
  await call(host, moves, { type: 'paid', orderId: rows[0].id, amountPaise: 2 * PRICE, method: 'cash', key: randomUUID() });
  await call(host, moves, { type: 'complete', orderId: rows[0].id });
}
// A table can only place so many orders in ten minutes: those of the rounds before become an hour older.
const older = () => db.query(`UPDATE orders SET placed_at = placed_at - interval '1 hour', body = jsonb_set(body, '{placedAt}', to_jsonb(to_char((body->>'placedAt')::timestamptz AT TIME ZONE 'UTC' - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) WHERE placed_at > (SELECT max(placed_at) FROM orders) - interval '1 hour'`);
const at = (sorted, part) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]);
const all = { usual: [[], 0], held: [[], 0] };
for (let round = 0; round < Number(process.env.ROUNDS ?? 6); round += 1) {
  for (const kind of round % 2 ? ['held', 'usual'] : ['usual', 'held']) {
    const holder = new Client({ connectionString: process.env.PG });
    await holder.connect();
    if (kind === 'held') { await holder.query('BEGIN'); await holder.query('LOCK TABLE stock_movements, stock_levels IN ACCESS EXCLUSIVE MODE'); }
    await older();
    await fetch(`${HOSTS[0]}/api/kitchen/${KITCHEN}/board`);
    times = []; refused = 0;
    for (let i = 0; i < 25; i += 5) await Promise.all([0, 1, 2, 3, 4].map((n) => one(i + n)));
    if (kind === 'held') await holder.query('ROLLBACK');
    await holder.end();
    all[kind][0].push(...times); all[kind][1] += refused;
    // What was held up lets go before the next round is timed.
    await new Promise((resolve) => setTimeout(resolve, 7_000));
  }
}
for (const [kind, [list, no]] of Object.entries(all)) { const sorted = list.toSorted((a, b) => a - b); console.log(kind.padEnd(6), `calls ${sorted.length}  middle ${at(sorted, 0.5)} ms  95% ${at(sorted, 0.95)} ms  slowest ${at(sorted, 1)} ms  refused ${no}`); }
await db.end();
