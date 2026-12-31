// Moving orders to another table on a 375px phone (MT-103), beside the guest's page, the kitchen display and a second phone.
// Needs a fresh café (seed.mjs) on BASE. Every total is a number of paneer rolls at the menu's price.
import { createHash, randomBytes } from 'node:crypto';
import { BASE, check, done, launch, person, reads } from './look.mjs';
const browser = await launch();
const owner = await person(browser, 'o', 375, 812);
const staff = await person(browser, 's', 375, 812);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const says = (who, name, ...wanted) => reads(() => who.text(), name, wanted);
/** The open sheet's words. */
const sheet = (who) => who.page.evaluate(() => { const open = [...document.querySelectorAll('dialog[open], [role=dialog]')].at(-1); return (open?.innerText ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim(); });
const sheetSays = (who, name, ...wanted) => reads(() => sheet(who), name, wanted);
const link = (n) => createHash('sha256').update(`t${n}`).digest('hex').slice(0, 22);
const KITCHEN = 'kitchen'.padEnd(43, 'x');
const json = (path, body) => fetch(BASE + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const menu = (await json(`/api/t/${link(1)}/menu`)).data.categories.flatMap((c) => c.dishes);
const PRICE = menu.find((dish) => dish.id === 'paneer-roll').prices?.[0]?.paise ?? 14_000;
const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN')}`;
async function place(table, quantity = 1) {
  const secret = randomBytes(32).toString('base64url');
  await json(`/api/kitchen/${KITCHEN}/board`);
  const reply = await json(`/api/t/${link(table)}/orders`, { secret, service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: 'paneer-roll', size: '', quantity, note: '' }], seenTotalPaise: PRICE * quantity });
  if (!reply.data) throw new Error(JSON.stringify(reply));
  return { secret, number: reply.data.number };
}
const at = async ({ secret }) => (await json(`/api/o/${secret}`)).data.table;
const shot = (who, name) => who.page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

const [one, two, three] = [await place(9), await place(9, 2), await place(9)];
await place(10);
const guest = await person(browser, null, 375, 812);
await guest.open(`/o/${one.secret}`);
await says(guest, 'the guest sits at Table 9', 'Table 9');
const kitchen = await person(browser, null, 1280, 800);
await kitchen.open(`/k/${KITCHEN}`);
await wait(1_500);
console.log(`      the display opens with: ${(await kitchen.text()).slice(0, 200)}`);

/* Checks 14, 2 and 4: all three, from Orders, to a table that owes money. */
await owner.page.bringToFront();
await owner.open('/studio/orders');
let taps = 0;
const touch = async (words) => { taps += 1; await owner.tap(words); };
/** What a person would tap to open an order. */
const nameOf = async (who, { number }) => {
  const found = await who.page.evaluate((n) => [...document.querySelectorAll('main button, main a')].map((e) => (e.getAttribute('aria-label') ?? e.innerText).replace(/\s+/g, ' ').trim()).find((name) => new RegExp(`(^|[^0-9₹])${n}([^0-9]|$)`).test(name) && !/pay for|take payment/i.test(name)), number);
  if (!found) throw new Error(`No order ${number} to open: ${(await who.text()).slice(0, 900)}`);
  return found.replace(/[’‘]/g, "'");
};
await touch(await nameOf(owner, one));
await shot(owner, 'move-order');
await touch('Move to another table');
await sheetSays(owner, 'it asks which orders', 'What moves?', `All 3 orders at Table 9 ${rupees(PRICE * 4)}`, `Only order ${one.number} ${rupees(PRICE)}`, 'Where are they now?', 'Pick a table', 'Keep them at Table 9');
await sheetSays(owner, 'a table that owes says so', `Table 10 ${rupees(PRICE)} to pay`, /Table 8/);
check('Table 9 isn’t one to pick', await owner.page.evaluate(() => ![...document.querySelectorAll('input[name=table]')].some((i) => /^Table 9\b/.test(i.closest('label').innerText))));
await touch('Table 10');
await sheetSays(owner, 'told first that it will be one bill (4)', `Table 10 already has ${rupees(PRICE)} to pay. It will be one bill.`, 'Move 3 orders to Table 10');
const seen = await owner.page.evaluate(() => { const open = [...document.querySelectorAll('dialog[open], [role=dialog]')].at(-1); const cells = [...open.querySelectorAll('input[name=table]')].map((i) => i.closest('label').getBoundingClientRect()); const button = open.querySelector('button[type=submit]').getBoundingClientRect(); return { low: Math.min(...cells.map((c) => c.height)), across: cells.filter((c) => Math.abs(c.top - cells[0].top) < 2).length, inView: button.bottom <= innerHeight && button.top >= 0, sideways: document.documentElement.scrollWidth - innerWidth, wide: open.scrollWidth - open.clientWidth }; });
check('three across, 56px high, the button in view, nothing sideways', seen.low >= 56 && seen.across === 3 && seen.inView && seen.sideways <= 0 && seen.wide <= 0, seen);
await shot(owner, 'move-picker');
const moved = Date.now();
await touch('Move 3 orders to Table 10');
check(`five taps or fewer from Orders (14): ${taps}`, taps <= 5);
await says(owner, 'it says what happened, and there is one group (2, 4)', '3 orders are now at Table 10.', rupees(PRICE * 5));
check('and nothing is left at Table 9', !(await owner.text()).includes('Table 9'), (await owner.text()).slice(0, 700));
await owner.shot('move-after');
await guest.page.bringToFront();
let took = null;
while (took === null && Date.now() - moved < 20_000) { if ((await guest.text()).includes('Table 10')) took = Date.now() - moved; else await wait(250); }
check(`the guest’s page follows within 10 seconds (1): ${took} ms`, took !== null && took < 10_000);
await says(guest, 'and tells the guest what to do', "You're at Table 10 now. To order more, scan the code on that table.");
await guest.shot('move-guest');
check('the guest’s page fits', (await guest.fit()).sideways <= 0);
await kitchen.page.bringToFront();
let board = '';
while (!board.includes('Was Table 9') && Date.now() - moved < 25_000) { board = await kitchen.text(); await wait(250); }
check('the display says Table 10 and Was Table 9 (1)', board.includes('Table 10') && (board.match(/Was Table 9/g) ?? []).length === 3, board.slice(0, 900));
await shot(kitchen, 'move-kitchen');

/* Checks 3 and 7: the same order on two phones. */
for (const who of [owner, staff]) { await who.page.bringToFront(); await who.open('/studio/orders'); await who.tap(await nameOf(who, two)); await who.tap('Move to another table'); await who.tap(`Only order ${two.number}`); }
await owner.page.bringToFront();
await owner.tap('Table 12');
await staff.page.bringToFront();
await staff.tap('Table 11');
await staff.tap(`Move order ${two.number} to Table 11`);
await says(staff, 'staff move only one (3)', `Order ${two.number} is now at Table 11.`);
await owner.page.bringToFront();
await wait(1_500);
await shot(owner, 'move-late');
if ((await sheet(owner)).includes(`Move order ${two.number} to Table 12`)) await owner.tap(`Move order ${two.number} to Table 12`);
await sheetSays(owner, 'the slower phone is told, sees where it is now, and must pick again', `Order ${two.number}, Table 11`, 'Pick a table');
console.log(`      it says: ${(await sheet(owner)).slice(-260)}`);
await shot(owner, 'move-late');
check('it ends at one table (7)', (await at(two)) === 'Table 11', await at(two));

/* Check 6: a payment sheet open for Table 10 while one of its orders leaves. */
await owner.open('/studio/orders');
const paying = await owner.page.evaluate(() => { const b = [...document.querySelectorAll('main button, main a')].find((e) => /Take payment/.test(e.innerText) && /Table 10/.test(e.closest('li, article, section')?.innerText ?? '')); b.click(); return b.innerText; });
await wait(1_200);
console.log(`      the payment sheet, by "${paying.replace(/\s+/g, ' ')}": ${(await sheet(owner)).slice(0, 400)}`);
await staff.page.bringToFront();
await staff.open('/studio/orders');
await staff.tap(await nameOf(staff, three));
for (const words of ['Move to another table', `Only order ${three.number}`, 'Table 8', `Move order ${three.number} to Table 8`]) await staff.tap(words);
const bills = async () => { await staff.open('/studio/orders/bills'); return staff.text(); };
const before = await bills();
await owner.page.bringToFront();
await shot(owner, 'move-paying');
await owner.tap('Cash');
const record = /Record ₹[\d,]+/.exec(await sheet(owner))?.[0];
await owner.tap(record);
await wait(1_000);
console.log(`      and after the tap: ${(await sheet(owner)).slice(0, 500)}`);
await shot(owner, 'move-paying-after');
await sheetSays(owner, 'the payment is refused, with the way on (6)', 'Check the new total', 'Show what changed');
await owner.tap('Show what changed');
await sheetSays(owner, 'and the new total shows', 'Payment, Table 10', `To pay ${rupees(PRICE * 2)}`);
check(`“${record}” took nothing (6)`, before.length > 100 && (await bills()) === before && (await at(three)) === 'Table 8', [before.slice(0, 200), (await bills()).slice(0, 200)]);

/* Check 5: a paid one has no button, and says why. */
const paid = await place(12);
const { data: now } = await json(`/api/kitchen/${KITCHEN}/board`);
await json(`/api/kitchen/${KITCHEN}/moves`, { type: 'paid', orderId: now.tickets.find((t) => t.number === paid.number).orderId, amountPaise: PRICE, method: 'cash', key: randomBytes(32).toString('base64url') });
await owner.open('/studio/orders');
await owner.tap(await nameOf(owner, paid));
const paidSheet = await sheetSays(owner, 'a paid order says why it stays (5)', 'Paid, so it stays at Table 12.', 'tell the kitchen where to take it.');
check('and has no button', !paidSheet.includes('Move to another table'));
await shot(owner, 'move-paid');

/* Check 12, back again; then 9, a new order from Table 9's card. */
await staff.page.bringToFront();
await staff.open('/studio/orders');
await staff.tap(await nameOf(staff, one));
for (const words of ['Move to another table', `Only order ${one.number}`, 'Table 9', `Move order ${one.number} to Table 9`]) await staff.tap(words);
await kitchen.page.bringToFront();
await wait(4_000);
check('back at Table 9, the display no longer says it was moved (12)', ((await kitchen.text()).match(/Was Table 9/g) ?? []).length === 2 /* orders 8 and 9 are still away */, (await kitchen.text()).slice(0, 700));
check('a new order from Table 9’s card is at Table 9 (9)', (await at(await place(9))) === 'Table 9');

/* Check 11: no internet, no button. */
await staff.page.bringToFront();
await staff.open('/studio/orders');
await staff.tap(await nameOf(staff, one));
await sheetSays(staff, 'with internet the button is there', 'Move to another table');
await staff.page.setOfflineMode(true);
await wait(12_000);
const cut = `${await sheet(staff)} ${await staff.text()}`;
await shot(staff, 'move-offline');
check('without internet there is no way to move one (11)', !cut.includes('Move to another table'), cut.slice(0, 600));
await staff.page.setOfflineMode(false);
for (const [name, who] of [['owner', owner], ['guest', guest], ['kitchen', kitchen]]) check(`no errors in the ${name}’s browser`, who.errors.length === 0, who.errors);
await done(browser);
