// Two production servers on one Postgres, as when a site runs on several machines: every tap, payment and sale from a cut goes
// to both at the same moment, while Stock is opened on both and the hourly clean-up runs over it all (MT-116, checks 3 to 6 and
// 12). Then stock is held up, and orders must be as fast as ever. The figures are worked out by hand.
// Needs PG (the database's address, with the café in it), SWEEP (the bundled hourly function) and servers on 4374 and 4375.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { Client } = createRequire(`${process.cwd()}/`)('pg');
const db = new Client({ connectionString: process.env.PG });
await db.connect();
const sql = async (text, values) => (await db.query(text, values)).rows;
const HOSTS = ['http://localhost:4374', 'http://localhost:4375'];
const KITCHEN = 'kitchen'.padEnd(43, 'x');
const link = (n) => createHash('sha256').update(`t${n}`).digest('hex').slice(0, 22);
const ahead = Number(readFileSync(process.env.CLOCK, 'utf8'));
const now = () => new Date(Date.now() + ahead);
let failures = 0;
const check = (name, ok, more = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(more)}`}`);
};

const { body: menus } = (await sql(`SELECT body FROM documents WHERE name = 'menus'`))[0];
const PRICE = menus.menus.r1.categories.flatMap((c) => c.items).find((item) => item.id === 'paneer-roll').prices[0].paise;
const day = '2027-01-01';
// Saved at five to three, so the morning's sales take nothing.
const since = '2027-01-01T09:25:00.000Z';
await sql(`INSERT INTO documents (name, body) VALUES ('stock', $1) ON CONFLICT (name) DO UPDATE SET body = EXCLUDED.body`, [JSON.stringify({ version: 1, restaurants: { r1: { ingredients: [{ id: 'paneer', name: 'Paneer', unit: 'kg', warnAt: null, pricePaise: null }], recipes: [{ itemId: 'paneer-roll', size: '', uses: [{ ingredientId: 'paneer', amount: 100, since }] }] } } })]);
await sql(`INSERT INTO stock_movements (restaurant_id, ingredient_id, kind, amount, at, business_day, settled, key, user_id, user_role) VALUES ('r1', 'paneer', 'counted', 50000, $1, $2, false, 'first', 'u1', 'owner')`, [since, day]);
await sql(`INSERT INTO stock_levels (restaurant_id, ingredient_id, level, counted, counted_at) VALUES ('r1', 'paneer', 50000, 50000, $1)`, [since]);
const level = async () => Number((await sql(`SELECT level FROM stock_levels WHERE restaurant_id = 'r1'`))[0].level);

const times = [];
let address = 0;
async function call(host, path, body, more = {}) {
  const start = performance.now();
  address += 1;
  const response = await fetch(host + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.${address >> 8}.${address & 255}`, ...more }, body: JSON.stringify(body) });
  const text = await response.text();
  times.push(performance.now() - start);
  return { status: response.status, text };
}
const tap = (host, move) => call(host, `/api/kitchen/${KITCHEN}/moves`, move);
const both = (move) => Promise.all(HOSTS.map((host) => tap(host, move)));
const page = (host, path = '/studio/stock') => fetch(host + path, { headers: { cookie: `mt_session=${'o'.repeat(43)}` } }).then(async (r) => ({ status: r.status, text: await r.text() }));
const beat = (host) => fetch(`${host}/api/kitchen/${KITCHEN}/board`).then((r) => r.text());

async function order(host, table) {
  const reply = await call(host, `/api/t/${link(table)}/orders`, { secret: randomBytes(32).toString('base64url'), service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: 'paneer-roll', size: '', quantity: 2, note: '' }], seenTotalPaise: 2 * PRICE });
  if (reply.status !== 201) throw new Error(`order refused: ${reply.status} ${reply.text.slice(0, 300)}`);
  const { number } = JSON.parse(reply.text).data;
  const [{ id, body }] = await sql(`SELECT id, body FROM orders WHERE restaurant_id = 'r1' AND business_day = $1 AND number = $2`, [day, number]);
  return { id, lineIds: body.lines.map((line) => line.id) };
}
const paid = (orderId) => ({ type: 'paid', orderId, amountPaise: 2 * PRICE, method: 'cash', key: randomUUID() });
/** What two devices do with one order of 2 rolls, and how many portions stay taken: 2, 0, 0, 2, 2. */
const STORIES = [
  async ({ id, lineIds }) => { await both({ type: 'start', lineIds }); await Promise.all([both({ type: 'done', lineIds }), both(paid(id))]); await both({ type: 'complete', orderId: id }); return 2; },
  async ({ id, lineIds }) => { await both({ type: 'start', lineIds }); await both({ type: 'undo', lineIds }); await both({ type: 'cancel', orderId: id, reason: 'They left' }); return 0; },
  async ({ id }) => { await both(paid(id)); await both({ type: 'cancel', orderId: id, reason: 'They left' }); return 0; },
  async ({ id }) => { await both(paid(id)); return 2; },
  async ({ id, lineIds }) => { await both({ type: 'start', lineIds }); await both({ type: 'cancel', orderId: id, reason: 'They left' }); return 2; },
];
const offlineSale = async (n) => {
  const secret = randomBytes(32).toString('base64url');
  const at = new Date(now().getTime() - 60_000).toISOString();
  const send = (host, sale) => call(host, '/api/studio/offline', { version: 1, restaurantId: 'r1', sentAt: now().toISOString(), sale }, { cookie: `mt_session=${'o'.repeat(43)}`, origin: host, 'sec-fetch-site': 'same-origin' });
  const line = { itemId: 'paneer-roll', categoryId: 'snacks', categoryName: 'Snacks', name: 'Paneer roll', nameHi: '', diet: 'veg', size: '', paise: PRICE, quantity: 1, note: '' };
  const sold = { kind: 'order', secret, ref: `KTP-${n}`, at, service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: PRICE, told: true };
  const money = { kind: 'payment', key: randomUUID(), ref: `KTQ-${n}`, at, orders: [{ secret }], seenTotalPaise: PRICE, discount: null, payments: [{ method: 'cash', paise: PRICE }], told: true };
  const replies = [...(await Promise.all(HOSTS.map((host) => send(host, sold)))), ...(await Promise.all(HOSTS.map((host) => send(host, money))))];
  return replies.map(({ status, text }) => (status === 200 ? 200 : `${status} ${text.slice(0, 120)}`));
};
const spread = () => { const sorted = times.splice(0).sort((a, b) => a - b); return { calls: sorted.length, middle: Math.round(sorted[sorted.length >> 1]), slowest: Math.round(sorted.at(-1)) }; };
async function round(first) {
  let portions = 0;
  for (let i = 0; i < 25; i += 5) portions += (await Promise.all([0, 1, 2, 3, 4].map(async (story) => STORIES[story](await order(HOSTS[(i + story) % 2], ((i + story + first) % 12) + 1))))).reduce((a, b) => a + b, 0);
  return portions;
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 3_000));

for (const host of HOSTS) { await beat(host); await page(host); }
times.splice(0);
let left = 50_000;

// 1. Everything twice, with Stock opened and the clean-up running all the while.
let running = true;
let sweeps = 0;
const sweeping = (async () => {
  while (running) {
    const ran = await new Promise((resolve) => { const child = spawn(process.execPath, [process.env.SWEEP], { env: { ...process.env, NETLIFY_DB_URL: process.env.PG, NETLIFY_DB_DRIVER: 'server' } }); let out = ''; child.stdout.on('data', (d) => (out += d)); child.on('close', () => resolve(out)); });
    if (ran.includes('SWEEP OK')) sweeps += 1;
  }
})();
const opening = HOSTS.map(async (host) => { let seen = 0; while (running) if ((await page(host)).status === 200) seen += 1; return seen; });
const portions = await round(0);
const sent = await Promise.all(Array.from({ length: 10 }, (_, n) => offlineSale(n + 1)));
running = false;
await sweeping;
const opened = await Promise.all(opening);
await quiet();
check('10 sales from a cut, each sent to both servers at once, are all taken', sent.flat().every((status) => status === 200), sent.flat().filter((status) => status !== 200).slice(0, 3));
left -= (portions + 10) * 100;
check(`25 orders and 10 sales, all sent twice: ${left} g left (30 + 10 portions)`, left === 46_000 && (await level()) === left, await level());
const held = await sql(`SELECT line_id, sum(portions)::int AS held FROM stock_movements WHERE kind = 'made' GROUP BY order_id, line_id`);
check('no line holds more than it was ordered for, or less than nothing', held.every(({ held: n }) => n === 0 || n === 1 || n === 2), held.filter(({ held: n }) => n < 0 || n > 2));
check(`it ran against ${sweeps} clean-ups and ${opened.join(' + ')} openings of Stock`, sweeps > 0 && opened.every((n) => n > 0));
const bills = await sql(`SELECT count(*)::int AS n FROM bills WHERE business_day = $1 AND created_at > $2`, [day, new Date(now().getTime() - 600_000)]);
check('one bill for each of the 15 orders and 10 sales that were paid', bills[0].n === 25, bills[0].n);
console.log('      busy', spread());

// 2. An ordinary round, to compare with; then the same with stock held up by something that hangs.
left -= (await round(3)) * 100;
const usual = spread();
await quiet();
check('an ordinary round is right', (await level()) === left, await level());
for (const [name, hold] of [
  ['another machine hangs while it holds this restaurant’s stock', `SELECT pg_advisory_xact_lock(hashtextextended('stock/r1', 0))`],
  ['stock’s tables are locked', 'LOCK TABLE stock_movements, stock_levels IN ACCESS EXCLUSIVE MODE'],
]) {
  const holder = new Client({ connectionString: process.env.PG });
  await holder.connect();
  await holder.query('BEGIN');
  await holder.query(hold);
  left -= (await round(6)) * 100; // 30 portions
  const stuck = spread();
  const { rows } = await holder.query(`SELECT level FROM stock_levels WHERE restaurant_id = 'r1'`);
  check('(stock really was held up)', Number(rows[0].level) === left + 1_000 * 3, rows);
  await holder.query('ROLLBACK');
  await holder.end();
  console.log('      usual', usual, 'held up', stuck);
  check(`orders are as fast as ever while ${name}`, stuck.middle <= usual.middle * 2 + 30 && stuck.slowest <= Math.max(1_000, usual.slowest * 2), stuck);
  await new Promise((resolve) => setTimeout(resolve, 9_000));
  const { text } = await page(HOSTS[0]);
  check(`and opening Stock afterwards catches up: ${left} g`, (await level()) === left && text.replaceAll('\u00a0', ' ').includes(`${(left / 1000).toLocaleString('en-IN')} kg`), await level());
}
await db.end();
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
