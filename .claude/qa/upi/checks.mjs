// MT-93: what is drawn and what a cashier and a guest meet, from docs/prd/mt-93-owners-upi.md. Every code is read back from pixels, never from the page's text.
// How to run it: README.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { begin, change, Device, end, kitchenTap, line, later, LINE, MINUTE, passed, picturesTo, plain, release, recorded, sleep, stage, Stopped, until } from '../offline/stage.mjs';

const WORK = join(process.env.QA_WORK, '/');
const sharp = createRequire(join(process.env.APP_DIR, 'package.json'))('sharp');
const UPI = { id: 'chaipoint.9@okbank', name: 'Chai & मसाला Point' };
const LONG = { id: `${'chaipoint-indiranagar.'.repeat(2)}bengaluru@okhdfcbank`, name: 'श्री मसाला चाय और नाश्ता घर, इंदिरानगर बेंगलुरु शाखा दो'.slice(0, 60) };
const PRICE = { 'Cold coffee': 120, 'Bun maska': 40, 'Bhel puri': 60, 'Vada pav': 45, 'Masala chai': 30 };
/** ₹340. */
const LUNCH = [['Cold coffee', 2], ['Bun maska', 1], ['Bhel puri', 1]];
const IDS = { 'Cold coffee': 'cold-coffee', 'Bun maska': 'bun-maska', 'Bhel puri': 'bhel', 'Vada pav': 'vada-pav', 'Masala chai': 'masala-chai' };

let wrong = [], notes = [];
const same = (what, got, wanted) => JSON.stringify(got) === JSON.stringify(wanted) || wrong.push(`${what}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);
const yes = (what, got) => got || wrong.push(`${what}: it isn't so`);
const note = (text) => notes.push(text);

// ---- reading codes -------------------------------------------------------------------------------------------------
let taken = 0;
const decode = (path) => JSON.parse(execFileSync(`${WORK}decode`, [path]).toString())[0].codes ?? [];
const fields = (text) => Object.fromEntries(text.slice('upi://pay?'.length).split('&').map((pair) => pair.split('=').map(decodeURIComponent)));
/** What a phone held up to this screen reads. Null when it reads nothing. */
async function scan(d, name) {
  taken += 1;
  const path = `${WORK}shots/${current}/scan-${String(taken).padStart(2, '0')}-${name}.png`;
  await d.page.screenshot({ path });
  const codes = decode(path);
  if (codes.length > 1) wrong.push(`${name}: ${codes.length} codes on one screen`);
  return codes[0] ? { ...fields(codes[0].text), raw: codes[0].text, width: codes[0].width } : null;
}
const amountOf = async (d, name) => (await scan(d, name))?.am ?? null;

// ---- the café ------------------------------------------------------------------------------------------------------
const withUpi = (upi, more = {}) => change('ordering', (all) => ({ ...all, restaurants: { ...all.restaurants, r1: { ...all.restaurants.r1, ...more, ...(upi ? { upi } : {}) } } }));
const J = async (path, body) => {
  const reply = await fetch(LINE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', origin: LINE }, body: JSON.stringify(body) } : {});
  const json = await reply.json();
  if (!json.success) throw new Stopped(`${path.replace(/[\w-]{22,}/g, '…')} ${reply.status} ${JSON.stringify(json).slice(0, 200)}`);
  return json.data;
};
const board = async () => (await Promise.all(['kitchen', 'drinks'].map((id) => J(`/api/kitchen/${id.padEnd(43, 'x')}/board`)))).flatMap((entry) => [...entry.tickets, ...(entry.awaitingPayment ?? [])]);
const linkOf = (id) => createHash('sha256').update(id).digest('hex').slice(0, 22);
let secrets = 0;
async function guestOrders(where, dishes, total = dishes.reduce((sum, [name, count]) => sum + PRICE[name] * count, 0)) {
  await board();
  const secret = `guest${(secrets += 1)}`.padEnd(42, 'q') + 'A';
  const { number } = await J(`/api/t/${linkOf(where)}/orders`, { secret, service: where === 'rec' ? 'takeaway' : 'dine-in', tableId: null, pickupName: '', lines: dishes.map(([name, quantity]) => ({ itemId: IDS[name], size: '', quantity, note: '' })), seenTotalPaise: total * 100 });
  return { secret, number, id: (await board()).find((ticket) => ticket.number === number)?.orderId };
}
const linesOf = async (number) => (await board()).filter((ticket) => ticket.number === number).flatMap((ticket) => (ticket.lines ?? []).map((entry) => ({ ...entry, display: ticket.station === 'Drinks' ? 'drinks' : 'kitchen' })));
async function each(number, type) {
  const lines = await linesOf(number);
  for (const display of ['kitchen', 'drinks']) {
    const lineIds = lines.filter((entry) => entry.display === display).map((entry) => entry.id);
    if (lineIds.length > 0) await kitchenTap({ type, lineIds }, display);
  }
}
const openSheet = async (d, number) => {
  await d.go('/studio/orders');
  await d.tap([`Take payment for order ${number}`, 'Take payment'], { near: `Order ${number}` }).catch(() => d.tap([`Take payment for order ${number}`]));
};
/** Where a button of the open sheet is on the screen. */
const box = (d, words) =>
  d.page.evaluate((name) => {
    const sheet = [...document.querySelectorAll('dialog[open]')].at(-1);
    const found = [...(sheet?.querySelectorAll('button') ?? [])].find((e) => e.getClientRects().length > 0 && e.innerText.trim().startsWith(name));
    const r = found?.getBoundingClientRect();
    return r ? { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } : null;
  }, words);
/** Brings the code into view as staff would, by its button or by scrolling, and says when that was needed. */
async function bring(d, what) {
  const inView = () =>
    d.page.evaluate(() => {
      const r = [...document.querySelectorAll('dialog[open] svg[role=img]')].at(-1)?.getBoundingClientRect();
      return Boolean(r) && r.top >= 0 && r.bottom <= innerHeight;
    });
  if (await inView()) return;
  const show = await d.find(['Show the QR code'], { ms: 400 });
  note(`${what}: the code was out of view; ${show ? 'Show the QR code is there' : 'staff must scroll'}`);
  if (show) await show.click();
  else await d.page.evaluate(() => [...document.querySelectorAll('dialog[open] svg[role=img]')].at(-1)?.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await sleep(400);
}
const tapInPlace = async (d, words) => {
  const element = await d.find([words], { exact: true });
  if (!element) throw new Stopped(`No ${words} in the sheet: ${await d.buttons()}`);
  await element.click();
  await sleep(500);
};
/** Save on the UPI card: the setup has a Save for each part. */
const save = async (d) => {
  await d.page.evaluate(() => document.querySelector('#upi-id').form.querySelector('button[type=submit]').click());
  await sleep(900);
};
/** Words that would say or hint that we saw the money. */
const CLAIMS = /payment (received|successful|confirmed|verified|complete)|we (received|got) (it|your|the) (money|payment)|successfully paid|verified|transaction/i;
/** Staff add a dish on another device. */
async function addDish(order, name) {
  const staff = await Device.open('captain', { who: 's' });
  await staff.go(`/studio/orders/new?order=${order.id}`, 1_500);
  await staff.dish(name);
  await staff.tap(['Save the order']);
  await sleep(600);
  await staff.shot('added');
  await staff.close();
}
const phone = (name, more = {}) => Device.open(name, { width: 360, height: 640, ...more });
const lastBill = async (count = 1) => (await until(async () => recorded(), (now) => now.bills.length >= count, 10_000));

/** The old code goes from the open sheet within about 10 seconds, no other takes its place without a word, and it says the new total. Timed in the page: reading a picture takes a while. */
async function gone(d, what, old, total) {
  const wait = await d.page.evaluate(async () => {
    const codes = () => document.querySelectorAll('dialog[open] svg[role=img]');
    const [first] = codes();
    const label = first?.getAttribute('aria-label');
    const at = performance.now();
    while (performance.now() - at < 13_000 && codes()[0]?.getAttribute('aria-label') === label) await new Promise((done) => setTimeout(done, 50));
    return codes()[0]?.getAttribute('aria-label') === label ? null : (performance.now() - at) / 1_000;
  });
  const left = await amountOf(d, `after-${what.replaceAll(' ', '-')}`);
  if (wait === null) return void wrong.push(`${what}: the open sheet still asks for ${left} after 13 s, before it was ${old}`);
  same(`${what}: no other code without a word`, [left, await d.page.evaluate(() => document.querySelectorAll('dialog[open] svg[role=img]').length)], [null, 0]);
  const words = await d.page.evaluate(() => [...document.querySelectorAll('dialog[open]')].at(-1)?.innerText ?? '').then(plain);
  note(`${what}: ${old} went ${wait.toFixed(1)} s later. It says: ${words.match(/[^.₹]*(changed|isn't|aren't|moved|another order|was )[^]{0,60}/)?.[0] ?? words.slice(-200)}`);
  if (total) yes(`${what}: it says ${total}. It says: ${words.slice(-300)}`, words.includes(total));
}
/** "Show what changed", then the new code. */
async function shows(d, what, wanted) {
  const show = await d.find(['Show what changed'], { ms: 1_500 });
  if (show) await d.press(show);
  else note(`${what}: there was no Show what changed`);
  const came = await until(() => d.page.evaluate(() => document.querySelectorAll('dialog[open] svg[role=img]').length > 0), Boolean, 10_000);
  if (!came) return void wrong.push(`${what}: no new code within 10 s`);
  await sleep(400);
  await bring(d, what);
  same(`${what}: the new code`, await amountOf(d, 'new'), wanted);
}

// ---- the checks ----------------------------------------------------------------------------------------------------
const CHECKS = {
  async setup() {
    const d = await phone('owner');
    await d.go('/studio/orders/setup', 2_000);
    const text = await d.text();
    yes('it says where to find the ID', text.includes('Copy it from the UPI QR on your counter or your UPI business app. Guests will see it, so don\'t use a personal one.'));
    same('the name is filled in', await d.page.$eval('#upi-name', (e) => e.value), JSON.parse(readFileSync(`${WORK}d/accounts.json`)).restaurants[0].name);
    await d.type('UPI ID', 'name@gmail.com');
    await save(d);
    yes('an email address is refused with the PRD\'s words', await d.sees("That's an email address. A UPI ID looks like name@bank."));
    await d.type('UPI ID', 'name');
    await save(d);
    yes('"name" is refused with a reason', await d.sees(/A UPI ID looks like name@bank/));
    same('no code before one is saved', await scan(d, 'refused'), null);
    await d.type('UPI ID', UPI.id);
    await d.type('Name guests see', UPI.name);
    await save(d);
    await d.sees('Scan this with your own phone.');
    await d.page.evaluate(() => document.querySelector('svg[aria-label^="QR code to check"]')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await sleep(400);
    const code = await scan(d, 'saved');
    same('the check code', code && [code.pa, code.pn, code.am ?? null, code.mode], [UPI.id, UPI.name, null, '01']);
    yes('it says what to do with it', (await d.text()).includes("Your UPI app shows whose account it is. You don't have to pay."));
    // What is typed and not saved isn't drawn.
    await d.type('UPI ID', 'other@ybl');
    await d.page.evaluate(() => document.querySelector('svg[aria-label^="QR code to check"]')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await sleep(300);
    same('the code stays what is saved', (await scan(d, 'typing'))?.pa, UPI.id);
    await d.tap(['Remove the UPI ID']);
    await d.tap(['Remove it']);
    await sleep(1_500);
    same('removed from storage', JSON.parse(readFileSync(`${WORK}d/ordering.json`)).restaurants.r1.upi ?? null, null);
    same('no code once it is removed', await scan(d, 'removed'), null);
    const staff = await phone('staff', { who: 's' });
    await withUpi(UPI);
    await staff.go('/studio/orders/setup', 2_000);
    same('staff are taken to Orders instead', new URL(staff.page.url()).pathname, '/studio/orders');
    same('and shown nothing about it', (await staff.text()).match(/okbank|UPI ID/)?.[0] ?? null, null);
    same('errors', [...d.errors, ...staff.errors], []);
  },

  async sheet() {
    await withUpi(UPI);
    const one = await guestOrders('rec', LUNCH);
    const d = await phone('cashier');
    await openSheet(d, one.number);
    same('no code before UPI is picked', await scan(d, 'before'), null);
    // Card has no code: Record is where it always was.
    await tapInPlace(d, 'Card');
    const before = await box(d, 'Record');
    await tapInPlace(d, 'UPI');
    const after = await box(d, 'Record');
    const code = await scan(d, 'upi');
    same('₹340', code && [code.pa, code.pn, code.am, code.cu, code.mode, code.tn], [UPI.id, UPI.name, '340.00', 'INR', '01', `Order ${one.number}`]);
    same('its reference is the number and the day', code?.tr, `${one.number}-20261230`);
    note(`Record at ${JSON.stringify(before)} for Card and ${JSON.stringify(after)} for UPI; the code is ${code?.width}px of 360`);
    yes('Record is in the same place once UPI is picked', before && after && Math.abs(before.top - after.top) <= 8 && before.left === after.left && before.width === after.width);
    yes('it says to check the owner\'s own app', (await d.text()).includes("Check your own UPI app or sound box, not the guest's screen, then record it."));
    await d.tap(['Give a discount']);
    await d.type('Percent off', '10');
    same('no code for a discount that isn\'t finished', await scan(d, 'no-reason'), null);
    await d.type("What it's for", 'Regular');
    await d.tap(['UPI'], { exact: true });
    await bring(d, '10% off');
    same('10% off', await amountOf(d, 'ten-percent'), '306.00');
    await d.type('Percent off', '7');
    await d.tap(['UPI'], { exact: true });
    await bring(d, '7% off');
    // A percentage of whole rupees comes to whole rupees, and so does the bill (MT-111).
    same('7% off', await amountOf(d, 'seven-percent'), '316.00');
    await d.tap(['₹'], { exact: true });
    await d.type('Rupees off', '33.33');
    await d.tap(['UPI'], { exact: true });
    await bring(d, '₹33.33 off');
    same('₹33.33 off', await amountOf(d, 'rupees'), '306.67');
    await d.tap(['%'], { exact: true });
    await d.type('Percent off', '10');
    await d.tap(['A mix'], { exact: true });
    await d.type('Cash', '100');
    for (const part of ['2', '20', '205.99']) {
      await d.type('UPI', part);
      same(`no code on the way, at ₹${part}`, await scan(d, `mix-${part}`), null);
    }
    await d.type('UPI', '206');
    note(`Record with the mix typed: ${JSON.stringify(await box(d, 'Record'))}`);
    await bring(d, 'a mix');
    const mix = await scan(d, 'mix');
    same('the UPI part of a mix', mix?.am, '206.00');
    yes('nothing says a payment was checked', !CLAIMS.test(await d.text()));
    await d.tap(['Record ₹306']);
    const { bills, payments } = await lastBill();
    same('the bill', [bills[0]?.totalPaise, payments.map((entry) => [entry.method, entry.paise])], [30_600, [['cash', 10_000], ['upi', 20_600]]]);
    await sleep(700);
    same('no code once it is recorded', await scan(d, 'paid'), null);
    await d.go(`/studio/bills/${bills[0]?.id}`);
    same('no code on the bill', await scan(d, 'bill'), null);
    yes('no UPI ID on the bill', !(await d.page.content()).includes('okbank'));
    same('errors', d.errors, []);
  },

  /** A combo and a happy hour, taken at the counter by UPI alone: what the code asks is what the bill has. */
  async deals() {
    await withUpi(UPI);
    // The café's combo, chai and samosa at ₹59, and a chai more.
    IDS.Samosa = 'samosa';
    const total = 59 + 30;
    const one = await guestOrders('rec', [['Masala chai', 2], ['Samosa', 1]], total);
    const d = await phone('cashier');
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    same('a combo', await amountOf(d, 'combo'), `${total}.00`);
    await d.tap(['Record ₹']);
    same('its bill', (await lastBill()).bills.at(-1)?.totalPaise, total * 100);
  },

  async happyhour() {
    await stage({ happyHour: { from: 13 * 60, to: 14 * 60 } });
    await withUpi(UPI);
    const one = await guestOrders('rec', [['Masala chai', 3], ['Bun maska', 1]], 70);
    const d = await phone('cashier');
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    same('happy hour chai at ₹10', await amountOf(d, 'happy'), '70.00');
    await later(70 * MINUTE);
    await d.go('/studio/orders');
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    same('it stays as sold after the hour', await amountOf(d, 'after'), '70.00');
  },

  async table() {
    await withUpi(UPI);
    const [a, b] = [await guestOrders('t4', LUNCH), await guestOrders('t4', [['Vada pav', 1]])];
    const d = await phone('cashier');
    await d.go('/studio/orders', 1_500);
    await d.tap(['Take payment'], { near: 'Table 4' });
    await tapInPlace(d, 'UPI');
    const code = await scan(d, 'both');
    same('one code for both', code && [code.am, code.tn, code.tr], ['385.00', `Table 4, orders ${a.number}, ${b.number}`, `${a.number}-20261230`]);
    // Leave the first out.
    await d.page.evaluate((name) => [...document.querySelectorAll('dialog[open] label')].find((e) => e.innerText.includes(name))?.click(), `Order ${a.number}`);
    await sleep(400);
    await d.tap(['UPI'], { exact: true });
    await bring(d, 'one left out');
    const left = await scan(d, 'one');
    same('only the one that is ticked', left && [left.am, left.tn, left.tr], ['45.00', `Order ${b.number}`, `${b.number}-20261230`]);
    await d.tap(['Record ₹45']);
    const { bills } = await lastBill();
    same('its bill', [bills[0]?.totalPaise, bills[0]?.orderNumbers], [4_500, [b.number]]);
  },

  /**
   * HQ's rule: a code on a screen never asks for an amount we know is old. Within about 10 seconds the open sheet takes it
   * away and says the new total, and "Show what changed" brings the new code.
   */
  async moving() {
    await withUpi(UPI);
    const one = await guestOrders('t5', LUNCH);
    await each(one.number, 'start');
    const [maska, bhel] = ['Bun maska', 'Bhel puri'].map((name) => ({ name }));
    for (const dish of [maska, bhel]) Object.assign(dish, (await linesOf(one.number)).find((entry) => entry.name === dish.name));
    const out = (dish) => kitchenTap({ type: 'unavailable', lineId: dish.id }, dish.display);
    const d = await phone('cashier');
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    same('at first', await amountOf(d, 'first'), '340.00');
    await out(maska);
    await gone(d, 'a dish ran out', '340.00', '₹300');
    await shows(d, 'a dish ran out', '300.00');
    await addDish(one, 'Vada pav');
    await gone(d, 'staff added a dish', '300.00', '₹345');
    await shows(d, 'staff added a dish', '345.00');
    await out(bhel);
    await sleep(1_500);
    await addDish(one, 'Vada pav');
    const quick = await d.page.evaluate(() => document.querySelectorAll('dialog[open] svg[role=img]').length);
    same('two changes in a row: the old code is gone', quick, 0);
    await shows(d, 'two changes in a row', '330.00');
    await d.tap(['Record ₹330']);
    same('and it is taken', (await lastBill()).bills[0]?.totalPaise, 33_000);
  },

  async movingtable() {
    await withUpi(UPI);
    const [a, b] = [await guestOrders('t4', LUNCH), await guestOrders('t4', [['Vada pav', 1]])];
    await each(a.number, 'start');
    const d = await phone('cashier');
    await d.go('/studio/orders', 1_500);
    await d.tap(['Take payment'], { near: 'Table 4' });
    await tapInPlace(d, 'UPI');
    same('both', await amountOf(d, 'both'), '385.00');
    const maska = (await linesOf(a.number)).find((entry) => entry.name === 'Bun maska');
    await kitchenTap({ type: 'unavailable', lineId: maska.id }, maska.display);
    await gone(d, 'one of two orders changed', '385.00', '₹345');
    await shows(d, 'one of two orders changed', '345.00');
    // Another device takes the money for one of them.
    await kitchenTap({ type: 'paid', orderId: b.id, amountPaise: 4_500, method: 'cash', key: 'k-other' });
    await gone(d, 'one of two was paid elsewhere', '345.00', null);
    await shows(d, 'one of two was paid elsewhere', '300.00');
    // A new round comes in.
    const next = await guestOrders('t4', [['Vada pav', 1]]);
    await gone(d, 'a new round', '300.00', null);
    yes('it says there is another order', await d.sees(`Table 4 has another order, ${next.number}.`, 500));
    await shows(d, 'a new round', '345.00');
    await kitchenTap({ type: 'cancel', orderId: a.id, reason: 'No gas' });
    await gone(d, 'one of two was cancelled', '345.00', null);
    await shows(d, 'one of two was cancelled', '45.00');
    await kitchenTap({ type: 'paid', orderId: next.id, amountPaise: 4_500, method: 'cash', key: 'k-last' });
    await gone(d, 'all of it was paid elsewhere', '45.00', null);
    same('no code is left', await scan(d, 'all-paid'), null);
  },

  /** As staff. */
  async movingmix() {
    await withUpi(UPI);
    const one = await guestOrders('t5', LUNCH);
    await each(one.number, 'start');
    const maska = (await linesOf(one.number)).find((entry) => entry.name === 'Bun maska');
    const d = await phone('cashier', { who: 's' });
    await openSheet(d, one.number);
    await d.tap(['A mix'], { exact: true });
    await d.type('Cash', '100');
    await d.type('UPI', '240');
    await bring(d, 'a mix');
    same('the UPI part', await amountOf(d, 'mix'), '240.00');
    await kitchenTap({ type: 'unavailable', lineId: maska.id }, maska.display);
    await gone(d, 'under a mix', '240.00', '₹300');
    const show = await d.find(['Show what changed'], { ms: 1_000 });
    if (show) await d.press(show);
    await sleep(900);
    same('no code while the mix is for the old total', await scan(d, 'mix-old'), null);
    await d.type('UPI', '200');
    await bring(d, 'the mix put right');
    same('the mix put right', await amountOf(d, 'mix-new'), '200.00');
    await d.tap(['Record ₹300']);
    same('is taken', (await lastBill()).payments.map((entry) => entry.paise).sort(), [10_000, 20_000]);
  },

  /** The code asked for at the very moment the total changes: a dish runs out just before, as, or after UPI is tapped. */
  async movingrace() {
    await withUpi(UPI);
    const d = await phone('cashier');
    // One that ran out is sold out from then on, so another each time.
    for (const [n, name] of ['Bun maska', 'Bhel puri', 'Vada pav', 'Masala chai'].entries()) {
      const one = await guestOrders('rec', [['Cold coffee', 2], [name, 1]]);
      await each(one.number, 'start');
      const dish = (await linesOf(one.number)).find((entry) => entry.name === name);
      await openSheet(d, one.number);
      await Promise.all([sleep(n * 100).then(() => kitchenTap({ type: 'unavailable', lineId: dish.id }, dish.display)), tapInPlace(d, 'UPI')]);
      await sleep(10_000);
      const late = await amountOf(d, `race-${n}`);
      yes(`changed ${n * 100} ms after UPI was tapped: 10 s later the screen asks for ${late}`, late === null || late === '240.00');
      note(`changed ${n * 100} ms after UPI was tapped: 10 s later ${late === null ? 'no code' : late}`);
      if (late === null) await shows(d, `race ${n}`, '240.00');
    }
  },

  /** One order, with 10% off, then cancelled while its code shows. */
  async movingoff() {
    await withUpi(UPI);
    const one = await guestOrders('t5', LUNCH);
    await each(one.number, 'start');
    const maska = (await linesOf(one.number)).find((entry) => entry.name === 'Bun maska');
    const d = await phone('cashier');
    await openSheet(d, one.number);
    await d.tap(['Give a discount']);
    await d.type('Percent off', '10');
    await d.type("What it's for", 'Regular');
    await tapInPlace(d, 'UPI');
    await bring(d, '10% off');
    same('10% off', await amountOf(d, 'first'), '306.00');
    await kitchenTap({ type: 'unavailable', lineId: maska.id }, maska.display);
    await gone(d, 'with a discount on', '306.00', '₹270');
    await shows(d, 'with a discount on', '270.00');
    await kitchenTap({ type: 'cancel', orderId: one.id, reason: 'No gas' });
    await gone(d, 'cancelled', '270.00', null);
    const show = await d.find(['Show what changed'], { ms: 1_500 });
    if (show) await d.press(show);
    await sleep(1_200);
    same('no code for a cancelled order', await scan(d, 'cancelled'), null);
    note(`cancelled, the sheet says: ${(await d.page.evaluate(() => [...document.querySelectorAll('dialog[open]')].at(-1)?.innerText ?? '').then(plain)).slice(0, 300)}`);
    yes('it says why', await d.sees(/cancelled|isn't to pay any more/));
    await d.shot('cancelled');
  },

  /** Needs the build where an order can move to another table (feature/sales-stock). */
  async movingaway() {
    await withUpi(UPI);
    const one = await guestOrders('t5', LUNCH);
    const other = await guestOrders('t5', [['Vada pav', 1]]);
    const d = await phone('cashier');
    await d.go('/studio/orders', 1_500);
    await d.tap(['Take payment'], { near: 'Table 5' });
    await tapInPlace(d, 'UPI');
    same('both of Table 5', await amountOf(d, 'first'), '385.00');
    const mover = await Device.open('captain', { who: 's', width: 1280, height: 900 });
    await mover.go('/studio/orders', 1_500);
    await mover.tap([`Change order ${other.number}`]);
    await mover.tap(['Move to another table']);
    await mover.tap([`Only order ${other.number}`]);
    await mover.tap(['Table 4']);
    await mover.tap(['Move order']);
    await gone(d, 'one of two moved away', '385.00', null);
    yes('it says it moved', await d.sees(/moved to Table 4|isn't to pay any more/));
    await shows(d, 'one of two moved away', '340.00');
    // Then the only one left goes too, so nothing at this table is to pay.
    await mover.go('/studio/orders', 1_500);
    await mover.tap([`Change order ${one.number}`]);
    await mover.tap(['Move to another table']);
    await mover.tap(['Table 3']);
    await mover.tap(['Move order']);
    await gone(d, 'the only one moved away', '340.00', null);
    const show = await d.find(['Show what changed'], { ms: 1_500 });
    if (show) await d.press(show);
    await sleep(2_500);
    same('no code for a table that owes nothing', await scan(d, 'all-moved'), null);
    note(`the sheet then says: ${(await d.page.evaluate(() => [...document.querySelectorAll('dialog[open]')].at(-1)?.innerText ?? '').then(plain)).slice(0, 200)}`);
    await d.shot('moved');
  },

  /** Enter in a mix shows the guest the code first; with less motion the line under the code is whole. */
  async keys() {
    await withUpi(UPI);
    const one = await guestOrders('rec', LUNCH);
    const d = await phone('cashier');
    await openSheet(d, one.number);
    await d.tap(['A mix'], { exact: true });
    await d.type('Cash', '100');
    await d.type('UPI', '240');
    yes('Show the QR code is offered', Boolean(await d.find(['Show the QR code'], { ms: 1_500 })));
    await d.page.keyboard.press('Enter');
    await sleep(700);
    same('Enter in the mix shows the code', await amountOf(d, 'enter'), '240.00');
    same('and records nothing', recorded().bills.length, 0);
    await d.page.keyboard.press('Enter');
    same('Enter again, on Record, takes it', (await lastBill()).bills.length, 1);
    const two = await guestOrders('rec', LUNCH);
    await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await openSheet(d, two.number);
    await tapInPlace(d, 'UPI');
    same('with less motion', await amountOf(d, 'less-motion'), '340.00');
    const [words, foot] = await d.page.evaluate(() => {
      const sheet = [...document.querySelectorAll('dialog[open]')].at(-1);
      const line = [...sheet.querySelectorAll('p')].find((e) => e.innerText.includes('sound box'));
      const record = [...sheet.querySelectorAll('button')].find((e) => e.innerText.startsWith('Record'));
      return [line.getBoundingClientRect().bottom, record.parentElement.getBoundingClientRect().top];
    });
    yes(`the line under the code is whole above Record (${Math.round(words)} of ${Math.round(foot)})`, words <= foot + 1);
    await d.shot('less-motion');
  },

  /** With no UPI ID and no TV switched on, the version before (PREVIOUS_DIR) and this one say and send the same. */
  async asbefore() {
    const [now, before] = [process.env.APP_DIR, process.env.PREVIOUS_DIR];
    const steady = (text) => text.replace(/\b\d+ (min|sec|hour)[a-z]*( ago)?|just now|\d+:\d\d ?[ap]m/gi, '#');
    const seen = [];
    try {
      const orders = [await guestOrders('t5', LUNCH), await guestOrders('rec', LUNCH), await guestOrders('t4', [['Vada pav', 1]])];
      await each(orders[0].number, 'start');
      await each(orders[1].number, 'done');
      const d = await phone('owner');
      for (const build of [before, now]) {
        await release(build);
        await board();
        const all = {};
        for (const [name, path] of [['orders', '/studio/orders'], ['setup', '/studio/orders/setup'], ['tvs', '/studio/screens'], ['bills', '/studio/bills'], ['kitchen', `/k/${'kitchen'.padEnd(43, 'x')}`], ['guest, cooking', `/o/${orders[0].secret}`], ['guest, ready', `/o/${orders[1].secret}`], ['guest, waiting', `/o/${orders[2].secret}`]]) {
          await d.go(path, 2_500);
          all[name] = steady(await d.text());
        }
        await openSheet(d, orders[0].number);
        for (const way of ['Cash', 'UPI', 'Card', 'A mix']) {
          await tapInPlace(d, way);
          all[`sheet, ${way}`] = steady(await d.page.evaluate(() => [...document.querySelectorAll('dialog[open]')].at(-1)?.innerText ?? '').then(plain));
          all[`Record, ${way}`] = JSON.stringify(await box(d, 'Record'));
        }
        await d.go(`/studio/bills/amount?orders=${orders[0].id}`, 1_500);
        all.amount = steady(await d.text());
        await d.shot(build === now ? 'now' : 'before');
        seen.push(all);
      }
    } finally {
      process.env.APP_DIR = now;
    }
    for (const [name, words] of Object.entries(seen[0])) {
      const mine = seen[1][name];
      if (mine === words) continue;
      const lines = (text) => text.split(/(?<=[.₹)]) |\n/).map((part) => part.trim());
      const [a, b] = [lines(words), lines(mine)];
      note(`${name}: gone ${JSON.stringify(a.filter((part) => !b.includes(part)))}, new ${JSON.stringify(b.filter((part) => !a.includes(part)))}`);
    }
  },

  /** The UPI ID and its name in nothing the server says, also when storage fails. With QA_DEV=1 it is the development server, which says far more. */
  async log() {
    const kept = `${WORK}server.log`;
    const start = readFileSync(kept, 'utf8').length;
    const slow = process.env.QA_DEV ? 12_000 : 2_000;
    const d = await phone('owner');
    // A development server makes each page when it is first asked for.
    for (const path of ['/studio/orders/setup', '/studio/orders', '/studio/bills', '/studio/orders/setup']) await d.go(path, slow);
    const typed = 'typed.name@gmail.com';
    await d.type('UPI ID', typed);
    await save(d);
    yes('refused', await d.sees("That's an email address.", 15_000));
    await d.type('UPI ID', UPI.id);
    await d.type('Name guests see', UPI.name);
    await save(d);
    yes('saved', await d.sees('Scan this with your own phone.', 15_000));
    const one = await guestOrders('t5', LUNCH);
    await each(one.number, 'start');
    const g = await phone('guest');
    await g.go(`/o/${one.secret}`, slow);
    yes('the guest has the link', await g.sees('Pay ₹340 by UPI', 20_000));
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    yes('the counter has the code', (await until(() => amountOf(d, 'log'), Boolean, 10_000)) === '340.00');
    await d.go(`/studio/bills/amount?orders=${one.id}`, slow);
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    await d.tap(['Record ₹340']);
    same('recorded', (await lastBill()).bills.length, 1);
    // The storage breaks while the owner saves and a guest looks.
    await d.go('/studio/orders/setup', slow);
    const file = `${WORK}d/ordering.json`;
    const good = readFileSync(file, 'utf8');
    writeFileSync(file, `${good.slice(0, 40)} broken ${good.slice(40)}`);
    await d.type('UPI ID', 'other.shop@okbank');
    await save(d);
    await sleep(2_000);
    for (const path of [`/o/${one.secret}`, `/api/t/${linkOf('t1')}/menu`]) await fetch(LINE + path).catch(() => undefined);
    await d.go('/studio/orders', 2_000);
    writeFileSync(file, good);
    await sleep(500);
    const said = readFileSync(kept, 'utf8').slice(start);
    for (const secret of ['okbank', 'chaipoint', 'other.shop', 'typed.name', 'upi:', 'upi%3A', 'मसाला Point', '%E0%A4%AE%E0%A4%B8']) same(`in the log: ${secret}`, said.split('\n').find((entry) => entry.includes(secret))?.slice(0, 200) ?? null, null);
    yes('the failure is in the log', /_failed|error/i.test(said));
    note(`${said.split('\n').length} lines searched`);
  },

  /** Run it with VERCEL=1 and SIGN_IN_CODES_ON_SCREEN=true set: a hosted site that shows sign-in codes. */
  async lock() {
    if (!process.env.SIGN_IN_CODES_ON_SCREEN) throw new Stopped('Set VERCEL=1 and SIGN_IN_CODES_ON_SCREEN=true for this one.');
    const kept = () => JSON.parse(readFileSync(`${WORK}d/ordering.json`)).restaurants.r1.upi ?? null;
    const d = await phone('owner');
    await d.go('/studio/orders/setup', 2_000);
    yes('setup says why', (await d.text()).includes('You can add a UPI ID once sign-in codes are sent to you instead of shown on the screen.'));
    same('there is no field for it', await d.page.$('#upi-id').then(Boolean), false);
    await d.shot('locked');
    await withUpi(UPI);
    await d.go('/studio/orders/setup', 2_000);
    same('nor for changing one', await d.page.$('#upi-id').then(Boolean), false);
    await d.tap(['Remove the UPI ID']);
    await d.tap(['Remove it']);
    await sleep(1_500);
    same('one can be removed', kept(), null);
  },

  /**
   * Ready numbers without their screens (MT-40): a TV plays as it did, whether its player is from the version before
   * (PREVIOUS_DIR) or this one, and with the switch on a number neither changes the menu nor loads it again.
   */
  async tv() {
    const [now, before] = [process.env.APP_DIR, process.env.PREVIOUS_DIR];
    const token = 'main'.padEnd(43, 'x');
    const bundle = async () => JSON.stringify({ ...(await J(`/api/s/${token}/bundle`)), servedAt: 0 });
    const menus = () => passed('/bundle');
    try {
      await release(before);
      const old = await bundle();
      const d = await Device.open('tv', { width: 1920, height: 1080 });
      await d.go(`/s/${token}`, 3_000);
      yes('the TV plays', (await d.text()).length > 100);
      await d.shot('before');
      await release(now);
      same('the menu a TV gets is the one it got', (await bundle()) === old, true);
      // The old player is still on the screen. Now the switch is on and numbers come.
      await d.page.evaluate(() => { window.__old = true; });
      await change('screens', (all) => ({ ...all, screens: all.screens.map((entry) => ({ ...entry, readyNumbers: true })) }));
      const one = await guestOrders('rec', LUNCH);
      await each(one.number, 'done');
      await sleep(25_000);
      yes('the old player plays on through the new messages', (await d.page.evaluate(() => window.__old === true)) && (await d.text()).length > 100);
      same('errors on the old player', d.errors, []);
      await d.go(`/s/${token}`, 3_000);
      const playing = () => d.page.evaluate(() => { const at = document.querySelector('[data-version]'); return at ? { version: at.dataset.version, ready: at.dataset.ready ?? null } : {}; });
      const ready = async () => (await playing()).ready ?? null;
      same('this player has the number', await until(ready, (text) => text === String(one.number), 12_000), String(one.number));
      await d.page.evaluate(() => { window.__loaded = true; });
      const [{ version }, asked] = [await playing(), await menus()];
      const two = await guestOrders('rec', LUNCH);
      await each(two.number, 'done');
      const at = Date.now();
      same('the next number comes, newest first', await until(ready, (text) => text?.includes(String(two.number)), 12_000), `${two.number} ${one.number}`);
      note(`a number reached the TV in ${((Date.now() - at) / 1_000).toFixed(1)} s`);
      same('neither the page nor the menu was loaded again', [await d.page.evaluate(() => window.__loaded === true), (await playing()).version, await menus()], [true, version, asked]);
      for (const { id } of [one, two]) await kitchenTap({ type: 'complete', orderId: id });
      same('collected, they go', await until(ready, (text) => text === '', 12_000), '');
      same('nothing half-built is on the TV', (await d.text()).match(/pickup|your number|new orders take/i), null);
      await d.shot('now');
      same('errors', d.errors, []);
    } finally {
      process.env.APP_DIR = now;
    }
  },

  async amount() {
    await withUpi(UPI);
    const one = await guestOrders('t5', LUNCH);
    await each(one.number, 'start');
    const maska = (await linesOf(one.number)).find((entry) => entry.name === 'Bun maska');
    const d = await phone('amount');
    await d.go(`/studio/bills/amount?orders=${one.id}`, 1_500);
    const read = async (name) => {
      await d.page.evaluate(() => document.querySelector('.bill svg[role=img]')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
      return amountOf(d, name);
    };
    same('at first', await read('first'), '340.00');
    await kitchenTap({ type: 'unavailable', lineId: maska.id }, maska.display);
    const at = Date.now();
    same('it follows', await until(() => read('follows'), (am) => am === '300.00', 15_000), '300.00');
    note(`Amount to pay followed in ${Date.now() - at} ms`);
    yes('and its words', (await d.text()).includes('Scan to pay ₹300 by UPI'));
    await line('cut');
    await sleep(12_000);
    same('without internet the last code stays', await read('cut'), '300.00');
    await line('up');
    await kitchenTap({ type: 'paid', orderId: one.id, amountPaise: 30_000, method: 'cash', key: 'k-paid' });
    same('paid: no code', await until(() => read('paid'), (am) => am === null, 20_000), null);
  },

  /** A code that is right stays: looking for changes never takes it away for nothing. */
  async steady() {
    await withUpi(UPI);
    const eaten = await guestOrders('t4', [['Vada pav', 1]]);
    await each(eaten.number, 'done');
    await kitchenTap({ type: 'complete', orderId: eaten.id });
    const short = await guestOrders('t5', LUNCH);
    await each(short.number, 'start');
    const bhel = (await linesOf(short.number)).find((entry) => entry.name === 'Bhel puri');
    await kitchenTap({ type: 'unavailable', lineId: bhel.id }, bhel.display);
    const ready = await guestOrders('rec', [['Cold coffee', 1]]);
    await each(ready.number, 'done');
    await withUpi(UPI, { payFirst: true });
    const first = await guestOrders('rec', [['Bun maska', 2]]);
    const d = await phone('cashier');
    for (const [what, near, wanted] of [['eaten and served, not paid', 'Table 4', '45.00'], ['a dish ran out before', 'Table 5', '280.00'], ['a takeaway that is ready', `order ${ready.number}`, '120.00'], ['Pay first, waiting for payment', first.number, '80.00']]) {
      await d.go('/studio/orders', 1_500);
      if (typeof near === 'number') {
        const card = await d.page.evaluateHandle((number) => [...document.querySelectorAll('li')].find((e) => e.innerText.trim().startsWith(String(number)))?.querySelector('button'), near);
        await d.press(card.asElement());
      } else await d.tap([near.startsWith('order') ? `Take payment for ${near}` : 'Take payment'], near.startsWith('order') ? {} : { near });
      await tapInPlace(d, 'UPI');
      same(`${what}: at first`, await amountOf(d, 'at-first'), wanted);
      await sleep(16_000);
      same(`${what}: 16 s later`, await amountOf(d, 'later'), wanted);
      same(`${what}: nothing is said to have changed`, Boolean(await d.find(['Show what changed'], { ms: 200 })), false);
    }
  },

  async movingcut() {
    await withUpi(UPI);
    const one = await guestOrders('t5', LUNCH);
    const d = await phone('cashier');
    await d.ready();
    await openSheet(d, one.number);
    await tapInPlace(d, 'UPI');
    same('at first', await amountOf(d, 'first'), '340.00');
    await line('cut');
    await sleep(15_000);
    same('without internet the last code stays', await amountOf(d, 'cut'), '340.00');
  },

  /**
   * A device's copy from the version before (PREVIOUS_DIR) with this one's page, then this one's copy with the page of the
   * version before. The new copy is held back, so what is read is really the other version's.
   */
  async versions() {
    const [now, before] = [process.env.APP_DIR, process.env.PREVIOUS_DIR];
    const sell = async (d, wanted, what) => {
      await line('cut');
      await d.go('/studio/offline', 2_000);
      await d.tap(['New order']);
      for (const [name, count] of LUNCH) for (let n = 0; n < count; n += 1) await d.dish(name);
      await d.tap(['Check the order']);
      await d.tap(['Save the order']);
      await d.tap(["I've told the kitchen"]);
      await d.tap(['Take payment']);
      await tapInPlace(d, 'UPI');
      same(what, await amountOf(d, 'other-version'), wanted);
      await d.tap(['Record ₹340']);
      yes(`${what}: it is kept`, await d.sees(/slip [A-Z]{3}-\d/));
      await d.shot(`kept-${wanted}`);
    };
    const sent = async (d, bills) => {
      await line('unblock');
      await line('up');
      await d.go('/studio/orders', 1_500);
      same('it is sent', (await until(async () => recorded(), (all) => all.bills.length >= bills, 30_000)).bills.length, bills);
    };
    try {
      await release(before);
      await withUpi(UPI);
      const d = await phone('counter');
      await d.ready();
      yes('the old copy has no UPI ID', !(await d.keeps()).includes('okbank'));
      await line('block?path=/api/studio/offline&method=GET');
      await release(now);
      await d.go('/studio/orders', 3_000);
      await d.go('/studio/offline', 3_000);
      await sell(d, null, 'a copy from before, with this page');
      await sent(d, 1);
      await d.ready();
      await until(() => d.keeps(), (all) => all.includes('okbank'), 10_000);
      yes('this copy has the UPI ID', (await d.keeps()).includes('okbank'));
      await line('block?path=/api/studio/offline&method=GET');
      await release(before);
      await d.go('/studio/orders', 3_000);
      await d.go('/studio/offline', 3_000);
      await sell(d, null, 'this copy, with the page from before');
      await sent(d, 2);
      same('errors', d.errors, []);
    } finally {
      process.env.APP_DIR = now;
    }
  },

  /** Amount to pay on the screen, printed by the browser on 58 mm paper, and by a 58 mm receipt printer. */
  async paper() {
    for (const [name, upi] of [['usual', UPI], ['longest', LONG]]) {
      await stage();
      await withUpi(upi, { tables: JSON.parse(readFileSync(`${WORK}d/ordering.json`)).restaurants.r1.tables.map((entry) => (entry.id === 't6' && name === 'longest' ? { ...entry, name: 'छत वाली मेज़ नंबर छह, खिड़की के पास' } : entry)) });
      const [a, b] = [await guestOrders('t6', LUNCH), await guestOrders('t6', [['Vada pav', 1]])];
      const d = await phone(`paper-${name}`);
      await d.page.evaluateOnNewDocument(() => {
        window.__bytes = [];
        const device = { configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [{ type: 'bulk', direction: 'out', endpointNumber: 1 }] }] }] }, async open() {}, async close() {}, async claimInterface() {}, async transferOut(_, data) { window.__bytes.push(...new Uint8Array(data.buffer ?? data)); return { status: 'ok' }; } };
        Object.defineProperty(navigator, 'usb', { value: { getDevices: async () => [device], requestDevice: async () => device }, configurable: true });
      });
      const page = `/studio/bills/amount?orders=${a.id},${b.id}`;
      await d.go(page, 1_500);
      await d.page.evaluate(() => document.querySelector('.bill svg[role=img]')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await sleep(300);
      const wanted = [upi.id, upi.name, '385.00', '01'];
      const read = (code) => code && [code.pa, code.pn, code.am, code.mode];
      const screen = await scan(d, `${name}-screen`);
      same(`${name}: on the screen`, read(screen), wanted);
      yes(`${name}: it says how much`, (await d.text()).includes('Scan to pay ₹385 by UPI'));
      note(`${name}: ${screen?.raw.length} characters, ${screen?.width}px of 360; note "${screen?.tn}"`);
      const pdf = `${WORK}shots/${current}/${name}-58mm.pdf`;
      await d.page.pdf({ path: pdf, width: '58mm', height: '300mm', printBackground: false, preferCSSPageSize: false });
      const printed = decode(pdf);
      same(`${name}: printed by the browser on 58 mm`, read(printed[0] && fields(printed[0].text)), wanted);
      note(`${name}: by the browser, ${printed[0]?.width} dots wide at 203 dpi`);
      // The receipt printer: 58 mm paper is 384 dots.
      await d.page.evaluate(() => localStorage.setItem('menuontv.printer', JSON.stringify({ wire: 'usb', dots: 384, tickets: false })));
      await d.go(page, 1_500);
      await d.tap(['Print']);
      await until(() => d.page.evaluate(() => window.__bytes.length), (count) => count > 1_000, 8_000);
      await sleep(700);
      const slip = dots(await d.page.evaluate(() => window.__bytes));
      const file = `${WORK}shots/${current}/${name}-receipt.png`;
      await sharp(slip.pixels, { raw: { width: slip.width, height: slip.height, channels: 1 } }).png().toFile(file);
      const got = decode(file);
      same(`${name}: from the receipt printer`, read(got[0] && fields(got[0].text)), wanted);
      note(`${name}: the receipt printer's picture is ${slip.width} dots wide, the code ${got[0]?.width}`);
    }
  },

  async guest() {
    await withUpi(UPI);
    const one = await guestOrders('rec', LUNCH);
    const g = await phone('guest', { who: 'x' });
    await g.browser.defaultBrowserContext().overridePermissions(LINE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
    const html = async () => (await (await fetch(`${LINE}/o/${one.secret}`)).text()) + JSON.stringify(await J(`/api/o/${one.secret}`));
    const link = () => g.page.evaluate(() => document.querySelector('a[href^="upi:"]')?.getAttribute('href') ?? null);
    await g.go(`/o/${one.secret}`, 2_000);
    same('in the queue there is no link', await link(), null);
    yes('nor the ID in what is sent', !/okbank|upi:\/\//.test((await html()) + (await g.page.content())));
    await each(one.number, 'start');
    const at = Date.now();
    const href = await until(link, Boolean, 12_000);
    note(`the link came ${Date.now() - at} ms after the kitchen started`);
    yes('the link shows within 10 seconds of the start', href && Date.now() - at < 10_000);
    const read = href ? fields(href) : {};
    same('the link', [read.pa, read.pn, read.am, read.cu, read.mode, read.tn, read.tr], [UPI.id, UPI.name, '340.00', 'INR', '04', `Order ${one.number}`, `${one.number}-20261230`]);
    const text = await g.text();
    for (const words of ['Pay ₹340 by UPI', UPI.id, "Paid? Show the staff. They'll mark it here."]) yes(`the page says “${words}”`, text.includes(words));
    same('nothing sticks out at 360px', await g.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await g.shot('to-pay', true);
    await g.tap(['Copy the UPI ID']);
    same('the ID is copied', await g.page.evaluate(() => navigator.clipboard.readText()), UPI.id);
    await g.tap(['Copy the amount']);
    same('the amount is only the number', await g.page.evaluate(() => navigator.clipboard.readText()), '340.00');
    await g.shot('copied');
    // Tapping the link: the phone would leave for its UPI app. Here only what the page does is watched, and nothing is opened.
    await g.page.evaluate(() => {
      const a = document.querySelector('a[href^="upi:"]');
      a.addEventListener('click', (event) => event.preventDefault());
      a.click();
    });
    await sleep(5_000);
    const tapped = await g.text();
    yes('after the tap nothing says paid', !/\bPaid\b(?!\?)/.test(tapped) && !CLAIMS.test(tapped));
    const maska = (await linesOf(one.number)).find((entry) => entry.name === 'Bun maska');
    await kitchenTap({ type: 'unavailable', lineId: maska.id }, maska.display);
    same('a dish ran out: the link has the new total', fields((await until(link, (now) => now?.includes('am=300.00'), 12_000)) ?? 'upi://pay?am=none').am, '300.00');
    await g.tap(['Copy the amount']);
    same('and so has Copy', await g.page.evaluate(() => navigator.clipboard.readText()), '300.00');
    await each(one.number, 'done');
    await kitchenTap({ type: 'complete', orderId: one.id });
    await g.sees(/collected|served|enjoy/i, 12_000);
    yes('served and not paid, it still shows', await link());
    await kitchenTap({ type: 'paid', orderId: one.id, amountPaise: 30_000, method: 'upi', key: 'staff-recorded-it' });
    same('once staff record it the link goes', await until(link, (now) => now === null, 12_000), null);
    yes('and the page says paid', await g.sees(/Total, paid/));
    yes('the ID isn\'t sent any more', !/okbank|upi:\/\//.test((await html()) + (await g.page.content())));
    same('errors', g.errors, []);
  },

  /** Every state that must not send the ID, by what a phone receives. */
  async leaks() {
    await stage({ payFirst: true });
    await withUpi(UPI);
    const sent = async (secret) => (await (await fetch(`${LINE}/o/${secret}`)).text()) + JSON.stringify(await J(`/api/o/${secret}`));
    const has = (text) => /okbank|upi:\/\/|upi%3A/.test(text);
    const first = await guestOrders('rec', LUNCH);
    yes('Pay first: at once', has(await sent(first.secret)));
    await kitchenTap({ type: 'paid', orderId: first.id, amountPaise: 34_000, method: 'cash', key: 'k-first' });
    yes('Pay first, paid', !has(await sent(first.secret)));
    const gone = await guestOrders('t1', LUNCH);
    yes('Pay first at a table', has(await sent(gone.secret)));
    await J(`/api/o/${gone.secret}/cancel`, {});
    yes('cancelled by the guest', !has(await sent(gone.secret)));
    const stopped = await guestOrders('t4', LUNCH);
    yes('before the kitchen cancels it', has(await sent(stopped.secret)));
    await kitchenTap({ type: 'cancel', orderId: stopped.id, reason: 'No gas' });
    yes('cancelled by the kitchen', !has(await sent(stopped.secret)));
    // One that waits for the kitchen and isn't paid first.
    await withUpi(UPI, { payFirst: false });
    const waiting = await guestOrders('t3', LUNCH);
    yes('waiting for the kitchen', !has(await sent(waiting.secret)));
    await withUpi(UPI, { payFirst: true });
    const closed = await guestOrders('t2', LUNCH);
    await later(7 * 60 * MINUTE);
    same('it closed by itself', (await J(`/api/o/${closed.secret}`)).state, 'closed');
    yes('closed', !has(await sent(closed.secret)));
    for (const path of [`/t/${linkOf('t1')}`, `/api/t/${linkOf('t1')}/menu`, `/kiosk/${'kiosk'.padEnd(43, 'x')}`, `/api/kiosk/${'kiosk'.padEnd(43, 'x')}/menu`, `/k/${'kitchen'.padEnd(43, 'x')}`, `/api/s/${'main'.padEnd(43, 'x')}/bundle`]) yes(`not in ${path.replace(/x{5,}/, '…')}`, !has(await (await fetch(LINE + path)).text()));
  },

  async cut() {
    await withUpi(UPI);
    const old = await guestOrders('t7', [['Vada pav', 1]]);
    const d = await phone('counter');
    await d.ready();
    await line('cut');
    await d.go('/studio/offline', 2_000);
    // A takeaway sold in the cut.
    await d.tap(['New order']);
    for (const [name, count] of LUNCH) for (let n = 0; n < count; n += 1) await d.dish(name);
    await d.tap(['Check the order']);
    await d.tap(['Save the order']);
    const [ref] = await until(() => d.refs(), (refs) => refs.length > 0, 8_000);
    await d.tap(["I've told the kitchen"]);
    await d.tap(['Take payment']);
    await tapInPlace(d, 'UPI');
    const code = await scan(d, 'cut');
    same('without internet', code && [code.pa, code.pn, code.am, code.tr, code.tn], [UPI.id, UPI.name, '340.00', ref, `Order ${ref}`]);
    await d.tap(['Give a discount']);
    await d.type('Percent off', '10');
    await d.type("What it's for", 'Regular');
    await d.tap(['UPI'], { exact: true });
    await bring(d, '10% off without internet');
    same('10% off without internet', await amountOf(d, 'cut-discount'), '306.00');
    await d.tap(['No discount']);
    await d.shot('foot', true);
    note(`the sheet's buttons without internet: ${await d.buttons()}`);
    const slip = await d.find(['Print the amount to pay', 'Print the amount', 'Show or print', 'Amount to pay'], { ms: 2_000 });
    if (!slip) wrong.push('no way to print the amount to pay without internet was found');
    else {
      await d.press(slip);
      await sleep(900);
      const pdf = `${WORK}shots/${current}/cut-58mm.pdf`;
      await d.page.pdf({ path: pdf, width: '58mm', height: '300mm' });
      const paper = decode(pdf)[0];
      same('the slip without internet', paper && [fields(paper.text).am, fields(paper.text).tr], ['340.00', ref]);
    }
    await d.go('/studio/offline', 1_500);
    await d.tap(['Take payment'], { near: `Order ${ref}` }).catch(() => d.tap(['Take payment'], { near: ref }));
    await tapInPlace(d, 'UPI');
    await d.tap(['Record ₹340']);
    yes('it is kept', await d.sees(/slip [A-Z]{3}-\d/));
    same('no code once it is taken', await scan(d, 'cut-paid'), null);
    yes('nothing says it was checked', !CLAIMS.test(await d.text()));
    // The table from before the cut has its number.
    await d.go('/studio/offline', 1_500);
    await d.tap(['Take payment'], { near: 'Table 7' });
    await tapInPlace(d, 'UPI');
    const before = await scan(d, 'cut-table');
    same('an order from before the cut, with the table\'s other one', before && [before.am, before.tn], [`${260 + 45}.00`, `Table 7, orders 11, ${old.number}`]);
    await d.tap(['Record ₹305']);
    await sleep(800);
    await line('up');
    await d.go('/studio/orders', 1_500);
    const now = await until(async () => recorded(), (all) => all.bills.length >= 2, 30_000);
    same('what was recorded', now.payments.map((entry) => [entry.method, entry.paise]).sort(), [['upi', 30_500], ['upi', 34_000]]);
    same('errors', d.errors, []);
  },

  async none() {
    const one = await guestOrders('rec', LUNCH);
    const d = await phone('cashier');
    await openSheet(d, one.number);
    await tapInPlace(d, 'Card');
    const before = await box(d, 'Record');
    await tapInPlace(d, 'UPI');
    same('no code', await scan(d, 'sheet'), null);
    same('nothing about scanning', (await d.page.evaluate(() => [...document.querySelectorAll('dialog[open]')].at(-1).innerText)).match(/.{0,30}(scan|sound box|\bQR\b).{0,30}/i)?.[0] ?? null, null);
    same('Record stays', await box(d, 'Record'), before);
    await d.shot('sheet');
    await d.go(`/studio/bills/amount?orders=${one.id}`, 1_500);
    yes('nothing on the slip', !/UPI/.test(await d.text()));
    await d.shot('amount', true);
    await each(one.number, 'start');
    const g = await phone('guest', { who: 'x' });
    await g.go(`/o/${one.secret}`, 2_000);
    yes('nothing on the guest\'s page', !/UPI/.test(await g.text()));
    writeFileSync(`${WORK}shots/${current}/words.json`, JSON.stringify({ guest: await g.text() }));
    await g.shot('guest', true);
  },
};

let current = '';
const asked = process.argv.slice(2);
mkdirSync(`${WORK}shots`, { recursive: true });
await begin();
try {
  for (const id of asked.length > 0 ? asked : Object.keys(CHECKS)) {
    current = id;
    wrong = [];
    notes = [];
    taken = 0;
    picturesTo(id);
    const began = Date.now();
    let outcome;
    try {
      await stage();
      await CHECKS[id]();
      outcome = wrong.length === 0 ? 'PASS' : 'FAIL';
    } catch (error) {
      outcome = error instanceof Stopped ? 'STOPPED' : 'BROKE';
      wrong.push(plain(error instanceof Stopped ? error.message : (error.stack ?? String(error))).slice(0, 900));
    }
    console.log(`${outcome} ${id} (${Math.round((Date.now() - began) / 1_000)} s)`);
    for (const text of wrong) console.log(`   - ${text}`);
    for (const text of notes) console.log(`     ${text}`);
  }
} finally {
  await end();
}
/** The dots in what a receipt printer was sent: GS v 0 bands, one under another. */
function dots(bytes) {
  const rows = [];
  let across = 0;
  for (let at = 0; at < bytes.length; ) {
    if (bytes[at] === 0x1d && bytes[at + 1] === 0x76 && bytes[at + 2] === 0x30) {
      const wide = bytes[at + 4] + bytes[at + 5] * 256, tall = bytes[at + 6] + bytes[at + 7] * 256;
      across = wide;
      for (let y = 0; y < tall; y += 1) rows.push(bytes.slice(at + 8 + y * wide, at + 8 + (y + 1) * wide));
      at += 8 + wide * tall;
    } else at += 1;
  }
  return { width: across * 8, height: rows.length, pixels: Buffer.from(rows.flatMap((row) => row.flatMap((byte) => Array.from({ length: 8 }, (_, bit) => (byte & (0x80 >> bit) ? 0 : 255))))) };
}
