// Sales and Past orders when things are odd: an old order closed though paid, storage down and back, ordering turned off. Needs a server of its own (BASE) on a fresh seed (DATA_DIR), which it changes.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { check, done, launch, person } from './look.mjs';
const D = process.env.DATA_DIR;
const file = JSON.parse(readFileSync(D + 'orders.json', 'utf8'));
// As the version before left it: paid, never started, closed at 6 hours.
const paid = file.orders.find(({ order }) => order.id === '2026-12-31-4').order;
Object.assign(paid, { state: 'closed', reason: null, readyAt: null });
writeFileSync(D + 'orders.json', JSON.stringify(file));
const ordering = JSON.parse(readFileSync(D + 'ordering.json', 'utf8'));
const b = await launch(); const o = await person(b, 'o'); const s = await person(b, 's');
await o.open('/studio/orders/past?on=2026-12-31');
const day = await o.text(); check('an old order closed though paid isn’t called not paid', !/not paid\. Open the bill/.test(day), day.slice(day.indexOf('Not made.')));
await o.shot('past-closed-but-paid');
copyFileSync(D + 'orders.json', D + 'orders.good');
writeFileSync(D + 'orders.json', '{ torn');
for (const p of ['/studio/sales', '/studio/sales?by=month&on=2026-12-15', '/studio/orders/past', '/studio/orders/past?on=2026-12-31']) {
  const status = await o.open(p); const t = await o.text(); const all = await o.page.evaluate(() => document.body.innerText);
  check('storage down, ' + p + ': says so, no figure, tabs there', /Try again/.test(t) && !/₹\d/.test(t) && /Menu/.test(all), [status, t]);
  console.log('NOTE ', status, t);
}
await o.open('/studio/sales'); await o.shot('sales-error-375');
copyFileSync(D + 'orders.good', D + 'orders.json');
await o.tap('Try again'); await new Promise((r) => setTimeout(r, 1500));
check('Try again brings the page back', (await o.text()).includes('Kept so far ₹1,350'), await o.text());
ordering.restaurants.r1.mode = 'off'; writeFileSync(D + 'ordering.json', JSON.stringify(ordering));
for (const [who, name] of [[o, 'owner'], [s, 'staff']]) { await who.open('/studio/orders'); console.log('NOTE  ordering off,', name, await who.page.evaluate(() => [...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')))); }
await o.open('/studio/sales'); check('Sales still opens with ordering off', (await o.text()).includes('Kept so far ₹1,350'));
await o.open('/studio'); console.log('NOTE  Today, ordering off:', await o.page.evaluate(() => document.querySelectorAll('main a[href*="/studio/sales"]').length), 'links to Sales');
await done(b);
