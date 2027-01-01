// Happy-hour and combo prices in the dish list (MT-111), on real pages: from "Combo and happy-hour prices" in docs/prd/mt-111-counter-and-bills.md.
// Every price is worked out by hand: chai 30, samosa 40, bhel puri 60, vada pav 45, noodles Half 70 and Full 120. How to run it: README.md.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { begin, change, Device, end, later as jump, line, MINUTE, passed, picturesTo, plain, recorded, release, sleep, stage, Stopped, until } from '../offline/stage.mjs';
import { board, linkOf } from '../offline/guests.mjs';

const WORK = join(process.env.QA_WORK, '/');
let wrong = [], notes = [];
const same = (what, got, wanted) => JSON.stringify(got) === JSON.stringify(wanted) || wrong.push(`${what}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);
const yes = (what, got) => got || wrong.push(`${what}: it isn't so`);
const note = (text) => notes.push(text);

// ---- the café ------------------------------------------------------------------------------------------------------
const at = (time) => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
let made = 0;
const promo = (template, rupees, dishes, more) => ({
  id: `deal${(made += 1)}`, template, dishes: dishes.map(([itemId, size = '']) => ({ itemId, size })), dealPaise: rupees * 100, headline: template === 'combo' ? 'Snack time' : 'Happy hour', line: '',
  festival: null, link: null, startsAt: null, endsAt: null, daypart: null, countdown: false, paused: false, createdAt: '2026-12-20T04:00:00.000Z', updatedAt: '2026-12-20T04:00:00.000Z', ...more,
});
const happy = (rupees, dish, from, to) => promo('happy-hour', rupees, [dish], { daypart: { from: at(from), to: at(to), days: [0, 1, 2, 3, 4, 5, 6] } });
const combo = (rupees, ...dishes) => promo('combo', rupees, dishes);
const deals = (...list) => change('promos', () => ({ version: 1, promos: { r1: list } }));
const editDishes = (edit) => change('menus', (all) => ({ ...all, menus: { ...all.menus, r1: { ...all.menus.r1, categories: all.menus.r1.categories.map((c) => ({ ...c, items: c.items.map(edit) })) } } }));
const special = (itemId) => change('menus', (all) => ({ ...all, menus: { ...all.menus, r1: { ...all.menus.r1, special: itemId && { itemId, on: '2026-12-30' } } } }));
/** Long enough for a page to ask again by itself: every 30 seconds. */
const NEXT_LOOK = 40_000;

/** Time goes by. The kitchen's displays stay on, or guests couldn't order. */
const later = async (ms) => {
  await jump(ms);
  await board().catch(() => undefined);
};

// ---- pages ---------------------------------------------------------------------------------------------------------
const SAMOSA = 'Samosa, 2 pieces';
const TABLE = `/t/${linkOf('t1')}`, KIOSK = `/kiosk/${'kiosk'.padEnd(43, 'x')}`, COUNTER = '/studio/orders/new';
/** Above these the order is beside the dishes. */
const phone = async (name, more = {}) => {
  await board();
  const d = await Device.open(name, { who: 'x', width: 360, height: 740, ...more });
  await d.go(TABLE, 2_500);
  return d;
};
const kiosk = async (name, size = { width: 1080, height: 1920 }) => {
  await board();
  const d = await Device.open(name, { who: 'x', ...size });
  await d.go(KIOSK, 2_500);
  return d;
};
const startKiosk = async (d) => {
  await d.tap(['Start your order']);
  await sleep(700);
  const away = await d.find(['Take away'], { ms: 1_500 });
  if (away) await d.press(away);
  await sleep(500);
};
/** All a page says in the row, tile or card of this dish, after its name. */
const row = (d, name) =>
  d.page
    .evaluate((wanted) => {
      const own = (e) => (e.innerText ?? '').trim();
      const shown = (e) => e.getClientRects().length > 0 && !e.closest('dialog, aside, .od-special');
      const title = [...document.querySelectorAll('li button, li span, li h3')].filter(shown).find((e) => own(e) === wanted || own(e).startsWith(`${wanted}\n`));
      return title?.closest('li')?.innerText ?? '';
    }, name)
    .then((text) => plain(text).replace(name, '').trim());
const inSheet = (d) => d.page.evaluate(() => [...document.querySelectorAll('dialog[open]')].at(-1)?.innerText ?? '').then(plain);
const orderText = (d) => d.page.evaluate(() => [...document.querySelectorAll('dialog[open], aside[aria-label="Your order"], aside[aria-label="This order"]')].filter((e) => e.getClientRects().length > 0).at(-1)?.innerText ?? '').then(plain);
const openDish = async (d, name) => {
  const button = await d.page.evaluateHandle((wanted) => [...document.querySelectorAll('li button[aria-haspopup=dialog]')].find((e) => e.innerText.trim() === wanted) ?? null, name);
  if (!button.asElement()) throw new Stopped(`No row called ${name}`);
  await d.press(button.asElement());
  await sleep(300);
};
const openOrder = async (d) => {
  const bar = await d.find(['See your order'], { ms: 1_500 });
  if (bar) await d.press(bar);
  await sleep(400);
};
const closeSheet = async (d) => {
  await d.page.keyboard.press('Escape');
  await sleep(500);
};
const total = async (d) => Number(/Total ₹([\d,.]+)/.exec(await orderText(d))?.[1].replace(',', '') ?? NaN);
const placeButton = (d) => d.page.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.getClientRects().length > 0 && /^(Place order|Send to kitchen|Save the order)/.test(e.innerText.trim())).at(-1)?.innerText.trim() ?? null);
const latest = () => recorded().orders.at(-1);
const placed = (count) => until(() => recorded().orders, (all) => all.length >= count, 10_000);
const noSideways = async (d, what) => yes(`${what}: nothing is wider than the screen`, await d.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
/** Text or boxes of these parts that leave their row, or are cut. */
const spills = (d, where) =>
  d.page.evaluate((selector) => {
    const out = [];
    for (const item of document.querySelectorAll(selector)) {
      if (item.getClientRects().length === 0) continue;
      const box = item.getBoundingClientRect();
      for (const e of item.querySelectorAll('*')) {
        if (e.childElementCount > 0 || !e.innerText?.trim() || e.closest('.sr-only')) continue;
        const r = e.getBoundingClientRect();
        if (r.width > 1 && (r.right > box.right + 1 || r.left < box.left - 1 || r.bottom > box.bottom + 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')) out.push(`${item.innerText.slice(0, 24)}: "${e.innerText.trim().slice(0, 30)}"`);
      }
    }
    return out;
  }, where);

const CHECKS = {
  /** One number from the list to the bill. Chai has two happy hours, noodles one for Half only, one combo loses and one counts. */
  async one() {
    await deals(happy(20, ['masala-chai'], '12:00', '18:00'), happy(10, ['masala-chai'], '12:00', '14:00'), happy(50, ['noodles', 'Half'], '12:00', '18:00'), combo(59, ['samosa'], ['masala-chai']), combo(90, ['bhel'], ['vada-pav']));
    await special('masala-chai');
    const CHAI = '₹10 instead of ₹30 until 2 pm';
    const g = await phone('guest'), k = await kiosk('kiosk'), c = await Device.open('counter'), s = await Device.open('small', { who: 's', width: 360, height: 740 });
    await g.shot('list', true);
    await k.shot('start');
    const first = await k.text();
    yes(`the kiosk's first slip has the happy-hour price (${/Masala chai.{0,60}/.exec(first)?.[0]})`, new RegExp(`Masala chai.{0,20}${CHAI}`).test(first));
    note(`the kiosk's first slip, noodles: ${/(Hakka )?[Nn]oodles.{0,60}/.exec(first)?.[0] ?? 'not on this slip'}`);
    await startKiosk(k);
    for (const d of [c, s]) await d.go(COUNTER, 2_500);
    for (const d of [k, c, s]) await d.shot('list', d !== c);
    const noodles = await g.page.evaluate(() => [...document.querySelectorAll('li button')].find((e) => /noodles/i.test(e.innerText))?.innerText.trim());
    for (const d of [g, k]) {
      const card = plain(await d.page.evaluate(() => document.querySelector('.od-special')?.innerText ?? ''));
      yes(`${d.name}: the special's card says it too (${card.slice(0, 120)})`, card.includes(CHAI));
    }
    for (const d of [g, k, c, s]) {
      const rows = Object.fromEntries(await Promise.all(['Masala chai', SAMOSA, 'Bhel puri', 'Vada pav', noodles].map(async (name) => [name, await row(d, name)])));
      yes(`${d.name}: chai (${rows['Masala chai']})`, rows['Masala chai'].includes(CHAI) && !/with/.test(rows['Masala chai']));
      yes(`${d.name}: samosa doesn't name the combo that loses (${rows[SAMOSA]})`, /₹40/.test(rows[SAMOSA]) && !/with|until/.test(rows[SAMOSA]));
      yes(`${d.name}: bhel puri names its combo (${rows['Bhel puri']})`, /₹60.*₹90 with Vada pav/.test(rows['Bhel puri']));
      yes(`${d.name}: vada pav names its combo (${rows['Vada pav']})`, /₹45.*₹90 with Bhel puri/.test(rows['Vada pav']));
      yes(`${d.name}: noodles show it at Half alone (${rows[noodles]})`, /Half ₹50 instead of ₹70 until 6 pm/.test(rows[noodles]) && !/Full ₹\d+ instead/.test(rows[noodles]) && (d === c || d === s ? !/from/.test(rows[noodles]) : /Full ₹120/.test(rows[noodles])));
      await noSideways(d, d.name);
    }
    for (const d of [g, k]) {
      await openDish(d, 'Masala chai');
      const sheet = await inSheet(d);
      yes(`${d.name}: chai's sheet (${sheet.slice(0, 200)})`, sheet.includes(CHAI) && /Add to order ₹10(?!\d)/.test(sheet));
      await d.tap([`One more ${'Masala chai'}`, 'Add one more', 'More'], { ms: 800 }).catch(() => d.page.evaluate(() => [...document.querySelectorAll('dialog[open] .od-panel-actions button')][1].click()));
      await sleep(300);
      yes(`${d.name}: two in the sheet are ₹20 (${/Add to order.{0,12}/.exec(await inSheet(d))?.[0]})`, /Add to order ₹20(?!\d)/.test(await inSheet(d)));
      await d.shot('sheet-chai');
      await d.tap(['Add to order']);
      await openDish(d, noodles);
      yes(`${d.name}: the sizes in the sheet (${(await inSheet(d)).slice(0, 220)})`, /Half ₹50 instead of ₹70 until 6 pm Full ₹120/.test(await inSheet(d)) && /Add to order ₹50(?!\d)/.test(await inSheet(d)));
      await d.shot('sheet-noodles');
      await d.tap(['Add to order']);
      await d.tap(['Add Bhel puri']);
      await d.tap(['Add Vada pav']);
      await openOrder(d);
      await d.shot('order');
      same(`${d.name}: the basket's total: 2 chai 20, Half 50, the combo 90`, await total(d), 160);
      const before = recorded().orders.length;
      await d.tap(['Place order']);
      await placed(before + 1);
      const order = latest();
      same(`${d.name}: the order, and its lines added up`, [order.totalPaise, order.lines.reduce((sum, l) => sum + l.paise * l.quantity, 0)], [16_000, 16_000]);
      await sleep(900);
      await d.shot('placed');
    }
    for (const d of [c, s]) {
      const pick = async (name) => {
        await d.dish(name);
        await sleep(150);
      };
      await pick('Masala chai');
      await pick('Masala chai');
      await pick('Bhel puri');
      await pick('Vada pav');
      await pick(noodles);
      const sizes = await inSheet(d);
      await d.shot('sizes');
      yes(`${d.name}: the sizes (${sizes.slice(0, 160)})`, /Half ₹50 instead of ₹70 until 6 pm Full ₹120/.test(sizes));
      await d.tap(['Half']);
      if (d === s) await d.tap(['Check the order']);
      await d.shot('order');
      same(`${d.name}: the total`, await total(d), 160);
      const before = recorded().orders.length;
      await d.tap(['Send to kitchen']);
      await placed(before + 1);
      same(`${d.name}: the order`, latest().totalPaise, 16_000);
    }
    await c.go(`/studio/orders?pay=${latest().id}`, 2_500);
    yes('the payment sheet asks for ₹160', /To pay ₹160(?!\d)/.test(await c.text()));
    await c.tap(['Cash'], { exact: true });
    await c.tap(['Record ₹', 'Make the bill']);
    const bills = await until(() => recorded().bills, (all) => all.length > 0, 8_000);
    same('the bill and its lines', [bills[0]?.totalPaise, bills[0]?.lines.reduce((sum, l) => sum + l.paise * l.quantity, 0)], [16_000, 16_000]);
  },

  /** The end with everything open: one guest has the order open, one a dish's sheet, one only the list. */
  async endphone() {
    await endsFor(phone, async () => undefined);
  },
  async endkiosk() {
    await endsFor(kiosk, startKiosk);
  },

  /** The order is sent after the end, before the page knows. */
  async endsent() {
    for (const [open, go] of [[phone, async () => undefined], [kiosk, startKiosk]]) {
      await stage();
      await deals(happy(10, ['masala-chai'], '13:00', '13:20'));
      const d = await open('late');
      await go(d);
      await d.tap(['Add Masala chai']);
      await openOrder(d);
      same('the total before the end', await total(d), 10);
      await later(16 * MINUTE);
      await d.tap(['Place order']);
      await sleep(1_500);
      const text = await orderText(d);
      await d.shot('asked-first');
      same('nothing was ordered', recorded().orders.length, 0);
      yes(`it says so (${text.slice(-220)})`, text.includes('Prices changed while you were choosing'));
      same('the total and the button', [await total(d), await placeButton(d)], [30, 'Place order for ₹30']);
      yes(`the list went back too (${await row(d, 'Masala chai')})`, !/until|instead/.test(await row(d, 'Masala chai')));
      await d.tap(['Place order for ₹30']);
      await placed(1);
      same('the order then', latest()?.totalPaise, 3_000);
    }
  },

  /** Ways to miss the notice: a dish added after the end, a reload, a second end, and a page that was asleep. */
  async missed() {
    await deals(happy(10, ['masala-chai'], '13:00', '13:20'), happy(20, ['masala-chai'], '13:00', '13:40'));
    const a = await phone('adds'), b = await phone('reloads');
    for (const d of [a, b]) {
      await d.tap(['Add Masala chai']);
      yes(`${d.name}: the bar says ₹10`, /See your order ₹10(?!\d)/.test(await d.text()));
    }
    await later(16 * MINUTE);
    await sleep(NEXT_LOOK);
    for (const d of [a, b]) yes(`${d.name}: the bar and the list say ₹20 until 1:40 pm (${await row(d, 'Masala chai')})`, /See your order ₹20(?!\d)/.test(await d.text()) && /₹20 instead of ₹30 until 1:40 pm/.test(await row(d, 'Masala chai')));
    await a.tap(['Add Bhel puri']);
    await openOrder(a);
    await a.shot('added-after-the-end');
    same('added after the end: its total', await total(a), 80);
    yes(`a guest who adds a dish after the end, before opening the order, is told (the button says "${await placeButton(a)}")`, (await orderText(a)).includes('Prices changed while you were choosing'));
    await b.go(TABLE, 2_500);
    await openOrder(b);
    await b.shot('reloaded');
    note(`a guest who reloads after the end: ${(await orderText(b)).includes('Prices changed') ? 'told' : 'NOT told'}; the total is ₹${await total(b)}`);
    // The second end, with the order open.
    await later(20 * MINUTE);
    await sleep(NEXT_LOOK);
    const second = await orderText(b);
    yes(`the second end is said (${second.slice(-160)})`, second.includes('Prices changed while you were choosing'));
    same('the second end: total and button', [await total(b), await placeButton(b)], [30, 'Place order for ₹30']);
    await b.shot('second-end');
  },

  /** The counter with internet: what it does when the happy hour ends with dishes on the order. */
  async endcounter() {
    await deals(happy(10, ['masala-chai'], '13:00', '13:20'));
    const c = await Device.open('counter');
    await c.go(COUNTER, 2_500);
    await c.dish('Masala chai');
    await c.dish('Masala chai');
    same('before the end', await total(c), 20);
    await later(16 * MINUTE);
    const wait = Date.now();
    const went = await until(() => row(c, 'Masala chai'), (text) => !/until/.test(text), 75_000);
    note(`the counter's tile went back after ${Math.round((Date.now() - wait) / 1_000)} s without a tap: ${!/until/.test(went)}`);
    await c.shot('after-the-end');
    note(`the order's words then: ${(await orderText(c)).slice(-220)}`);
    const shown = await total(c);
    await c.tap(['Send to kitchen']);
    await sleep(1_500);
    await c.shot('sent');
    const order = latest();
    if (order) same('what was charged is what was on the page', order.totalPaise, shown * 100);
    else {
      note(`the counter asked first: ${(await orderText(c)).slice(-260)}`);
      same('and shows the new total', await total(c), 60);
    }
  },

  /** Staff are told when a price changes under an order: one dish, several, up and down, on an open order, without internet; and told nothing when nothing of theirs changed. */
  async news() {
    await deals(happy(10, ['masala-chai'], '13:00', '13:20'), happy(20, ['bhel'], '13:30', '14:00'), happy(25, ['vada-pav'], '13:00', '14:00'));
    const wide = await Device.open('counter'), small = await Device.open('small', { who: 's', width: 360, height: 740 }), other = await Device.open('other', { who: 's' });
    for (const d of [wide, small, other]) await d.go(COUNTER, 2_500);
    const told = (d) => orderText(d).then((text) => /(The price changed|Prices changed)\.[^.]*(?:\.\d+[^.]*)*\./.exec(text)?.[0] ?? null);
    for (const d of [wide, small]) { await d.dish('Masala chai'); await d.dish('Masala chai'); }
    await other.dish('Samosa, 2 pieces');
    same('nothing said before', await told(wide), null);
    await later(16 * MINUTE);
    await until(() => row(wide, 'Masala chai'), (text) => !/until/.test(text), NEXT_LOOK);
    await until(() => row(small, 'Masala chai'), (text) => !/until/.test(text), NEXT_LOOK);
    await small.shot('small-before-opening');
    note(`the small counter's bar: ${(await small.text()).split('Check the order')[1]?.slice(0, 20)}`);
    await small.tap(['Check the order']);
    const one = 'The price changed. 2 × Masala chai went from ₹20 to ₹60.';
    for (const d of [wide, small]) {
      same(`${d.name}: one dish`, await told(d), one);
      same(`${d.name}: the total`, await total(d), 60);
      const where = await d.page.evaluate(() => {
        const shown = (e) => e.getClientRects().length > 0;
        const line = [...document.querySelectorAll('[role=status] p')].filter(shown).find((e) => /changed/.test(e.innerText)), total = [...document.querySelectorAll('dialog[open] *, aside *')].filter(shown).find((e) => e.childElementCount === 0 && e.textContent.trim() === 'Total');
        const a = line.getBoundingClientRect(), b = total.getBoundingClientRect();
        return { above: a.bottom <= b.top + 1, inView: a.top >= 0 && a.bottom <= innerHeight, wide: line.scrollWidth <= line.clientWidth + 1 };
      });
      same(`${d.name}: it is above the total, in view and not cut`, where, { above: true, inView: true, wide: true });
      await d.shot('one-dish');
    }
    same('an order without that dish is told nothing', await told(other), null);
    // It stays while more is tapped, and needs no extra tap.
    await wide.dish('Bhel puri');
    await wide.dish('Masala chai');
    same('it stays as it was', await told(wide), one);
    const count = recorded().orders.length;
    await wide.tap(['Send to kitchen']);
    await placed(count + 1);
    same('one tap sends it, at the total shown', latest().totalPaise, 15_000);
    await sleep(800);
    await wide.dish('Masala chai');
    same('the next order starts clean', await told(wide), null);
    // Its dish is taken off: the line is about nothing now.
    await small.tap(['Take off Masala chai', 'One less', 'Remove'], { ms: 900 }).catch(() => undefined);
    await small.tap(['Clear this order'], { ms: 1_500 }).catch(() => undefined);
    await sleep(500);
    note(`cleared, the small one says: ${await told(small)}`);
    // Two at once, and down as well as up: bhel's happy hour starts, and the owner makes chai dearer.
    await wide.dish('Bhel puri');
    await wide.dish('Vada pav');
    same('chai, bhel puri and vada pav', await total(wide), 115);
    await later(10 * MINUTE);
    await until(() => told(wide), Boolean, NEXT_LOOK + 20_000);
    same('down is told too', await told(wide), 'The price changed. 1 × Bhel puri went from ₹60 to ₹20.');
    await wide.shot('down');
    await later(32 * MINUTE);
    await until(() => told(wide), (text) => /^Prices/.test(text ?? ''), NEXT_LOOK + 20_000);
    same('several at once: the total', await told(wide), 'Prices changed. The total went from ₹75 to ₹135.');
    await wide.shot('several');
    // Taking the money: told first, and the amount is the new one.
    await wide.tap(['Send and take payment']);
    await sleep(2_500);
    yes('the payment asks for ₹135', /To pay ₹135(?!\d)/.test(await wide.text()));
    await wide.shot('payment');
    same('errors', [...wide.errors, ...small.errors, ...other.errors], []);
  },

  /** The same on an order that is already with the kitchen, and in a cut. */
  async newsopen() {
    await deals(happy(10, ['masala-chai'], '13:00', '13:20'));
    const c = await Device.open('counter'), s = await Device.open('small', { who: 's', width: 360, height: 740 });
    await c.go(COUNTER, 2_500);
    await c.dish('Bhel puri');
    await c.dish('Masala chai');
    await c.tap(['Send to kitchen']);
    await placed(1);
    await c.go(`${COUNTER}?order=${latest().id}`, 2_500);
    await c.dish('Masala chai');
    await c.shot('open-before');
    note(`an open order, before: ${(await orderText(c)).slice(-200)}`);
    await s.ready();
    await line('cut');
    await s.go('/studio/offline', 2_000);
    await s.tap(['New order']);
    await s.dish('Masala chai');
    await later(16 * MINUTE);
    await until(() => row(s, 'Masala chai'), (text) => !/until/.test(text), NEXT_LOOK + 20_000);
    await s.tap(['Check the order']);
    yes(`without internet it is told too (${(await orderText(s)).slice(-220)})`, (await orderText(s)).includes('The price changed. 1 × Masala chai went from ₹10 to ₹30.'));
    same('and the total', await total(s), 30);
    await s.shot('cut');
    await line('up');
    await c.go(`${COUNTER}?order=${latest().id}`, 2_500);
    await c.dish('Masala chai');
    note(`opened again after the end: ${(await orderText(c)).slice(-240)}`);
  },

  /** An open order with its page open at the end: only the new dish costs more. */
  async newsadd() {
    await deals(happy(10, ['masala-chai'], '13:00', '13:20'));
    const c = await Device.open('counter');
    await c.go(COUNTER, 2_500);
    await c.dish('Bhel puri');
    await c.dish('Masala chai');
    await c.tap(['Send to kitchen']);
    await placed(1);
    const { id } = latest();
    await c.go(`${COUNTER}?order=${id}`, 2_500);
    await c.dish('Masala chai');
    await later(16 * MINUTE);
    await until(() => row(c, 'Masala chai'), (text) => !/until/.test(text), NEXT_LOOK + 20_000);
    const text = await orderText(c);
    yes(`it says what changed (${text.slice(-240)})`, text.includes('The price changed. 1 × Masala chai went from ₹10 to ₹30.'));
    yes('the order would be ₹100: ₹70 as it was ordered, and ₹30', /₹100(?!\d)/.test(text));
    await c.shot('open-after');
    await c.tap(['Add to', 'Save', 'Send']);
    await sleep(1_500);
    same('recorded', latest().totalPaise, 10_000);
    await c.shot('open-saved');
  },

  /** The counter in a cut: the start, both prices, the end, a combo, and the order as it is recorded afterwards. */
  async cut() {
    await deals(happy(10, ['masala-chai'], '13:15', '13:35'), happy(50, ['noodles', 'Half'], '13:00', '18:00'), combo(90, ['bhel'], ['vada-pav']), combo(59, ['samosa'], ['masala-chai']));
    const c = await Device.open('counter'), s = await Device.open('small', { who: 's', width: 360, height: 740 });
    for (const d of [c, s]) await d.ready();
    await line('cut');
    for (const d of [c, s]) {
      await d.go('/studio/offline', 2_000);
      yes(`${d.name}: the page for a cut is open`, await d.sees('No internet', 8_000));
      await d.tap(['New order']);
      await sleep(600);
      const chai = await row(d, 'Masala chai'), noodles = await row(d, await named(d, /noodles/i));
      yes(`${d.name}: before the start chai is ₹30, and its combo is named (${chai})`, /₹30/.test(chai) && !/until/.test(chai) && /₹59 with Samosa/.test(chai));
      yes(`${d.name}: noodles (${noodles})`, !/from/.test(noodles) && /Half ₹50 instead of ₹70 until 6 pm/.test(noodles));
      yes(`${d.name}: the combo is named (${await row(d, 'Bhel puri')})`, /₹90 with Vada pav/.test(await row(d, 'Bhel puri')));
      await d.shot('before-start');
    }
    await c.dish('Masala chai');
    same('one chai before the start', await total(c), 30);
    await later(12 * MINUTE);
    for (const d of [c, s]) {
      const text = await until(() => row(d, 'Masala chai'), (words) => /until/.test(words), 70_000);
      yes(`${d.name}: it starts without internet (${text})`, /₹10 instead of ₹30 until 1:35 pm/.test(text) && !/with/.test(text));
      await d.shot('started');
    }
    await c.dish('Masala chai');
    await c.dish('Bhel puri');
    await c.dish('Vada pav');
    same('two chai and the combo', await total(c), 110);
    await c.shot('during');
    await c.tap(['Save the order']);
    await sleep(900);
    await c.tap(['Take payment', 'Take the payment']);
    yes('the payment asks for ₹110', /To pay ₹110(?!\d)/.test(await c.text()));
    await c.tap(['Cash'], { exact: true });
    await c.tap(['Record ₹', 'Make the bill']);
    await sleep(700);
    await c.shot('paid');
    yes('the slip on the screen says ₹110', /₹110(?!\d)/.test(await c.text()));
    // The end, with a chai on the small one's order.
    await s.dish('Masala chai');
    yes('the bar says ₹10', /₹10(?!\d)/.test((await s.text()).split('Check the order')[1]?.slice(0, 12) ?? ''));
    await later(20 * MINUTE);
    const gone = await until(() => row(s, 'Masala chai'), (words) => !/until/.test(words), 70_000);
    yes(`it ends without internet (${gone})`, /₹30/.test(gone) && !/until|instead/.test(gone));
    await s.tap(['Check the order']);
    await s.shot('ended');
    note(`in the cut, after the end, the order says: ${(await orderText(s)).slice(-240)}`);
    const shown = await total(s);
    same('the total follows', shown, 30);
    await s.tap(['Save the order']);
    await sleep(700);
    await line('up');
    for (const d of [c, s]) await d.go('/studio/orders', 1_500);
    const { orders, bills } = await until(async () => recorded(), (now) => now.orders.length >= 2 && now.bills.length >= 1, 60_000);
    same('recorded as they were sold', orders.map((o) => [o.totalPaise, Boolean(o.offline?.pricesDiffer)]).sort((x, y) => x[0] - y[0]), [[3_000, false], [11_000, false]]);
    same('the bill', bills.map((bill) => bill.totalPaise), [11_000]);
  },

  /** A device that took its copy with the version before this one, and sells with this one in a cut. */
  async oldcopy() {
    await release(process.env.PREVIOUS_DIR);
    await deals(happy(10, ['masala-chai'], '13:00', '18:00'));
    const c = await Device.open('counter');
    await c.ready();
    await release(process.env.NEW_DIR);
    await c.ready();
    await line('cut');
    await c.go('/studio/offline', 2_000);
    await c.tap(['New order']);
    await sleep(600);
    yes(`the list (${await row(c, 'Masala chai')})`, /₹10 instead of ₹30 until 6 pm/.test(await row(c, 'Masala chai')));
    await c.dish('Masala chai');
    same('the total', await total(c), 10);
  },

  /** Sold out: the menu price beside "Sold out", and no combo with it. Then the last day, a half rupee, and a hidden dish. */
  async soldout() {
    await deals(happy(10, ['masala-chai'], '12:00', '18:00'), combo(90, ['bhel'], ['vada-pav']));
    await editDishes((item) => (['masala-chai', 'vada-pav'].includes(item.id) ? { ...item, soldOutOn: '2026-12-30' } : item));
    const g = await phone('guest'), k = await kiosk('kiosk'), c = await Device.open('counter');
    yes("the kiosk's first slip doesn't offer it", !/Masala chai/.test(await k.text()));
    await startKiosk(k);
    await c.go(COUNTER, 2_500);
    for (const d of [g, k, c]) {
      const chai = await row(d, 'Masala chai'), bhel = await row(d, 'Bhel puri');
      await d.shot('sold-out', d === g);
      yes(`${d.name}: chai is sold out at its menu price (${chai})`, /Sold out/.test(chai) && !/until|instead|₹10(?!\d)/.test(chai) && (d === c || /₹30/.test(chai)));
      yes(`${d.name}: bhel puri names no combo (${bhel})`, /₹60/.test(bhel) && !/with/.test(bhel));
    }
  },

  /** A restaurant without promos: the same words and the same picture as before this branch. */
  async none() {
    const pictures = {};
    for (const [build, folder] of [['before', process.env.PREVIOUS_DIR], ['after', process.env.NEW_DIR]]) {
      await stage();
      await deals();
      await special('noodles');
      await release(folder);
      const read = {};
      const g = await phone(`guest-${build}`), k = await kiosk(`kiosk-${build}`), c = await Device.open(`counter-${build}`), s = await Device.open(`small-${build}`, { width: 360, height: 740 });
      const keep = async (d, name, whole = false) => {
        read[name] = [await d.text(), Buffer.from(await d.page.screenshot({ fullPage: whole })).toString('base64')];
        await d.shot(name, whole);
      };
      await keep(g, 'phone', true);
      await openDish(g, 'Masala chai');
      await keep(g, 'phone-sheet');
      await g.tap(['Add to order']);
      await openDish(g, await named(g, /noodles/i));
      await keep(g, 'phone-sizes');
      await g.tap(['Add to order']);
      await openOrder(g);
      await keep(g, 'phone-order');
      await k.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await k.go(KIOSK, 2_500);
      await keep(k, 'kiosk-start');
      await startKiosk(k);
      await keep(k, 'kiosk-list');
      for (const [d, name] of [[c, 'counter'], [s, 'counter-small']]) {
        await d.go(COUNTER, 2_500);
        await d.dish('Masala chai');
        await sleep(600);
        await keep(d, name, true);
        await d.dish(await named(d, /noodles/i));
        await keep(d, `${name}-sizes`);
      }
      pictures[build] = read;
    }
    const words = Object.keys(pictures.before);
    for (const name of words) {
      same(`${name}: the words`, pictures.after[name][0], pictures.before[name][0]);
      if (pictures.after[name][1] !== pictures.before[name][1]) note(`${name}: the picture isn't the same to the last dot; look at shots/none`);
    }
  },

  /** The kiosk's first slip, for a dish with sizes: whose price is it? */
  async slip() {
    for (const [size, rupees] of [['Half', 50], ['Full', 60]]) {
      await deals(happy(rupees, ['noodles', size], '12:00', '18:00'));
      await special('noodles');
      const k = await kiosk(`kiosk-${size}`);
      await sleep(4_000);
      await k.shot('start');
      const said = /Masala noodles.{0,50}/.exec(await k.text())?.[0] ?? '';
      yes(`${size} at ₹${rupees}: the slip shows it, beside the size it is for (${said})`, new RegExp(`${size}.{0,3}₹${rupees} instead of`).test(said));
    }
  },

  /** Long and Hindi names, four-figure prices and two offers at once, where there is least room. */
  async long() {
    await editDishes((item) =>
      item.id === 'masala-chai' ? { ...item, name: 'Kesar Elaichi Masala Chai with Fresh Ginger and Extra Malai', nameHi: 'केसर इलायची मसाला चाय ताज़ा अदरक और मलाई के साथ', prices: [{ label: '', paise: 123_450 }] }
      : item.id === 'samosa' ? { ...item, name: 'Tandoori Paneer and Aloo Samosa Platter for the Whole Table', nameHi: 'तंदूरी पनीर और आलू समोसा थाली पूरे परिवार के लिए' }
      : item.id === 'noodles' ? { ...item, name: 'Schezwan Hakka Noodles with Vegetables', prices: [{ label: 'Regular', paise: 107_050 }, { label: 'Family pack', paise: 212_000 }] } : item);
    await deals(happy(1_050.5, ['masala-chai'], '12:00', '22:30'), happy(999, ['noodles', 'Regular'], '12:00', '22:30'), combo(1_000, ['samosa'], ['masala-chai']), combo(2_100, ['samosa'], ['noodles', 'Family pack']));
    await special('masala-chai');
    for (const width of [320, 360]) {
      const g = await phone(`guest-${width}`, { width });
      await g.shot('list', true);
      same(`phone at ${width}: what leaves its row`, await spills(g, '.od-dish, .od-special'), []);
      await noSideways(g, `phone at ${width}`);
      yes('the combo with a long name is whole', (await g.text()).includes('₹1,000 with Tandoori Paneer and Aloo Samosa Platter for the Whole Table'));
      await openDish(g, 'Schezwan Hakka Noodles with Vegetables');
      await g.shot('sizes');
      same(`phone at ${width}: what leaves the sheet`, await spills(g, 'dialog[open] .od-sizes label'), []);
      await closeSheet(g);
      const s = await Device.open(`small-${width}`, { width, height: 740 });
      await s.go(COUNTER, 2_500);
      await s.shot('tiles', true);
      same(`counter at ${width}: what leaves its tile`, await spills(s, 'main li'), []);
      await noSideways(s, `counter at ${width}`);
      await s.dish('Schezwan Hakka Noodles');
      await s.shot('sizes');
      same(`counter at ${width}: what leaves the sizes`, await spills(s, 'dialog[open] button'), []);
    }
    for (const [name, size] of [['tall', { width: 1080, height: 1920 }], ['wide', { width: 1280, height: 800 }]]) {
      const k = await kiosk(`kiosk-${name}`, size);
      await k.shot('start');
      same(`kiosk ${name}: what leaves the first slip`, await spills(k, '.ok-print'), []);
      await startKiosk(k);
      await k.shot('list');
      same(`kiosk ${name}: what leaves its row`, await spills(k, '.od-dish, .od-special'), []);
      await noSideways(k, `kiosk ${name}`);
    }
  },

  /** What a screen reader is given, as names and text in order. */
  async heard() {
    await deals(happy(20, ['masala-chai'], '12:00', '18:00'));
    const g = await phone('guest'), c = await Device.open('counter');
    await c.go(COUNTER, 2_500);
    await sleep(1_000);
    // The row's own part of what a screen reader gets: all of the page's comes without dishes that were never in view.
    const row = await g.page.evaluateHandle(() => [...document.querySelectorAll('.od-dish')].find((e) => /Masala chai/.test(e.innerText)).querySelector('.od-dish-foot'));
    await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await sleep(500);
    const cdp = g.page._client();
    const { node } = await cdp.send('DOM.describeNode', { objectId: row.remoteObject().objectId });
    const { nodes } = await cdp.send('Accessibility.queryAXTree', { backendNodeId: node.backendNodeId });
    const said = nodes.filter((n) => !n.ignored && n.role?.value === 'StaticText').map((n) => n.name.value).join('|');
    yes(`the phone says it in one breath (${said.slice(0, 200)})`, /₹20[\s|]+instead of[\s|]+₹30[\s|]+until[\s|]+6 pm/.test(said));
    const tile = (await c.page.accessibility.snapshot()).children.flatMap(function all(n) { return [n, ...(n.children ?? []).flatMap(all)]; }).find((n) => n.role === 'button' && /Masala chai/.test(n.name));
    yes(`the counter's tile (${tile?.name})`, /₹20 instead of ₹30 until 6 pm/.test(tile?.name ?? ''));
    const look = await g.page.evaluate(() => {
      const row = [...document.querySelectorAll('.od-dish')].find((e) => /Masala chai/.test(e.innerText)), other = [...document.querySelectorAll('.od-dish')].find((e) => /Bhel puri/.test(e.innerText));
      const s = (e) => { const c = getComputedStyle(e); return { size: c.fontSize, weight: c.fontWeight, color: c.color, line: c.textDecorationLine, back: c.backgroundColor, border: c.borderTopWidth }; };
      return { now: s(row.querySelector('.od-price')), other: s(other.querySelector('.od-price')), was: s(row.querySelector('s')), tag: s([...row.querySelectorAll('span')].filter((e) => /^until/.test(e.innerText)).at(-1)), chilli: s(document.querySelector('.od-add')) };
    });
    note(`how it looks: ${JSON.stringify(look)}`);
    same('the new price is as big as any price', look.now.size, look.other.size);
    yes('the old price is struck through and another colour', /line-through/.test(look.was.line) && look.was.color !== look.now.color);
    yes('the tag has an outline and no fill', parseFloat(look.tag.border) > 0 && /rgba\(0, 0, 0, 0\)|transparent/.test(look.tag.back));
  },
};

const named = (d, match) => d.page.evaluate((source) => [...document.querySelectorAll('li button')].map((e) => e.innerText.trim().split('\n')[0]).find((text) => new RegExp(source, 'i').test(text)), match.source);

async function endsFor(open, go) {
  await deals(happy(10, ['masala-chai'], '13:00', '13:20'), combo(90, ['bhel'], ['vada-pav']));
  const orderOpen = await open('order-open'), sheetOpen = await open('sheet-open'), listOpen = await open('list-open');
  for (const d of [orderOpen, sheetOpen, listOpen]) await go(d);
  await orderOpen.tap(['Add Masala chai']);
  await openOrder(orderOpen);
  same('the order before the end', await total(orderOpen), 10);
  await openDish(sheetOpen, 'Masala chai');
  await later(16 * MINUTE);
  const began = Date.now();
  await until(() => listOpen.page.evaluate(() => document.body.innerText), (text) => !/until 1:20 pm/.test(text), 60_000);
  const took = (Date.now() - began) / 1_000;
  note(`the list went back after ${Math.round(took)} s`);
  yes('within half a minute, and a little for the reply', took <= 34);
  await sleep(NEXT_LOOK - Math.min(took * 1_000, NEXT_LOOK));
  for (const d of [orderOpen, sheetOpen, listOpen]) {
    const words = await row(d, 'Masala chai');
    yes(`${d.name}: the row is back (${words})`, /₹30/.test(words) && !/until|instead|₹10(?!\d)/.test(words));
    yes(`${d.name}: the combo is still there`, /₹90 with Vada pav/.test(await row(d, 'Bhel puri')));
  }
  await orderOpen.shot('after');
  const text = await orderText(orderOpen);
  yes(`the order says so (${text.slice(-200)})`, text.includes('Prices changed while you were choosing'));
  same('its total and its button', [await total(orderOpen), await placeButton(orderOpen)], [30, 'Place order for ₹30']);
  const sheet = await inSheet(sheetOpen);
  await sheetOpen.shot('sheet-after');
  yes(`the dish's sheet followed (${sheet.slice(0, 160)})`, /Add to order ₹30(?!\d)/.test(sheet) && !/until|instead/.test(sheet));
  await orderOpen.tap(['Place order for ₹30']);
  await placed(1);
  same('the order is placed at the price it named', latest()?.totalPaise, 3_000);
}

const asked = process.argv.slice(2);
mkdirSync(`${WORK}shots`, { recursive: true });
await begin();
try {
  for (const id of asked.length > 0 ? asked : Object.keys(CHECKS)) {
    [wrong, notes] = [[], []];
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
    console.log(`${outcome} ${id} (${Math.round((Date.now() - began) / 1_000)} s, ${await passed('')} requests)`);
    for (const text of wrong) console.log(`   - ${text}`);
    for (const text of notes) console.log(`     ${text}`);
  }
} finally {
  await end();
}
