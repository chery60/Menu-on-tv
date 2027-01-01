// A payment taken in a cut waits on this phone for two of a table's orders. Until it is sent they can't be moved from this phone
// (MT-103); another phone moves one meanwhile; once it is sent there is one bill (check 11). Needs a fresh café (seed.mjs) on BASE.
import { createHash, randomBytes } from 'node:crypto';
import { BASE, check, done, launch, person, reads } from './look.mjs';
const browser = await launch();
const staff = await person(browser, 's', 375, 812);
const owner = await person(browser, 'o', 375, 812);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sheet = (who) => who.page.evaluate(() => { const open = [...document.querySelectorAll('dialog[open]')].at(-1); return (open?.innerText ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim(); });
const KITCHEN = 'kitchen'.padEnd(43, 'x');
const json = (path, body) => fetch(BASE + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const link = createHash('sha256').update('t9').digest('hex').slice(0, 22);
const dish = (await json(`/api/t/${link}/menu`)).data.categories.flatMap((c) => c.dishes).find((one) => one.id === 'paneer-roll');
const PRICE = dish.prices?.[0]?.paise ?? 14_000;
const place = async () => {
  await json(`/api/kitchen/${KITCHEN}/board`);
  const secret = randomBytes(32).toString('base64url');
  const reply = await json(`/api/t/${link}/orders`, { secret, service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: 'paneer-roll', size: '', quantity: 1, note: '' }], seenTotalPaise: PRICE });
  return { secret, number: reply.data.number };
};
const at = async ({ secret }) => (await json(`/api/o/${secret}`)).data.table;
const [one, two] = [await place(), await place()];
const nameOf = async (who, { number }) => (await who.page.evaluate((n) => [...document.querySelectorAll('main button, main a')].map((e) => (e.getAttribute('aria-label') ?? e.innerText).replace(/\s+/g, ' ').trim()).find((name) => name === `Change order ${n}`), number)) ?? null;
const billsPage = async () => { await owner.page.bringToFront(); await owner.open('/studio/bills'); return owner.text(); };
const before = await billsPage();

// What is sent to record a sale made without internet is held up, though the rest of the internet is back.
let hold = true;
await staff.page.setRequestInterception(true);
staff.page.on('request', (request) => (hold && request.method() === 'POST' && request.url().includes('/api/studio/offline') ? request.abort() : request.continue()));
await staff.page.bringToFront();
await staff.open('/studio/orders');
await wait(2_000);
await staff.page.evaluate(() => [...document.querySelectorAll('main button')].find((b) => /Table 9/.test(b.innerText) && /Take payment/.test(b.innerText)).click());
await wait(800);
await staff.tap('Cash');
await staff.page.setOfflineMode(true);
await staff.tap(/Record ₹[\d,]+/.exec(await sheet(staff))[0]);
await reads(async () => `${await sheet(staff)} ${await staff.text()}`, 'the payment is saved on this device', [/saved on this device/i]);
await staff.page.screenshot({ path: `${process.env.SHOTS}/move-waiting-saved.png` });
await wait(2_000);
console.log(`      after it is saved the phone is at ${staff.page.url()}`);
await staff.page.setOfflineMode(false);
await wait(5_000);
console.log(`      and with internet at ${staff.page.url()}`);
await staff.open('/studio/orders');
await wait(2_500);
console.log(`      with internet, the payment still waiting: ${(await staff.text()).slice(0, 900)}`);
await staff.page.screenshot({ path: `${process.env.SHOTS}/move-waiting.png`, fullPage: true });
for (const order of [one, two]) {
  const name = await nameOf(staff, order);
  if (!name) { check(`order ${order.number} has nothing to open it with, so it can’t be moved`, true); continue; }
  await staff.tap(name);
  const words = await sheet(staff);
  check(`order ${order.number} can’t be moved from this phone while its payment waits`, words.length > 0 && !words.includes('Move to another table'), words);
  console.log(`      its sheet: ${words.slice(0, 300)}`);
  await staff.page.keyboard.press('Escape');
  await wait(300);
}
/* Another phone doesn't know, and moves one. */
await owner.page.bringToFront();
await owner.open('/studio/orders');
await owner.tap(await nameOf(owner, two));
for (const words of ['Move to another table', `Only order ${two.number}`, 'Table 8', `Move order ${two.number} to Table 8`]) await owner.tap(words);
check('another phone can move it meanwhile', (await at(two)) === 'Table 8');
hold = false;
await staff.page.bringToFront();
await staff.open('/studio/orders');
await reads(() => staff.text().then((text) => (/Table [89] Order/.test(text) ? `still to pay: ${text.slice(0, 400)}` : 'nothing to pay')), 'once it is sent, neither has anything to pay', ['nothing to pay']);
await wait(1_500);
const after = await billsPage();
console.log(`      Bills before: ${before.slice(0, 420)}\n      and after: ${after.slice(0, 620)}`);
const bills = (text) => Number(/(\d+) bills\./.exec(text)?.[1]);
check('one bill more, for both (11)', bills(after) === bills(before) + 1 && after.includes(`₹${(2 * PRICE) / 100}`), [bills(before), bills(after)]);
await done(browser);
