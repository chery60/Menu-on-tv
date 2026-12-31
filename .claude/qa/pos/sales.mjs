// MT-117 and MT-94 in Chrome against seed.mjs's café (BASE) and one that opened today (QUIET). Figures come from expected.json, which the seed added up itself.
import { readFileSync } from 'node:fs';
import { BASE, check, done, launch, person, plain, SHOTS } from './look.mjs';
const expected = JSON.parse(readFileSync(`${process.env.DATA_DIR}expected.json`, 'utf8'));
const QUIET = process.env.QUIET ?? 'http://localhost:4375';
const LONG = 'Paneer tikka roll with mint chutney, extra cheese and pickled onions';
const rupees = (paise) => `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const browser = await launch();
const owner = await person(browser, 'o');
const fits = async (who, name) => {
  const { sideways, outside, cut, small } = await who.fit();
  check(`${name}: nothing scrolls sideways, is cut off or sits outside`, sideways <= 0 && outside.length === 0 && cut.length === 0, { sideways, outside, cut });
  if (small.length > 0) console.log(`NOTE  ${name}: under 44px: ${small.join(' | ')}`);
};
/** The five lines of the sum, the ways of paying and the average, each beside its own label. */
const agrees = async (who, name, sum) => {
  const text = await who.text();
  const after = (label, value) => text.includes(`${label} ${rupees(value)}`);
  for (const [label, value] of [['Dishes sold', sum.dishes], ['Discounts', -sum.off], ['Billed', sum.billed], ['Given back', -sum.back], ['Kept', sum.kept], ['Cash', sum.cash], ['UPI', sum.upi], ['Card', sum.card]]) check(`${name}: ${label} ${rupees(value)}`, after(label, value), text.slice(0, 700));
  if (sum.bills > 0) check(`${name}: ${sum.bills} bills, ${Math.round(sum.billed / sum.bills / 100)} on average`, text.includes(`${sum.bills} bills, ₹${Math.round(sum.billed / sum.bills / 100).toLocaleString('en-IN')} on average`), text.slice(0, 400));
  return text;
};

// 18. Today to "what sold most last week", counting taps.
await owner.open('/studio');
let taps = 0;
for (const words of ['Taken today', 'Week']) { await owner.tap(words); taps += 1; }
const arrow = await owner.page.evaluate(() => [...document.querySelectorAll('main a[href*="by=week"]')].map((a) => [a.getAttribute('aria-label') ?? a.innerText.trim(), a.getAttribute('href')]));
console.log('NOTE  links in the week bar:', JSON.stringify(arrow.slice(0, 5)));
const back = arrow.find(([, href]) => /on=2026-12-2[1-7]/.test(href));
await owner.page.click(`main a[href="${back[1]}"]`);
taps += 1;
await owner.settle();
const last = await agrees(owner, 'last week', expected.lastWeek);
check(`18: what sold most last week in ${taps} taps`, taps <= 4 && last.includes(`${LONG} brought in the most: ${rupees(expected.lastWeek.top[0][1])}`), last.slice(0, 500));
await fits(owner, '18: last week at 375');
await owner.shot('sales-last-week-375');

// 1, 2, 5, 6, 8, 10, 11 on the pages.
const pages = [
  ['today', '/studio/sales', expected.today], ['Thursday', '/studio/sales?by=day&on=2026-12-31', expected.thursday], ['a day with late bills', '/studio/sales?by=day&on=2026-12-30', expected.lateDay],
  ['only money given back', '/studio/sales?by=day&on=2026-12-29', expected.refundDay], ['this week', '/studio/sales?by=week&on=2027-01-01', expected.week], ['December', '/studio/sales?by=month&on=2026-12-15', expected.december], ['November', '/studio/sales?by=month&on=2026-11-25', expected.november],
];
for (const [name, address, sum] of pages) {
  check(`${name} opens`, (await owner.open(address)) === 200);
  const text = await agrees(owner, name, sum);
  await fits(owner, name);
  await owner.shot(`sales-${name.replaceAll(' ', '-')}-375`);
  check(`${name}: says it isn’t a tax report, and is called nothing like one (17)`, text.includes('They are not a tax report.') && !/GST|invoice|tax report(?!\.)/i.test(text), text.slice(-300));
  for (const [dish, paise] of sum.top.slice(0, 5)) check(`${name}: ${dish.slice(0, 20)} ${rupees(paise)}`, text.includes(`${plain(dish)} ${rupees(paise)}`));
  for (const [place, label] of [['kiosk', 'Kiosk'], ['counter', 'Counter'], ['table', 'Table QR'], ['reception', 'Reception QR'], ['none', 'Not recorded']]) if (sum.places[place]) check(`${name}: ${label} ${rupees(sum.places[place])}`, text.includes(`${label} ${rupees(sum.places[place])}`), text.slice(-900));
  check(`${name}: "Bills made before this update don't say." only when there are some`, /bills made before this update don't say/i.test(text) === Boolean(sum.places.none));
  check(`${name}: late bills said (10)`, sum.late ? text.includes(`${sum.late} bills reached us later`) : !text.includes('reached us later'), text.slice(0, 500));
  if (name === 'today') check('today against last Friday by this time (5)', text.includes('₹980 less than last Friday by this time (42%).'), text.slice(0, 300));
  if (name === 'this week') check('this week against last week by Friday 3 pm (5)', text.includes(`₹100 more than last week by this time (1%).`), text.slice(0, 300));
  if (name === 'only money given back') check('only money given back: no lists, −₹120, no percentage', !text.includes('What sells') && text.includes('Kept −₹120') && !text.includes('%') && !/No sales/.test(text), text);
}
// Days in the week and the month, each opening its own page.
await owner.open('/studio/sales?by=week&on=2027-01-01');
const week = await owner.text();
check('11: a day with only money given back says so in its week', /Tue 29 ₹0,? (0 bills )?₹120 given back/.test(week), week.slice(-1500, -500));
await owner.page.click('main a[href*="by=day"][href*="2026-12-30"]');
await owner.settle();
check('a day’s row opens the day', (await owner.text()).includes('Wednesday 30 December'));
await owner.open('/studio/sales?by=month&on=2026-12-15');
const cells = await owner.page.evaluate(() => [...document.querySelectorAll('main a[href*="by=day"]')].filter((a) => /^\d/.test(a.innerText.trim())).map((a) => { const { width, height, right } = a.getBoundingClientRect(); return [a.innerText.replace(/\s+/g, ' ').trim(), Math.round(width), Math.round(height), right]; }));
check('the month has all 31 days, each at least 44px', cells.length === 31 && cells.every(([, width, height]) => width >= 44 && height >= 44), cells.slice(0, 8));
const narrow = await person(browser, 'o', 360, 740);
await narrow.open('/studio/sales?by=month&on=2026-12-15');
await fits(narrow, 'December at 360');
await owner.open('/studio/sales?by=day&on=2026-12-22');
const nothing = await owner.text();
check('11: a day with no sales says so and has no lists', nothing.includes('No sales on Tuesday 22 December.') && !nothing.includes('What sells'), nothing);
await owner.shot('sales-nothing-375');
// Never past today, whatever the address says.
await owner.open('/studio/sales?by=day&on=2027-05-01');
check('an address past today is today', (await owner.text()).includes('Friday 1 January'));
check('nothing leads past today', await owner.page.evaluate(() => [...document.querySelectorAll('main a[href*="on="]')].every((a) => (/on=(\d{4}-\d\d-\d\d)/.exec(a.getAttribute('href'))?.[1] ?? '') <= '2027-01-01')));
for (const bad of ['?by=decade&on=2026-02-31', '?by=<script>&on=%00', '?on=2026-12-28&on=2026-12-27']) check(`an address like ${bad} still opens`, (await owner.open(`/studio/sales${bad}`)) === 200 && (await owner.text()).includes('Kept'));
const cellHeights = await owner.page.evaluate(() => [...document.querySelectorAll('main a')].filter((a) => ['Day', 'Week', 'Month'].includes(a.innerText.trim())).map((a) => Math.round(a.getBoundingClientRect().height)));
check('Day, Week and Month are 48px high', cellHeights.length === 3 && cellHeights.every((height) => height >= 48), cellHeights);

// The file the page offers.
await owner.open('/studio/sales?by=week&on=2027-01-01');
const file = await owner.page.evaluate(async () => { const link = document.querySelector('main a[href*="/sales/file"]'); const response = await fetch(link.href); return [link.getAttribute('href'), response.status, await response.text()]; });
const rows = file[2].replace('\ufeff', '').trim().split(/\r?\n/).map((row) => [...row.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((match) => match[1]).slice(0, 14));
const column = (name) => Math.round(rows.slice(1).reduce((sum, row) => sum + Number(row[rows[0].indexOf(name)] || 0), 0) * 100);
check('14: the file’s cash, UPI and card add up to the page', column('Cash') === expected.week.cash && column('UPI') === expected.week.upi && column('Card') === expected.week.card, [file[0], rows[0], column('Cash'), expected.week.cash]);

// Past orders.
await owner.open('/studio/orders/past');
const past = await owner.text();
await fits(owner, 'past orders');
await owner.shot('past-days-375');
check('16: thirty days, the oldest 3 December', past.includes('Thursday 3 Dec') && !past.includes('Wednesday 2 Dec'), past.slice(-400));
check('16: Thursday’s completed orders', past.includes(`Thursday 31 Dec ${expected.pastThursday.count} completed, 3 not made ${rupees(expected.pastThursday.paise)}`), past.slice(0, 400));
await owner.tap('Thursday 31 Dec');
const day = await owner.text();
await fits(owner, 'a past day');
await owner.shot('past-day-375');
check('16: cancelled and closed are listed with why, and not added', day.includes(`Completed orders, ${rupees(expected.pastThursday.paise)}`) && day.includes('Cancelled: The guest left before it was made.') && day.includes('Order 12'), day.slice(-400));
check('16: the two the clock closed say why', day.includes('Closed by itself after 6 hours: not finished and not paid.') && day.includes("Closed: It wasn't paid for in time."), day.slice(day.indexOf('Not made.')));
check('13: the test order isn’t there', !day.includes('Order 14'), day.slice(-400));
check('nobody’s name', !/Meera/.test(day + past));
await owner.page.click('main a[href*="/studio/bills/bill-"]');
await owner.settle();
check('a paid order opens its bill', /\/studio\/bills\/bill-/.test(owner.page.url()) && (await owner.text()).includes('Masala Mornings'), owner.page.url());
await owner.open('/studio/orders/past?on=2026-11-01');
console.log('NOTE  a day too far back says:', (await owner.text()).slice(0, 250));

// 15. Staff, nobody, and another restaurant.
const staff = await person(browser, 's');
for (const address of ['/studio/sales', '/studio/sales?by=month&on=2026-12-15', '/studio/orders/past', '/studio/orders/past?on=2026-12-31']) {
  await staff.open(address);
  const [text, html] = [await staff.text(), await staff.page.content()];
  check(`15: staff at ${address} are told, and get no figure`, /Only an owner can see/.test(text) && !/₹\d/.test(text) && !html.includes('brought in the most') && !html.includes('keptPaise'), text);
  await fits(staff, `staff at ${address}`);
}
await staff.shot('staff-refused-375');
for (const address of ['/studio', '/studio/orders', '/studio/bills']) {
  await staff.open(address);
  check(`15: staff see no link to Sales or Past orders on ${address}`, await staff.page.evaluate(() => document.querySelectorAll('a[href*="/studio/sales"], a[href*="/orders/past"]').length === 0));
}
await staff.open('/studio');
await staff.tap('Taken today');
check('Today’s "Taken today" opens Bills for staff', staff.page.url().endsWith('/studio/bills'), staff.page.url());
const other = await person(browser, 'b');
await other.open('/studio/sales?by=month&on=2026-12-15');
const theirs = await other.text();
check('15: another restaurant’s owner sees none of it', !theirs.includes('Paneer') && !theirs.includes(rupees(expected.december.kept)), theirs.slice(0, 300));
await other.open('/studio/orders/past?on=2026-12-31');
check('15: nor any past order', !(await other.text()).includes('Vada pav'));
const nobody = await person(browser, null);
await nobody.open('/studio/sales');
check('signed out goes to sign in', /sign-in|login/.test(nobody.page.url()), nobody.page.url());

// A restaurant that opened today.
const fresh = await person(browser, 'o');
await fresh.page.goto(`${QUIET}/studio/sales`, { waitUntil: 'load' });
await fresh.settle();
const first = await fresh.text();
check('before the first bill: "No sales yet today." and Take an order', first.includes('No sales yet today.') && first.includes('Take an order') && !first.includes('%'), first);
await fresh.shot('sales-first-day-375');
await fresh.page.goto(`${QUIET}/studio/orders/past`, { waitUntil: 'load' });
await fresh.settle();
console.log('NOTE  past orders on the first day:', (await fresh.text()).slice(0, 300));

// On a computer.
const desk = await person(browser, 'o', 1280, 900);
for (const [name, address] of [['week', '/studio/sales?by=week&on=2027-01-01'], ['month', '/studio/sales?by=month&on=2026-12-15'], ['past', '/studio/orders/past'], ['orders', '/studio/orders']]) {
  await desk.open(address);
  await fits(desk, `${name} at 1280`);
  await desk.shot(`${name}-1280`);
}
for (const [name, who] of [['owner', owner], ['staff', staff], ['other', other], ['fresh', fresh], ['desk', desk]]) check(`no errors in the browser: ${name}`, who.errors.length === 0, who.errors);
console.log(`screenshots in ${SHOTS}, ${BASE}`);
await done(browser);
