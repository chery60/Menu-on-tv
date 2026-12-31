// Stock on a 360px phone, from nothing: the first five ingredients, then a day of selling, counting and running low, as an owner,
// as staff on another phone and as another restaurant's owner (MT-116). Needs a fresh café (seed.mjs) on BASE that never had stock,
// with the low stock card on Today. The figures are worked out by hand.
import { createHash } from 'node:crypto';
import { check, done, launch, person, plain, BASE } from './look.mjs';
const browser = await launch();
const W = 360, H = 740;
const owner = await person(browser, 'o', W, H);
const staff = await person(browser, 's', W, H);
const other = await person(browser, 'b', W, H);
const has = (text, ...wanted) => wanted.filter((one) => (one instanceof RegExp ? !one.test(text) : !text.includes(one)));
const says = async (who, name, ...wanted) => { const text = await who.text(); const missing = has(text, ...wanted); check(name, missing.length === 0, `missing ${JSON.stringify(missing.map(String))} in: ${text.slice(0, 600)}`); return text; };
const fits = async (who, name) => { const { sideways, outside, cut, small } = await who.fit(); const tiny = small.filter((one) => !/^input “” 20×20$/.test(one)); check(`${name} fits a 360px phone`, sideways <= 0 && !outside.length && !cut.length && !tiny.length, { sideways, outside, cut, small: tiny }); };
const type = async (who, selector, text) => { await who.page.click(selector, { count: 3 }); await who.page.keyboard.type(text); };
/** The unit switch beside a box: 0 for kg or litre, 1 for g or ml. */
const unit = (who, box, index) => who.page.evaluate((name, i) => document.querySelectorAll(`input[name="${name}-unit"]`)[i].click(), box, index);

/* ---- Before anyone starts ---- */
await staff.open('/studio/stock');
await says(staff, 'Staff before an owner starts are told who sets it up', 'An owner sets up stock.');
await fits(staff, 'Stock for staff before it starts');

/* ---- Check 1: the first five, ten dishes ---- */
let taps = 0, typed = 0;
const began = Date.now();
const touch = async (words) => { taps += 1; await owner.tap(words); };
const fill = async (box, number, small) => { taps += 1; typed += number.length; await type(owner, box, number); if (small !== undefined) { taps += 1; await unit(owner, box.slice(1), small); } };
await owner.open('/studio/menu');
await touch('Stock');
await says(owner, 'The first question', 'What do you run out of?', 'Pick five or fewer. You can stop any time.');
const FIVE = [
  ['Paneer', ['1.2'], ['300', 1], ['Paneer tikka roll'], ['100'], 'Paneer is set: 1.2 kg left, in 1 dish.'],
  ['Milk', ['20'], ['5'], ['मसाला चाय', 'Adrak elaichi chai', 'Kesar badam milk'], ['120'], 'Milk is set: 20 litres left, in 3 dishes.'],
  ['Bread', ['60'], ['12'], ['Vada pav', 'Bun maska'], ['1'], 'Bread is set: 60 pieces left, in 2 dishes.'],
  ['Potato', ['8'], ['2'], ['Samosa', 'Vada pav', 'Aloo tikki chaat'], ['90'], 'Potato is set: 8 kg left, in 3 dishes.'],
  ['Coffee', ['1'], ['200', 1], ['Filter coffee', 'Cold coffee'], ['12'], 'Coffee is set: 1 kg left, in 2 dishes.'],
];
for (const [index, [name, count, warn, dishes, each, set]] of FIVE.entries()) {
  await touch(name);
  await says(owner, `${name}: how much is there`, name === 'Bread' ? 'How many pieces of bread are there now?' : `How much ${name.toLowerCase()} is there now?`, 'Warn me at', "I'll count later");
  if (index === 0) {
    check('the amount’s box is ready to type in', await owner.page.evaluate(() => document.activeElement?.id === 'count' && document.activeElement.inputMode === 'decimal'));
    await fits(owner, 'The amount');
  }
  typed += count[0].length;
  await owner.page.keyboard.type(count[0]);
  await fill('#warn', ...warn);
  await touch('Next');
  if (index === 0) {
    const ticked = await owner.page.evaluate(() => document.querySelectorAll('input[type=checkbox]:checked').length);
    check('nothing is ticked for the owner', ticked === 0, ticked);
  }
  for (const dish of dishes) await touch(dish);
  await fill('#each', ...each);
  if (index === 0) { await says(owner, 'It says how many that makes', '1.2 kg makes about 12.'); await fits(owner, 'The dishes'); await owner.shot('stock-dishes'); }
  if (name === 'Milk') {
    // The usual slip: 120 on litres.
    await unit(owner, 'each', 0);
    await owner.tap('Save');
    await says(owner, '120 litres in one glass is asked about, and not saved', 'Did you mean 120 ml in one?', 'Yes, 120 ml', 'No, 120 litres', 'Which dishes use milk?');
    await fits(owner, 'Did you mean');
    await owner.shot('stock-did-you-mean');
    await owner.tap('Yes, 120 ml');
    await says(owner, 'and Yes makes it 120 ml', '20 litres makes about 166.');
  }
  await touch('Save');
  await says(owner, `${name} is set, and the question is back`, set, 'What do you run out of?');
  if (index === 1) {
    // Check 2: they leave here.
    await owner.open('/studio');
    await owner.open('/studio/stock');
    await says(owner, 'Leave after the second: both are there on return', 'Paneer', '1.2 kg', 'Milk', '20 litres');
    await owner.tap('Add an ingredient');
  }
}
const seconds = Math.round((Date.now() - began) / 1000);
console.log(`      five ingredients: ${taps} taps, ${typed} digits, ${seconds} s for a script. No person was timed.`);
check('five ingredients took numbers only, and well under five minutes of work', seconds < 150, seconds);
await owner.tap('Done');
await says(owner, 'The list by name', 'Bought', 'Wasted', 'Count', /Bread.*60 pieces.*Coffee.*1 kg.*Milk.*20 litres.*Paneer.*1\.2 kg.*Potato.*8 kg/);
await fits(owner, 'The list');
await owner.shot('stock-list');

/* ---- A price and a cost: check 13 ---- */
const href = (who, name) => who.page.evaluate((wanted) => [...document.querySelectorAll('main a')].find((a) => a.innerText.includes(wanted))?.getAttribute('href'), name);
const paneer = await href(owner, 'Paneer');
await owner.open(paneer);
await says(owner, 'An ingredient’s own page', 'Paneer', '1.2 kg', 'Warns at 300 g.', 'Paneer tikka roll', '100 g', 'The last 30 days.', /Counted .*owner@example\.com 1\.2 kg/);
await fits(owner, 'An ingredient');
await owner.shot('stock-paneer');
await type(owner, '#settings-price', '400');
await owner.tap('Save');
await owner.open('/studio/stock/add');
await owner.tap('Something else');
await type(owner, '#ingredient-name', 'Bun');
await owner.tap('piece');
await owner.tap('Next');
await owner.tap("I'll count later");
await type(owner, '#dish-search', 'roll');
await owner.tap('Paneer tikka roll');
await type(owner, '#each', '1');
await owner.tap('Save');
await owner.open('/studio/stock');
await says(owner, 'One nobody counted says so (check 18)', /Bun.*Not counted yet/);
const bun = await href(owner, 'Bun');
const roll = '/studio/stock/dish/paneer-roll';
await owner.open(roll);
await says(owner, 'A dish with one price missing asks for it, with no amount', 'Add a price for bun');
await owner.open(bun);
await type(owner, '#settings-price', '8.50');
await owner.tap('Save');
await owner.open(roll);
await says(owner, '100 g at ₹400 a kg and 1 bun at ₹8.50 is ₹48.50 (check 13)', '₹48.50 for what', 'Only what you', 'Sells for ₹');
await fits(owner, 'A dish');
await owner.shot('stock-dish');

/* ---- Selling: checks 3, 8, 11 ---- */
const post = (path, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (path) => fetch(BASE + path).then((r) => r.json());
const KITCHEN = `/api/kitchen/${'kitchen'.padEnd(43, 'x')}`, KIOSK = `/api/kiosk/${'kiosk'.padEnd(43, 'x')}`, TV = 'main'.padEnd(43, 'x');
const LINK = createHash('sha256').update('t5').digest('hex').slice(0, 22);
const menuDish = (menu) => menu.data.categories.flatMap((c) => c.dishes).find((dish) => dish.id === 'paneer-roll');
await get(`${KITCHEN}/board`);
const PRICE = menuDish(await get(`/api/t/${LINK}/menu`)).prices?.[0]?.paise ?? 14_000;
async function sell(quantity) {
  const placed = await post(`/api/t/${LINK}/orders`, { secret: createHash('sha256').update(String(Math.random())).digest('base64url'), service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: 'paneer-roll', size: '', quantity, note: '' }], seenTotalPaise: PRICE * quantity });
  if (placed.status !== 201) throw new Error(`Refused: ${JSON.stringify(placed)}`);
  const { data: board } = await get(`${KITCHEN}/board`);
  const ticket = board.tickets.find((one) => one.number === placed.data.number);
  const started = await post(`${KITCHEN}/moves`, { type: 'start', lineIds: ticket.lines.map((line) => line.id) });
  return started.status;
}
check('8 rolls are ordered and started', (await sell(8)) === 200);
await new Promise((resolve) => setTimeout(resolve, 800));
await owner.open('/studio');
check('at 400 g, above the mark, Today says nothing', !/Running low/.test(await owner.text()));
await sell(1);
await new Promise((resolve) => setTimeout(resolve, 800));
await staff.open('/studio');
await says(staff, 'Staff see what is low on Today too', 'Paneer is low: 300 g left.');
await owner.open('/studio');
await says(owner, 'At its mark, Today says so with the dish’s name (check 8)', 'Running low.', 'Paneer is low: 300 g left. Used in Paneer tikka roll', 'Mark 1 dish sold out');
check('the card fits a 360px phone', await owner.page.evaluate(() => { const card = document.querySelector('[aria-labelledby=low-title]'); return [card, ...card.querySelectorAll('*')].every((e) => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline') && [...card.querySelectorAll('button, a')].every((e) => e.getBoundingClientRect().height >= 43.5); }));
await owner.shot('stock-today');
const tvPage = await (await browser.createBrowserContext()).newPage();
await tvPage.setViewport({ width: 1280, height: 720 });
await tvPage.goto(`${BASE}/s/${TV}`);
await tvPage.bringToFront();
const everywhere = async () => {
  const bundle = JSON.stringify(await get(`/api/s/${TV}/bundle`));
  const at = bundle.indexOf('"paneer-roll"');
  return { phone: menuDish(await get(`/api/t/${LINK}/menu`)).soldOut, kiosk: menuDish(await get(`${KIOSK}/menu`)).soldOut, tv: /"soldOut":true/.test(bundle.slice(at, at + 600)) };
};
check('before the tap it sells everywhere', Object.values(await everywhere()).every((gone) => gone === false), await everywhere());
await owner.page.bringToFront();
await owner.tap('Mark 1 dish sold out');
await says(owner, 'After the tap it says so, with Undo', '1 dish is sold out until tomorrow.', 'Undo');
await owner.shot('stock-today-sold-out');
check('it is sold out on the TV, the QR menu and the kiosk', Object.values(await everywhere()).every((gone) => gone === true), await everywhere());
await owner.tap('Undo');
await new Promise((resolve) => setTimeout(resolve, 500));
check('Undo brings it back everywhere', Object.values(await everywhere()).every((gone) => gone === false), await everywhere());
await sell(7);
await new Promise((resolve) => setTimeout(resolve, 800));
await owner.open(paneer);
await says(owner, 'Below zero is shown with its message, and the dish was still ordered (check 11)', '−400 g', 'More was used than we know about. Did you buy some? Count it.', /Used in dishes.*−1\.6 kg/);
await fits(owner, 'An ingredient below zero');
await owner.shot('stock-below-zero');

/* ---- Two phones count: checks 9 and 10 ---- */
await owner.open(paneer);
await owner.tap('Count');
await type(owner, 'main input[inputmode]', '3');
await owner.tap('Save');
await says(owner, 'A count sets it', '3 kg');
for (const who of [owner, staff]) { await who.open('/studio/stock'); await who.tap('Count'); }
await says(owner, 'Count says what we expect', 'We think 3 kg');
await fits(owner, 'Count');
await owner.shot('stock-count');
const boxOf = (who, name) => who.page.evaluate((wanted) => `#${CSS.escape([...document.querySelectorAll('main input[inputmode]')].find((i) => i.getAttribute('aria-label')?.startsWith(wanted)).id)}`, name);
await type(staff, await boxOf(staff, 'Paneer'), '2');
await staff.tap('Save 1');
await says(staff, 'The first phone saves 2 kg', /Paneer.*2 kg/);
await type(owner, await boxOf(owner, 'Paneer'), '2.5');
await type(owner, await boxOf(owner, 'Milk'), '18');
await owner.tap('Save 2');
await says(owner, 'The other is told before its 2.5 kg replaces it (check 10)', 'Someone counted this', '2 kg', 'Use mine', 'Keep theirs');
await owner.shot('stock-newer-count');
await fits(owner, 'Being told of a newer count');
check('what it typed is still there', (await owner.page.evaluate(() => [...document.querySelectorAll('main input[inputmode]')].map((i) => i.value).filter(Boolean).join(' '))).includes('2.5'));
await owner.tap('Use mine');
await owner.tap('Save');
await says(owner, 'and then replaces it', /Milk.*18 litres.*Paneer.*2\.5 kg/);
await owner.open(paneer);
await says(owner, 'Both are listed, with who made them', /Counted[^+]*owner@example\.com 2\.5 kg.*Counted[^+]*staff@example\.com 2 kg/);
await staff.open(paneer);
const seen = await says(staff, 'Staff read You and Owner', /Counted[^+]*Owner 2\.5 kg.*Counted[^+]*You 2 kg/);
check('and no address', !seen.includes('@'), seen);

/* ---- Bought and wasted, a slip, and no internet ---- */
await staff.tap('Bought');
await type(staff, 'main input[inputmode]', '1.5');
await staff.tap('Save');
await says(staff, 'What staff bought is added', '4 kg');
await owner.open('/studio/stock');
await owner.tap('Wasted');
await type(owner, await boxOf(owner, 'Bread'), '0.5');
await owner.tap('Save 1');
await says(owner, 'Half a piece is refused and says why (check 15)', 'Count whole pieces');
await type(owner, await boxOf(owner, 'Bread'), '6');
await owner.page.setOfflineMode(true);
await owner.tap('Save 1');
await owner.shot('stock-not-saved');
await says(owner, 'Without a connection it says it didn’t save', /try again/i);
check('and keeps what was typed', (await owner.page.evaluate(() => [...document.querySelectorAll('main input[inputmode]')].map((i) => i.value).filter(Boolean).join(' '))) === '6');
await owner.page.setOfflineMode(false);
await owner.tap('Save 1');
await says(owner, 'and saves once it is back', /Bread.*54 pieces/);
owner.errors.length = 0;

/* ---- Staff's browser: check 14 ---- */
await staff.open('/studio/stock');
await fits(staff, 'Stock for staff');
await staff.shot('stock-staff');
const sent = [];
for (const path of ['/studio/stock', paneer, `${paneer}?do=bought`, '/studio', '/studio/menu', roll, '/studio/stock/add']) {
  for (const headers of [{}, { rsc: '1' }]) {
    const reply = await fetch(BASE + path, { headers: { cookie: `mt_session=${'s'.repeat(43)}`, ...headers } });
    sent.push([path, await reply.text()]);
  }
}
const LEAK = /pricePaise\\?":(40000|850)\b|"?uses\\?":\[|cost\\?":\{|48\.50|needs-price|Price for one|ingredientId\\?":[^}]*amount\\?":(100|120|90|12|1)\b/;
const leaks = sent.filter(([, text]) => LEAK.test(text)).map(([path, text]) => `${path}: ${LEAK.exec(text)[0]}`);
check('nothing sent to staff holds a price, a cost or a recipe amount', leaks.length === 0, leaks);
const own = await fetch(BASE + '/studio/stock', { headers: { cookie: `mt_session=${'o'.repeat(43)}` } }).then((r) => r.text());
check('(and the same search finds them in what the owner is sent)', LEAK.test(own));
for (const path of [roll, '/studio/stock/add']) { await staff.open(path); check(`staff can’t open ${path}`, !/How much|What goes in one|What do you run out of/.test(await staff.text()), (await staff.text()).slice(0, 200)); }

/* ---- Another restaurant: check 20 ---- */
await other.open(paneer);
check('another restaurant’s owner can’t open it', !/2\.5 kg|4 kg|Paneer tikka/.test(await other.text()), (await other.text()).slice(0, 200));
await other.open('/studio/stock');
check('and sees none of it', !/Paneer|Bread/.test((await other.text()).replace(/Milk litre.*Coffee kg/, '')), (await other.text()).slice(0, 200));

/* ---- Stop tracking asks first ---- */
await owner.open(bun);
await owner.tap('Stop tracking');
await says(owner, 'Stop tracking asks first and names the dish', 'Stop tracking Bun?', 'Paneer tikka roll');
await owner.shot('stock-stop');

const wide = await person(browser, 'o', 1280, 800);
await wide.open('/studio/stock');
await wide.shot('stock-list-wide');
await wide.open(paneer);
await wide.shot('stock-paneer-wide');
for (const [name, who] of [['owner', owner], ['staff', staff]]) check(`no errors in the ${name}’s browser`, who.errors.filter((e) => !/404/.test(e)).length === 0, who.errors);
await done(browser);
