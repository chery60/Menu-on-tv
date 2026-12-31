// Stock's odd cases after stock.mjs, on the café's files: a size that was renamed (check 17), ordering turned off, and stock's
// own storage broken under a running server, while an order goes through (check 12). Needs DATA_DIR, which it changes.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, mkdirSync, rmdirSync, writeFileSync } from 'node:fs';
import { BASE, check, done, launch, person } from './look.mjs';
const D = process.env.DATA_DIR;
const edit = (name, change) => { const file = JSON.parse(readFileSync(`${D}${name}.json`, 'utf8')); change(file); writeFileSync(`${D}${name}.json`, JSON.stringify(file)); };
const browser = await launch();
const owner = await person(browser, 'o', 360, 740);
const staff = await person(browser, 's', 360, 740);
const says = async (who, name, ...wanted) => { const text = await who.text(); const missing = wanted.filter((one) => (one instanceof RegExp ? !one.test(text) : !text.includes(one))); check(name, missing.length === 0, `missing ${missing.map(String)} in: ${text.slice(0, 500)}`); };

/* A renamed size */
await owner.open('/studio/stock');
await owner.tap('Potato');
await owner.tap('Change dishes and amounts');
await owner.tap('Masala noodles , Half').catch(() => owner.tap('Masala noodles, Half'));
await owner.tap('Save');
const dishPage = '/studio/stock/dish/noodles';
await owner.open(dishPage);
await says(owner, 'Half has its recipe', /Half\..*Potato/);
edit('menus', ({ menus }) => { menus.r1.categories.flatMap((c) => c.items).find((item) => item.id === 'noodles').prices[0].label = 'Small'; });
await owner.open('/studio/stock');
await owner.shot('stock-lost-list');
await owner.open(dishPage);
await says(owner, 'After Half is renamed Small, the owner is asked', 'This was for Half.', 'Small');
await owner.shot('stock-lost');
const { small, sideways } = await owner.fit();
check('and it fits a 360px phone', sideways <= 0 && small.length === 0, small);
await owner.tap('Use it for Small');
await owner.open(dishPage);
await says(owner, 'One tap gives Small what Half had', /Small\./);
check('and nobody is asked again', !(await owner.text()).includes('This was for'));

/* Ordering off */
for (const [mode, shows] of [['off', false], ['on', true]]) {
  edit('ordering', ({ restaurants }) => { restaurants.r1.mode = mode; });
  await owner.open('/studio/menu');
  const link = await owner.page.evaluate(() => [...document.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/studio/stock'));
  await owner.open('/studio');
  check(`with ordering ${mode}, Menu ${shows ? 'has' : 'hasn’t'} its Stock link and Today ${shows ? 'may' : 'doesn’t'} warn`, link === shows && (shows || !(await owner.text()).includes('Running low')), link);
}

/* Stock's storage broken */
const files = ['stock', 'stock_levels'].map((name) => `${D}${name}.json`);
for (const file of files) { renameSync(file, `${file}.kept`); mkdirSync(file); }
await owner.open('/studio');
await says(owner, 'With stock’s storage broken Today opens', 'Right now.');
await owner.open('/studio/stock');
await says(owner, 'Stock says so and offers another try', /couldn't read your stock/, /try again/i);
await owner.shot('stock-down');
await owner.open('/studio/menu');
await says(owner, 'the menu opens', 'dishes in');
await owner.open('/studio/orders');
await says(owner, 'and Orders', 'Orders');
const link = createHash('sha256').update('t6').digest('hex').slice(0, 22);
const post = (path, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const KITCHEN = `/api/kitchen/${'kitchen'.padEnd(43, 'x')}`;
const placed = await post(`/api/t/${link}/orders`, { secret: randomBytes(32).toString('base64url'), service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: 'paneer-roll', size: '', quantity: 5, note: '' }], seenTotalPaise: 70_000 });
const board = await fetch(`${BASE}${KITCHEN}/board`).then((r) => r.json());
const ticket = board.data.tickets.find((one) => one.number === placed.data?.number);
const paid = await post(`${KITCHEN}/moves`, { type: 'paid', orderId: ticket?.orderId, amountPaise: 70_000, method: 'cash', key: 'odd-1' });
check('an order is placed and paid as usual', placed.status === 201 && paid.status === 200, [placed, paid.status]);
for (const file of files) { rmdirSync(file); renameSync(`${file}.kept`, file); }
await staff.open('/studio/stock');
await says(staff, 'Once it is back, opening Stock takes those 5 rolls: 4 kg is 3.5 kg', /Paneer.*3\.5 kg/);
await done(browser);
