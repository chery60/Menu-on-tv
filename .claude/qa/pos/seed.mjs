// Six weeks of made-up sales in DATA_DIR on top of the offline checks' café, ending at 3 pm on Friday 1 January 2027, and
// expected.json: what the pages must say, added up here from the same rows and never with the app's code.
// `quiet` as the argument: a restaurant that opened today, with no bills.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const D = process.env.DATA_DIR;
const isQuiet = process.argv[2] === 'quiet';
execFileSync(process.execPath, [fileURLToPath(new URL('../offline/seed.mjs', import.meta.url))], { env: process.env });
const read = (name) => JSON.parse(readFileSync(`${D}${name}.json`, 'utf8'));
const write = (name, value) => writeFileSync(`${D}${name}.json`, JSON.stringify(value));
const h = (text) => createHash('sha256').update(text).digest('hex');
const at = (day, time) => new Date(`${day}T${time}:00+05:30`).toISOString();
const next = (day, by = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);

const LONG = 'Paneer tikka roll with mint chutney, extra cheese and pickled onions';
const menus = read('menus');
menus.menus.r1.categories.flatMap((category) => category.items).find((item) => item.id === 'paneer-roll').name = LONG;
menus.menus.r1.categories.flatMap((category) => category.items).forEach((item) => Object.assign(item, { soldOutOn: null, photo: null }));
write('menus', menus);
const dish = Object.fromEntries(menus.menus.r1.categories.flatMap((category) => category.items.map((item) => [item.id, { item, category }])));
dish['masala-chai'].item.name = 'मसाला चाय, Masala chai';
write('menus', menus);

const orders = [], bills = [], payments = [];
const numbers = {};
const linesOf = (list) => list.map(([id, quantity, size = '']) => {
  const { item, category } = dish[id];
  return { itemId: id, categoryId: category.id, categoryName: category.name, name: item.name, size, quantity, paise: (item.prices.find((price) => price.label === size) ?? item.prices[0]).paise };
});
const total = (lines) => lines.reduce((sum, line) => sum + line.paise * line.quantity, 0);
function order(day, time, source, lines, more = {}) {
  const number = (numbers[day] = (numbers[day] ?? 0) + 1);
  const id = `${day}-${number}`;
  const clock = Number(time.slice(0, 2)) < 4 ? next(day) : day;
  const placedAt = at(clock, time);
  const table = source === 'table' ? { id: 't4', name: 'Table 4' } : null;
  const made = { id, restaurantId: 'r1', source, sourceId: source === 'table' ? 't4' : source === 'kiosk' ? 'x1' : 'rec', service: table ? 'dine-in' : 'takeaway', table, businessDay: day, number, pickupName: '',
    lines: lines.map((line, index) => ({ ...line, id: `${id}:${index + 1}`, nameHi: '', diet: 'veg', note: '', state: 'done', startedAt: placedAt, doneAt: placedAt })),
    totalPaise: total(lines), state: 'completed', reason: null, payFirst: false, paidAt: null, refundedAt: null, test: false, placedAt, queuedAt: placedAt, readyAt: placedAt, endedAt: placedAt, updatedAt: placedAt, ...more };
  orders.push({ secretHash: h(id), push: null, order: made });
  return made;
}
function bill(made, ways, { off = 0, old = false, reached } = {}) {
  const [first] = made;
  const id = `bill-${bills.length + 1}`;
  const subtotal = made.reduce((sum, one) => sum + one.totalPaise, 0);
  const share = (one) => one.totalPaise - (one === made.at(-1) ? off : 0);
  const lines = made.flatMap((one) => one.lines).map(({ itemId, categoryId, categoryName, name, size, quantity, paise }) => ({ name, size, quantity, paise, ...(old ? {} : { itemId, categoryId, categoryName }) }));
  bills.push({ key: id, bill: { id, restaurantId: 'r1', number: bills.length + 1, businessDay: first.businessDay, createdAt: first.placedAt, restaurant: { name: 'Masala Mornings', address: '', phone: '', footer: '' }, table: first.table?.name ?? null, orderNumbers: made.map((one) => one.number),
    ...(old ? {} : { orders: made.map((one) => ({ number: one.number, source: one.source, placedAt: one.placedAt, paidPaise: share(one) })) }), lines, subtotalPaise: subtotal, discount: off ? { paise: off, percent: null, reason: 'For Meera, a regular' } : null, totalPaise: subtotal - off, ...(reached ? { slip: `QAA-${bills.length + 1}`, receivedAt: reached } : {}) } });
  for (const one of made) Object.assign(one, { paidAt: first.placedAt, payment: { billId: id, billedPaise: one.totalPaise, paidPaise: share(one), refundedPaise: 0 } });
  let left = subtotal - off;
  ways.forEach((method, index) => {
    const paise = index === ways.length - 1 ? left : Math.floor(left / 200) * 100;
    left -= paise;
    payments.push({ id: `${id}:${method}`, restaurantId: 'r1', billId: id, kind: 'payment', method, paise, businessDay: first.businessDay, key: `${id}:${method}`, at: first.placedAt });
  });
  return id;
}
const refund = (billId, day, time, method, paise) => payments.push({ id: `${billId}:back`, restaurantId: 'r1', billId, kind: 'refund', method, paise, businessDay: day, key: `${billId}:back`, at: at(day, time) });

if (!isQuiet) {
  const TIMES = ['09:10', '10:40', '13:05', '13:35', '13:50', '17:20', '20:15', '21:40'];
  const SETS = [[['masala-chai', 3], ['samosa', 2]], [['paneer-roll', 2]], [['noodles', 2, 'Full'], ['cold-coffee', 1]], [['noodles', 1, 'Half'], ['vada-pav', 4]], [['chicken-roll', 2], ['masala-chai', 2]], [['bhel', 2], ['filter-coffee', 2]], [['paneer-roll', 3], ['lava-cake', 1]], [['samosa', 6], ['adrak-chai', 4]]];
  const FROM = ['table', 'counter', 'reception', 'kiosk'];
  const WAYS = [['upi'], ['cash'], ['card'], ['cash', 'upi']];
  let step = 0;
  for (let day = '2026-11-20'; day <= '2027-01-01'; day = next(day)) {
    // Nothing at all on the 22nd, and only money given back on the 29th.
    if (day === '2026-12-22' || day === '2026-12-29') continue;
    const count = day === '2027-01-01' ? 5 : 3 + (Date.parse(day) / 86_400_000) % 6;
    for (let index = 0; index < count; index += 1) {
      step += 1;
      const time = day === '2027-01-01' ? TIMES[index] : TIMES[(index * 3 + step) % TIMES.length];
      const made = [order(day, time, FROM[step % 4], linesOf(SETS[(step * 5 + index) % SETS.length]))];
      if (step % 9 === 0 && made[0].source === 'table') made.push(order(day, time, 'counter', linesOf([['masala-chai', 1]])));
      const id = bill(made, WAYS[(step * 3) % 4], { off: step % 7 === 0 ? 2_000 : 0, old: day < '2026-12-10', ...(day === '2026-12-30' && index < 2 ? { reached: at('2026-12-31', '11:00') } : {}) });
      if (day === '2026-12-28' && index === 0) refund(id, '2026-12-29', '12:00', 'cash', 12_000);
    }
  }
  // Half past midnight on New Year's Eve: still Thursday.
  bill([order('2026-12-31', '00:30', 'counter', linesOf([['lava-cake', 2]]))], ['cash']);
  order('2026-12-31', '18:00', 'table', linesOf([['bhel', 1]]));
  order('2026-12-31', '18:30', 'counter', linesOf([['samosa', 1]]), { state: 'cancelled', reason: 'The guest left before it was made.' });
  const closed = order('2026-12-31', '19:00', 'table', linesOf([['vada-pav', 1]]), { state: 'closed', readyAt: null, endedAt: at('2027-01-01', '01:00') });
  closed.lines.forEach((line) => Object.assign(line, { state: 'waiting', startedAt: null, doneAt: null }));
  // Pay first, never paid: closed after 15 minutes, with the reason the clock gives.
  order('2026-12-31', '19:20', 'reception', linesOf([['samosa', 1]]), { state: 'closed', reason: 'It wasn’t paid for in time.', payFirst: true, readyAt: null, endedAt: at('2026-12-31', '19:35') }).lines.forEach((line) => Object.assign(line, { state: 'waiting', startedAt: null, doneAt: null }));
  order('2026-12-31', '19:30', 'reception', linesOf([['samosa', 1]]), { test: true });
  order('2027-01-01', '14:40', 'counter', linesOf([['samosa', 1]]), { state: 'placed', readyAt: null, endedAt: null }).lines.forEach((line) => Object.assign(line, { state: 'waiting', startedAt: null, doneAt: null }));
}
// Orders are deleted after 30 days: the bills stay.
write('orders', { version: 1, orders: orders.filter(({ order: one }) => one.placedAt > at('2026-12-02', '15:00')), checkIns: {}, bills, payments });

/** What a period must come to, in paise. `until`: only what happened before this moment. */
function sums(from, to, until = '9999') {
  const inside = (entry, when) => entry.businessDay >= from && entry.businessDay <= to && when <= until;
  const mine = bills.map((entry) => entry.bill).filter((entry) => inside(entry, entry.createdAt));
  const moved = payments.filter((entry) => inside(entry, entry.at));
  const add = (list, value) => list.reduce((sum, entry) => sum + value(entry), 0);
  const back = add(moved.filter((entry) => entry.kind === 'refund'), (entry) => entry.paise);
  const way = (method) => add(moved.filter((entry) => entry.method === method), (entry) => (entry.kind === 'refund' ? -entry.paise : entry.paise));
  const dishes = {};
  for (const line of mine.flatMap((entry) => entry.lines)) dishes[line.name] = (dishes[line.name] ?? 0) + line.paise * line.quantity;
  const places = {};
  for (const entry of mine) for (const one of entry.orders ?? [{ source: 'none', paidPaise: entry.totalPaise }]) places[one.source] = (places[one.source] ?? 0) + one.paidPaise;
  const billed = add(mine, (entry) => entry.totalPaise);
  return { dishes: add(mine, (entry) => entry.subtotalPaise), off: add(mine, (entry) => entry.discount?.paise ?? 0), billed, back, kept: billed - back, bills: mine.length, cash: way('cash'), upi: way('upi'), card: way('card'), top: Object.entries(dishes).sort((a, b) => b[1] - a[1]), places, late: mine.filter((entry) => entry.receivedAt).length };
}
const NOW = at('2027-01-01', '15:00'), AGO = at('2026-12-25', '15:00'), MONTH_AGO = at('2026-12-01', '15:00');
write('expected', {
  today: sums('2027-01-01', '2027-01-01', NOW), lastFriday: sums('2026-12-25', '2026-12-25', AGO),
  thursday: sums('2026-12-31', '2026-12-31'), refundDay: sums('2026-12-29', '2026-12-29'), lateDay: sums('2026-12-30', '2026-12-30'),
  week: sums('2026-12-28', '2027-01-03', NOW), weekBefore: sums('2026-12-21', '2026-12-27', AGO), lastWeek: sums('2026-12-21', '2026-12-27'),
  december: sums('2026-12-01', '2026-12-31'), november: sums('2026-11-01', '2026-11-30'), monthBefore: sums('2026-12-01', '2026-12-31', MONTH_AGO),
  pastThursday: orders.map((entry) => entry.order).filter((one) => one.businessDay === '2026-12-31' && one.state === 'completed' && !one.test).reduce(({ count, paise }, one) => ({ count: count + 1, paise: paise + one.totalPaise }), { count: 0, paise: 0 }),
});
