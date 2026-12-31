// MT-115: the browser checks from the PRD's "How we'll know it works". Written from the PRD alone; words that may change are in words.mjs.
// How to run it, and what PASS, FAIL, STOPPED and BROKE mean: README.md.
import { GUESS, LIVE, PRD } from './words.mjs';
import {
  begin,
  everyBill,
  change,
  Device,
  end,
  HOUR,
  kitchenPage,
  kitchenTap,
  LINE,
  line,
  later,
  MINUTE,
  now,
  openDevices,
  orderNumber,
  passed,
  picturesTo,
  plain,
  recorded,
  recordedBy,
  refOf,
  ringing,
  sleep,
  stage,
  Stopped,
  until,
} from './stage.mjs';

const PRICE = { 'Vada pav': 45, 'Filter coffee': 45, 'Cold coffee': 120, 'Bun maska': 40, 'Masala chai': 30, 'Bhel puri': 60 };
/** From before the cut: order 11 at Table 7 is unpaid, ₹260. */
const BEFORE = { number: 11, id: 'o11', table: 'Table 7', rupees: 260 };
const worth = (dishes) => dishes.reduce((sum, [name, count]) => sum + PRICE[name] * count, 0);
const numbers = (list) => list.map((entry) => entry.number).sort((a, b) => a - b);

let wrong = [];
const same = (what, got, wanted) => {
  if (JSON.stringify(got) !== JSON.stringify(wanted)) wrong.push(`${what}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);
};
const yes = (what, got) => {
  if (!got) wrong.push(`${what}: it isn't so`);
};
const says = async (d, words, what = `the page says “${words}”`, ms) => {
  if (!(await d.sees(words, ms))) wrong.push(`${what}. The page: ${(await d.text()).slice(0, 400)}`);
};

// ---- what staff do ------------------------------------------------------------------------------------------------

async function fillOrder(d, dishes, { table = null, name = '', note = null } = {}) {
  for (const [dish, count] of dishes) for (let n = 0; n < count; n += 1) await d.dish(dish);
  if (d.size.isMobile) await d.tap(GUESS.checkOrder);
  if (table) await d.pickTable(table);
  if (name) await d.type("Guest's name", name);
  if (!note) return;
  await d.tap(LIVE.note, { near: dishes[0][0] });
  await d.page.keyboard.type(note);
  await d.page.keyboard.press('Enter');
  await sleep(300);
}
const offline = async (d) => {
  await d.go(GUESS.offlinePage, 1_800);
  if (!(await d.sees(PRD.noInternet, 8_000))) throw new Stopped(`The page for a cut didn't open. The page: ${(await d.text()).slice(0, 300)}`);
};
/** Takes an order in the cut and gives its reference. */
async function sell(d, dishes, options = {}) {
  const before = new Set(await d.refs());
  if (
    !(await d.page.evaluate((name) => [...document.querySelectorAll('button')].some((e) => e.getClientRects().length > 0 && e.innerText.trim().startsWith(name)), dishes[0][0]))
  ) {
    if (!(await d.find(GUESS.newOrder, { ms: 1_500 }))) await offline(d);
    await d.tap(GUESS.newOrder);
  }
  await fillOrder(d, dishes, options);
  await d.tap(GUESS.saveOrder);
  const fresh = await until(
    () => d.refs(),
    (refs) => refs.some((ref) => !before.has(ref)),
    8_000,
  );
  const ref = fresh.find((entry) => !before.has(entry));
  if (!ref) throw new Stopped(`The order was saved without a reference on the page. The page: ${(await d.text()).slice(0, 400)}`);
  await says(d, PRD.saved);
  await d.shot(`saved-${ref}`);
  return ref;
}
const asked = async (d) => Number((await d.text()).match(/To pay ₹([\d,.]+)/)?.[1].replace(/,/g, '') ?? NaN);
/** Takes a payment, on a live page or in the cut. `ways` is { Cash: 100 } or a mix. */
async function pay(d, near, ways, { discount = null, open = true } = {}) {
  // What was just saved may be on the screen instead of what is to pay.
  if (open && d.page.url().includes(GUESS.offlinePage) && !(await d.find(LIVE.takePayment, { near, ms: 1_500 }))) await offline(d);
  if (open) await d.tap(LIVE.takePayment, { near });
  if (discount) {
    await d.tap(LIVE.discount);
    await d.type('Percent off', discount);
    await d.type("What it's for", 'Regular guest');
  }
  const amount = await asked(d);
  const names = Object.keys(ways);
  if (names.length === 1) await d.tap([names[0]], { exact: true });
  else {
    await d.tap(LIVE.mix, { exact: true });
    for (const name of names) await d.type(name, ways[name]);
  }
  await d.shot('payment');
  await d.tap(GUESS.savePayment);
  await d.shot('paid');
  return amount;
}
const finish = async (d) => {
  const done = await d.find(GUESS.done, { exact: true, ms: 1_500 });
  if (done) await d.press(done);
};
/** Whether the page offers to take the payment of this table or order: on its own row or card, not on a neighbour's. */
const offers = (d, name) =>
  d.page
    .evaluate(
      (wanted) =>
        [...document.querySelectorAll('button, a')].some(
          (e) => e.getClientRects().length > 0 && /Take (the )?payment/.test(e.innerText) && (e.closest('li, article') ?? e).innerText.includes(wanted),
        ),
      name,
    )
    .catch(() => false);
const back = async (d) => {
  await line('up');
  await d.go('/studio/orders');
};
/** The line goes while a live page is open, and staff take what it offers. */
async function carryOn(d) {
  await says(d, PRD.noInternet, 'the open page notices the cut and says so', 45_000);
  await d.tap(PRD.carryOn, { ms: 10_000 });
  await sleep(1_500);
}
/** What is in the order being taken: the panel beside the dishes, or the open sheet on a phone. */
const orderText = (d) =>
  d.page.evaluate(() => [...document.querySelectorAll('[data-order-panel]')].find((e) => e.getClientRects().length > 0)?.innerText ?? '').then(plain, () => '');
/** What is typed in a box. */
const valueOf = (d, label) =>
  d.page.evaluate((wanted) => {
    const words = (text) => (text ?? '').replace(/[’‘]/g, "'");
    const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
    return (
      [...root.querySelectorAll('input')].find((e) => e.getClientRects().length > 0 && [...(e.labels ?? [])].some((entry) => words(entry.innerText).startsWith(wanted)))?.value ??
      null
    );
  }, label);
/** Runs in a page before its own code: taps the table's payment the moment it can be tapped, and notes for how long it could. */
function watchOffers(name, isTapped = true) {
  window.__offers = { shown: 0, tappable: 0, opened: false };
  const button = () => [...document.querySelectorAll('button')].find((e) => /Take (the )?payment/.test(e.innerText) && (e.closest('li, article') ?? e).innerText.includes(name));
  let last = performance.now();
  setInterval(() => {
    const at = performance.now(),
      found = button();
    if (found) window.__offers.shown += at - last;
    // Before the page has woken up, a tap does nothing.
    if (found && Object.keys(found).some((key) => key.startsWith('__reactProps'))) {
      window.__offers.tappable += at - last;
      if (isTapped && !window.__offers.opened) found.click();
    }
    last = at;
    if (document.querySelector('dialog[open]')) window.__offers.opened = true;
  }, 5);
}
/** Fills this browser's storage to the last byte, and keeps it so in this page until `makeRoom`. */
const fillUp = (d) =>
  d.page.evaluate(() => {
    let n = Object.keys(localStorage).filter((key) => key.startsWith('fill-')).length;
    const fill = () => {
      if (localStorage.getItem('fill-stop')) return;
      for (let size = 1 << 20; size > 0; size >>= 1)
        for (;;) {
          try {
            localStorage.setItem(`fill-${(n += 1)}`, 'x'.repeat(size));
          } catch {
            break;
          }
        }
    };
    fill();
    window.__filling ??= setInterval(fill, 100);
    try {
      localStorage.setItem('room-for', 'x');
      localStorage.removeItem('room-for');
      return false;
    } catch {
      return true;
    }
  });
const makeRoom = (d) =>
  d.page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('fill-')) localStorage.removeItem(key);
    localStorage.setItem('fill-stop', '1');
  });
const notes = (d) => d.page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('menuontv.paying.')).length);
/** Taps that spot every 40 ms, until `ms` after the news is there. */
const hammer = async (d, ms, slip = 0) => {
  const button = await d.find(['Show what changed']);
  if (!button) throw new Stopped('No “Show what changed”.');
  const box = await button.boundingBox();
  const [x, y] = slip ? [box.x + box.width / 2, box.y + box.height - 4] : [box.x + box.width / 2, box.y + box.height / 2];
  await d.page.evaluate(() => {
    window.__news = null;
    window.__landed = [];
    const look = () => {
      if (/This is the new total|The total is still/.test(document.body.innerText)) window.__news = performance.now();
      else requestAnimationFrame(look);
    };
    look();
    window.addEventListener(
      'pointerdown',
      (event) => window.__news && window.__landed.push([Math.round(performance.now() - window.__news), event.target.closest('button')?.innerText ?? '']),
      true,
    );
  });
  const end = Date.now() + 15_000;
  for (let n = 0; ; n += 1) {
    await d.page.mouse.click(x, y + (n > 0 ? slip : 0));
    if (Date.now() > end || (await d.page.evaluate((after) => window.__news !== null && performance.now() - window.__news > after, ms))) break;
    await sleep(40);
  }
  await d.shot('after-the-taps');
  return d.page.evaluate(() => window.__landed);
};
const takeLive = async (d, dishes, options) => {
  await d.ready('/studio/orders/new');
  await fillOrder(d, dishes, options);
  await d.tap(LIVE.send);
  return (
    await until(
      async () => recorded().orders,
      (orders) => orders.length > 0,
      10_000,
    )
  ).at(-1);
};

// ---- the checks ---------------------------------------------------------------------------------------------------

const CHECKS = {
  '2: an order being taken, and a payment being taken, come along': async () => {
    await stage();
    const a = await Device.open('a');
    const dishes = [
      ['Vada pav', 1],
      ['Bun maska', 1],
      ['Filter coffee', 1],
      ['Cold coffee', 1],
    ];
    await a.ready('/studio/orders/new');
    await fillOrder(a, dishes, { table: 'Table 3', note: 'No onion' });
    await line('cut');
    await carryOn(a);
    const all = async (when) => {
      for (const words of [...dishes.map(([name]) => name), 'No onion', `₹${worth(dishes)}`]) await says(a, words, `${when}, the order still has “${words}”`);
      const table = await a.page.evaluate(() => [...document.querySelectorAll('select')].map((e) => e.selectedOptions[0]?.text ?? '').join(' ') + document.body.innerText);
      yes(`${when}, it is still for Table 3`, table.includes('Table 3'));
    };
    await all('after carrying on');
    await a.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await sleep(2_000);
    await all('after a reload');
    // The page never moves under someone taking an order.
    const at = a.page.url();
    await line('up');
    await sleep(12_000);
    same('the page stays when the internet is back', a.page.url(), at);
    await all('once the internet is back');
    await line('cut');
    await a.tap(GUESS.saveOrder);
    await says(a, PRD.saved);
    await back(a);
    const { orders } = await recordedBy(1, 0);
    same(
      'the order that arrives',
      orders.map((order) => [order.table?.name, order.totalPaise, order.lines.length, order.lines.filter((entry) => entry.note === 'No onion').length]),
      [['Table 3', worth(dishes) * 100, 4, 1]],
    );

    await a.ready(`/studio/orders?pay=${BEFORE.id}`);
    same('to pay on the live page', await asked(a), BEFORE.rupees);
    await line('cut');
    await carryOn(a);
    await says(a, /Order 11(?!\d)/, 'the same order is ready to pay');
    same('to pay in the cut', await asked(a), BEFORE.rupees);
  },

  '3: the page says what works, what doesn’t and how old it is': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await a.go('/studio/orders', 2_000);
    await offline(a);
    await says(a, /1:0[5-9] ?pm/i, 'it gives the time its menu and orders are from, 1:05 pm');
    for (const words of [/refund/i, /kiosk/i, /sold out/i, /takeaway/i, /discount/i]) await says(a, words, `it says whether ${words} works`);
    yes('“Saved on this device” isn’t there before anything is saved', !(await a.text()).includes(PRD.saved));
    await sell(a, [['Vada pav', 1]]);
    await offline(a);
    await says(a, /clear .*(data|browser|history)/i, 'it warns not to clear the browser’s data');

    // Another owner page: a banner that opens the page for a cut.
    await line('up');
    await a.ready('/studio/menu');
    await line('cut');
    await says(a, PRD.noInternet, 'another owner page shows the banner', 45_000);
    const banner = await a.page.evaluate(
      (path) => [...document.querySelectorAll('a')].some((e) => e.getClientRects().length > 0 && e.getAttribute('href')?.startsWith(path)),
      GUESS.offlinePage,
    );
    yes('the banner opens the page for a cut', banner);

    // No answer at all, which isn't the same as no line.
    await line('up');
    await a.ready('/studio/orders');
    await line('hang');
    void a.page.goto(`${LINE}/studio/bills`, { timeout: 30_000 }).catch(() => undefined);
    const since = Date.now();
    yes(
      'a page with no answer in 10 seconds goes to the page for a cut by itself',
      (
        await until(
          async () => a.page.url(),
          (url) => url.includes(GUESS.offlinePage),
          14_000,
        )
      ).includes(GUESS.offlinePage),
    );
    yes('and not before', Date.now() - since > 9_000);
    await says(a, 'Sell without internet.', 'it can be used at once');
    await a.shot('no-answer');
    // The line hangs rather than fails, so finding out takes two tries of 4 seconds.
    await says(a, PRD.noInternet, 'and says there is no internet soon after', 12_000);

    await line('up');
    await line(`block?path=/api/studio/offline&method=GET`);
    const b = await Device.open('b');
    await b.go('/studio/orders', 6_000);
    await line('cut');
    await b.go(GUESS.offlinePage, 2_500);
    await says(b, GUESS.noMenu, 'a device without the menu says so');
    yes('and offers no dish to sell', !(await b.text()).includes('Vada pav'));
  },

  '4: a happy hour that starts in the cut is charged from its start': async () => {
    await stage({ happyHour: { from: 13 * 60 + 15, to: 14 * 60 } });
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const before = await sell(a, [['Masala chai', 1]]);
    await later(12 * MINUTE);
    const during = await sell(a, [['Masala chai', 2]]);
    await back(a);
    const { orders } = await recordedBy(2, 0);
    const paise = (ref) => orders.find((order) => refOf(order) === ref)?.totalPaise;
    same('one chai before, and two from the start', [paise(before), paise(during)], [3_000, 2_000]);
    same(
      'neither differs from the menu’s price',
      orders.map((order) => Boolean(order.offline?.pricesDiffer)),
      [false, false],
    );
  },

  '5: sent twice, and from two tabs at once, it is there once': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const ref = await sell(a, [['Vada pav', 2]]);
    await pay(a, ref, { Cash: 90 });
    await finish(a);
    // The first two answers never come back, so each is sent again.
    await line('lose?n=2&path=/api/studio/offline');
    await back(a);
    await until(
      () => passed('reply lost'),
      (count) => count >= 2,
      60_000,
    );
    await recordedBy(1, 1);
    yes(
      'the first order was sent again after its reply was lost',
      (await until(
        () => passed('POST /api/studio/offline 200'),
        (count) => count >= 4,
        60_000,
      )) >= 4,
    );
    await sleep(3_000);
    same('after two lost replies', [recorded().orders.length, recorded().bills.length], [1, 1]);

    await line('cut');
    await offline(a);
    const second = await sell(a, [['Bun maska', 1]]);
    await pay(a, second, { UPI: 40 });
    await finish(a);
    const tab = await a.tab();
    await tab.goto(`${LINE}${GUESS.offlinePage}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await sleep(1_500);
    await line('up');
    await Promise.all([a.page.reload().catch(() => undefined), tab.reload().catch(() => undefined)]);
    await recordedBy(2, 2);
    await sleep(6_000);
    same(
      'from two tabs',
      [recorded().orders.map((order) => order.totalPaise), recorded().bills.map((bill) => bill.totalPaise)],
      [
        [9_000, 4_000],
        [9_000, 4_000],
      ],
    );
  },

  '6: a lost reply to a live order, then to a live payment': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready('/studio/orders/new');
    await fillOrder(a, [['Vada pav', 2]], { table: 'Table 2' });
    // The device can't send it again by itself between the lost reply and the cut.
    await line('block?path=/api/studio/offline&method=POST');
    await line('lose?n=1&path=/studio/orders/new&then=cut');
    await a.tap(LIVE.send);
    await until(
      () => passed('reply lost'),
      (count) => count === 1,
      10_000,
    );
    await line('unblock');
    same('the server had saved it', recorded().orders.length, 1);
    await says(a, PRD.maybeSent, undefined, 25_000);
    yes('it has its reference', (await a.refs()).length === 1);
    await a.shot('order-kept', true);
    await back(a);
    await until(() => passed('POST /api/studio/offline 200'), Boolean, 45_000);
    await sleep(3_000);
    same(
      'the order is there once',
      recorded().orders.map((order) => [order.totalPaise, order.table?.name]),
      [[9_000, 'Table 2']],
    );
    const ref = refOf(recorded().orders[0]);
    yes('and has its reference', ref);
    await a.go('/studio/orders', 2_000);
    await says(a, new RegExp(`13,? ${ref}(?!\\d)`), 'Orders shows it beside our number');
    await a.shot('orders', true);

    const posts = await passed('POST /api/studio/offline 200');
    await a.ready(`/studio/orders?pay=${BEFORE.id}`);
    await line('block?path=/api/studio/offline&method=POST');
    await line('lose?n=1&path=/studio/orders&then=cut');
    await pay(a, null, { Cash: BEFORE.rupees }, { open: false });
    await until(
      () => passed('reply lost'),
      (count) => count === 2,
      10_000,
    );
    await line('unblock');
    same('the server had made the bill', recorded().bills.length, 1);
    await says(a, PRD.dontTakeAgain, undefined, 25_000);
    await a.shot('payment-kept', true);
    await back(a);
    yes(
      'the payment is sent again',
      (await until(
        () => passed('POST /api/studio/offline 200'),
        (count) => count > posts,
        45_000,
      )) > posts,
    );
    await sleep(2_000);
    same(
      'one bill, one payment',
      [recorded().bills.map((bill) => [bill.orderNumbers, bill.totalPaise]), recorded().payments.map((payment) => payment.paise)],
      [[[[11], 26_000]], [26_000]],
    );
    // The live page made this bill, so its reference is kept on the order's payment, and Bills reads it from there.
    const slip = orderNumber(BEFORE.number).payment?.slip;
    yes('the slip the guest got is kept with the payment', slip);
    await a.go('/studio/bills', 2_000);
    await says(a, slip ?? 'no slip', 'Bills shows it beside the number');
    yes('nothing needs a look', !PRD.needsLook.test(await a.text()));
  },

  '7: two devices sell in one cut': async () => {
    await stage();
    const [a, b] = [await Device.open('a'), await Device.open('b', { who: 's' })];
    for (const d of [a, b]) await d.ready();
    await line('cut');
    const refs = [];
    for (const [d, dish] of [
      [a, 'Vada pav'],
      [b, 'Bun maska'],
      [a, 'Cold coffee'],
      [b, 'Bhel puri'],
    ]) {
      await offline(d);
      const ref = await sell(d, [[dish, 1]]);
      await pay(d, ref, { Cash: PRICE[dish] });
      await finish(d);
      refs.push(ref);
    }
    const letters = refs.map((ref) => ref.slice(0, 3));
    same('each device keeps its letters', [letters[0] === letters[2], letters[1] === letters[3], letters[0] === letters[1]], [true, true, false]);
    await line('up');
    await Promise.all([a.go('/studio/orders'), b.go('/studio/orders')]);
    await recordedBy(4, 4);
    await sleep(3_000);
    const { orders, bills, payments } = recorded();
    same('order numbers', numbers(orders), [13, 14, 15, 16]);
    same('bill numbers', numbers(bills), [11, 12, 13, 14]);
    same(
      'the money',
      payments.reduce((sum, payment) => sum + payment.paise, 0),
      (45 + 40 + 120 + 60) * 100,
    );
    same('every slip has its own reference', new Set([...orders.map(refOf), ...bills.map((bill) => bill.slip)]).size, 8);
  },

  '8: a reload, a new tab and a restarted browser keep every unsent sale': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const refs = [await sell(a, [['Vada pav', 1]]), await sell(a, [['Bun maska', 1]], { table: 'Table 5' })];
    const there = async (when) => {
      const shown = await until(
        () => a.refs(),
        (list) => refs.every((ref) => list.includes(ref)),
        8_000,
      );
      yes(
        `${when}, ${refs.join(' and ')} are there`,
        refs.every((ref) => shown.includes(ref)),
      );
    };
    await a.page.reload().catch(() => undefined);
    await there('after a reload');
    a.page = await a.tab();
    await a.go(GUESS.offlinePage, 1_500);
    await there('in a new tab');
    await a.restart();
    await a.go(GUESS.offlinePage, 2_500);
    await there('after closing the browser');
    const third = await sell(a, [['Bhel puri', 1]]);
    yes('numbers never start again', !refs.includes(third) && Number(third.split('-')[1]) > Math.max(...refs.map((ref) => Number(ref.split('-')[1]))));
    await back(a);
    const { orders } = await recordedBy(3, 0);
    same('all are sent', orders.map(refOf).sort(), [...refs, third].sort());
    await says(a, third, 'the open Orders page lists them by itself soon after', 9_000);
    yes(
      '“Sending 3 sales” or “3 sales sent” was shown',
      (
        await until(
          () => a.said(),
          (list) => list.some((words) => words.includes('3 sales')),
          8_000,
        )
      ).some((words) => words.includes('3 sales')),
    );
  },

  '9: an order from before the cut, and Pay first': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    same('to pay for Table 7', await pay(a, BEFORE.table, { UPI: BEFORE.rupees }), BEFORE.rupees);
    await finish(a);
    await back(a);
    const paid = await recordedBy(0, 1);
    same(
      'one bill for that order',
      paid.bills.map((bill) => [bill.orderNumbers, bill.totalPaise]),
      [[[11], 26_000]],
    );
    same('no new order', paid.orders.length, 0);

    for (const told of [true, false]) {
      await stage({ payFirst: true });
      const d = await Device.open('a');
      const order = await takeLive(d, [['Vada pav', 1]], { name: 'Asha Rao' });
      if (!order?.payFirst) throw new Stopped('The live order wasn’t a Pay first one.');
      await d.ready();
      await line('cut');
      // An unpaid Pay first order closes by itself after 15 minutes. The guest pays after that.
      await later(20 * MINUTE);
      await offline(d);
      same('the page doesn’t ask about the kitchen before it is paid', Boolean(await d.find(PRD.told, { near: `Order ${order.number}`, ms: 500 })), false);
      await pay(d, `Order ${order.number}`, { Cash: 45 });
      await finish(d);
      if (!(await d.find(PRD.told, { ms: 5_000 }))) wrong.push('once paid, the page asks about the kitchen');
      else if (told) await d.tap(PRD.told);
      await back(d);
      await recordedBy(1, 1);
      await sleep(1_500);
      const now = orderNumber(order.number);
      same(
        told ? 'told: served, and not on the display' : 'not told: it rings',
        [now.state === 'completed', (await ringing()).includes(order.number), Boolean(now.payment)],
        [told, !told, true],
      );
    }
  },

  'note: a guest’s note is there only for the ticket, and gone 23 hours later': async () => {
    await stage({ payFirst: true });
    const a = await Device.open('a', { printer: 'on' });
    const order = await takeLive(a, [['Vada pav', 1]], { name: 'Asha Rao', note: 'No peanuts' });
    await a.ready();
    await line('cut');
    yes('the device has the note', (await a.keeps()).includes('No peanuts'));
    yes('and not the guest’s name', !(await a.keeps()).includes('Asha'));
    await offline(a);
    await later(23 * HOUR + 2 * MINUTE);
    await offline(a);
    await sleep(3_000);
    yes('it is gone after 23 hours', !(await a.keeps()).includes('No peanuts'));

    await stage({ payFirst: true });
    const b = await Device.open('b', { printer: 'on' });
    const second = await takeLive(b, [['Vada pav', 1]], { note: 'No peanuts' });
    await b.ready();
    await line('cut');
    await offline(b);
    await pay(b, `Order ${second.number}`, { Cash: 45 });
    await finish(b);
    await b.tap(PRD.printTicket);
    const slips = await until(
      () => b.paper(),
      (list) => list.length > 0,
      8_000,
    );
    yes('the ticket has the note', slips.at(-1)?.includes('No peanuts'));
    yes('order 13 was the one', order.number === second.number);
  },

  '10: a table paid on two devices makes one bill': async () => {
    await stage();
    const [a, b] = [await Device.open('a'), await Device.open('b')];
    for (const d of [a, b]) await d.ready();
    await line('cut');
    for (const [d, way] of [
      [a, 'Cash'],
      [b, 'UPI'],
    ]) {
      await offline(d);
      await pay(d, BEFORE.table, { [way]: BEFORE.rupees });
      await finish(d);
    }
    await b.page.goto('about:blank');
    await back(a);
    const first = (await recordedBy(0, 1)).bills[0];
    await b.go('/studio/orders');
    await says(b, PRD.needsLook, 'the second device says it needs a look', 45_000);
    await openLook(b);
    await says(b, new RegExp(`Order 11 is already paid, bill ${first?.number}\\..*This device (also )?took ₹260 by UPI`), 'it says which bill, and what this device took');
    same('one bill, one payment', [recorded().bills.length, recorded().payments.map((payment) => payment.method)], [1, ['cash']]);
    await b.go('/studio/menu');
    await says(b, PRD.needsLook, 'every owner page points to it');
  },

  '12: discounts for those allowed': async () => {
    await stage();
    const s = await Device.open('s', { who: 's' });
    await s.ready();
    await line('cut');
    await offline(s);
    await s.tap(LIVE.takePayment, { near: BEFORE.table });
    yes('the payment is open', Number.isFinite(await asked(s)));
    same('staff without permission see no discount', Boolean(await s.find(LIVE.discount, { ms: 800 })), false);

    await stage({ staffDiscounts: true });
    const d = await Device.open('s', { who: 's' });
    await d.ready();
    await line('cut');
    await offline(d);
    await pay(d, BEFORE.table, { Cash: 234 }, { discount: 10 });
    await finish(d);
    await change('ordering', (file) => ({ ...file, restaurants: { ...file.restaurants, r1: { ...file.restaurants.r1, staffDiscounts: false } } }));
    await back(d);
    await says(d, PRD.needsLook, 'taken away in the cut, the payment needs a look', 45_000);
    await openLook(d);
    await says(d, PRD.noDiscount);
    yes('staff have “Try again”, not the owner’s button', Boolean(await d.find(PRD.tryAgain, { ms: 800 })) && !(await d.find(PRD.allow, { ms: 500 })));
    await d.shot('staff-look', true);
    await d.tap(PRD.tryAgain);
    await sleep(3_000);
    await says(d, PRD.noDiscount, 'trying it again as staff changes nothing');
    same('nothing is recorded yet', recorded().bills.length, 0);
    await d.go('/studio/orders', 3_000);
    await says(d, /Paid here, [A-Z]{3}-\d+/, 'Orders says it is paid here while the discount waits for an owner');
    yes('and doesn’t offer to take it again', !(await offers(d, BEFORE.table)));
    await d.shot('orders-while-it-waits', true);
    await d.signIn('o');
    await d.go('/studio/orders');
    await openLook(d);
    await says(d, 'Staff gave 10% off.');
    await d.shot('owner-looks', true);
    await d.tap(PRD.allow);
    const { bills } = await recordedBy(0, 1);
    same(
      'once an owner allows it',
      bills.map((bill) => [bill.subtotalPaise, bill.totalPaise]),
      [[26_000, 23_400]],
    );
  },

  '15: with the printer off, the order stays marked as not told': async () => {
    await stage();
    const a = await Device.open('a', { printer: 'off' });
    await a.ready();
    await line('cut');
    await offline(a);
    const ref = await sell(a, [['Vada pav', 1]]);
    await a.tap(PRD.printTicket, { near: ref });
    await sleep(2_500);
    same('nothing came out', await a.paper(), []);
    await says(a, /printer/i, 'it says the printer didn’t answer');
    await a.shot('printer-off');
    yes('it still asks to tell the kitchen', await a.find(PRD.told, { near: ref }));
    await offline(a);
    yes('also after a reload', await a.find(PRD.told, { near: ref }));
    await back(a);
    await recordedBy(1, 0);
    await sleep(1_000);
    same('so it rings', await ringing(), [11, 12, 13]);

    // The other two ways: a receipt printer counts as told, the browser's own print window doesn't until staff say so.
    for (const printer of ['on', null]) {
      await stage();
      const d = await Device.open('a', { printer });
      await d.ready();
      await line('cut');
      await offline(d);
      const own = await sell(d, [['Vada pav', 1]]);
      await d.tap(PRD.printTicket, { near: own });
      const slips = await until(
        () => d.paper(),
        (list) => list.length > 0,
        8_000,
      );
      await d.shot(printer ? 'printed' : 'print-window');
      yes('the ticket has the reference and the dish', slips.at(-1)?.includes(own) && slips.at(-1)?.includes('Vada pav'));
      await offline(d);
      same(printer ? 'the receipt printer counts as told' : 'the print window doesn’t', Boolean(await d.find(PRD.told, { near: own, ms: 2_000 })), !printer);
      await back(d);
      await recordedBy(1, 0);
      await sleep(1_000);
      same(printer ? 'told: it never rings' : 'not told: it rings', (await ringing()).includes(13), !printer);
    }
  },

  '17: signing out with unsent sales, and another restaurant': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const refs = [await sell(a, [['Vada pav', 1]]), await sell(a, [['Bun maska', 1]])];
    // The internet is back, but these two can't go yet.
    await line('block?path=/api/studio/offline&method=POST');
    await line('up');
    await a.go('/studio/orders', 2_500);
    await a.tap(LIVE.signOut);
    const warned = async (where) => {
      const text = `${a.asked ?? ''} ${await a.text()}`;
      yes(`${where} warns about 2 unsent sales before signing out`, !a.page.url().includes('sign-in') && /2 (unsent )?sales/.test(text));
      await a.shot(where.replace(/ /g, '-'));
      a.asked = undefined;
    };
    await warned('the menu bar');
    await a.go('/studio/orders/setup', 2_500);
    await a.tap(LIVE.addKiosk);
    await a.tap(LIVE.kioskSignOut);
    await sleep(1_500);
    yes('opening a kiosk hasn’t left the page yet', !a.page.url().includes('/kiosk/'));
    await warned('opening a kiosk');

    await a.go('/studio/orders', 2_500);
    await a.tap(LIVE.signOut);
    if (a.page.url().includes('/studio/orders')) await a.tap(GUESS.signOutAnyway);
    await until(
      () => a.page.url(),
      (url) => !url.includes('/studio/orders'),
      10_000,
    );
    await sleep(1_500);
    const left = await a.keeps();
    yes(
      'the sales stay on the device',
      refs.every((ref) => left.includes(ref)),
    );
    yes('the menu and the unpaid orders are gone', !left.includes('Choco lava cake') && !left.includes('Cold coffee'));

    await a.signIn('b');
    await line('unblock');
    const posts = await passed('POST /api/studio/offline');
    await a.go('/studio/orders', 15_000);
    same('signed in to another restaurant, nothing is sent', [await passed('POST /api/studio/offline'), recorded().orders.length], [posts, 0]);
    for (const path of ['/studio/orders', '/studio/bills', GUESS.offlinePage]) {
      await a.go(path, 2_500);
      const text = await a.text();
      yes(
        `${path} shows none of them`,
        refs.every((ref) => !text.includes(ref)),
      );
    }
    await a.go('/studio/orders', 2_500);
    await says(a, /2 (unsent )?sales/, 'it says only that 2 wait');
    await a.shot('other-restaurant');
    await a.go(GUESS.offlinePage, 2_500);
    await a.shot('other-restaurant-page', true);

    await a.signIn('p'); // signing out ended the first session
    await a.go('/studio/orders');
    const { orders } = await recordedBy(2, 0);
    same('back in the first, they go', [orders.map(refOf).sort(), [...new Set(orders.map((order) => order.restaurantId))]], [[...refs].sort(), ['r1']]);
  },

  '18: the session ends in the cut': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const refs = [await sell(a, [['Vada pav', 1]]), await sell(a, [['Bun maska', 1]])];
    await a.signIn('z');
    await line('up');
    await offlineOr(a);
    await says(a, /Sign in to send 2 sales/, 'the page asks to sign in', 45_000);
    await a.shot('sign-in', true);
    same('nothing is sent until then', recorded().orders.length, 0);
    // Anyone from the restaurant can.
    await a.signIn('s');
    await a.go('/studio/orders');
    same('then they are sent', (await recordedBy(2, 0)).orders.map(refOf).sort(), [...refs].sort());
  },

  '19: the device’s clock is 3 hours wrong': async () => {
    for (const hours of [3, -3]) {
      // Chai is ₹10 now, and wouldn't be 3 hours from now or before.
      await stage({ happyHour: { from: 13 * 60, to: 14 * 60 } });
      const a = await Device.open('a', { ahead: hours * HOUR });
      await a.ready();
      await line('cut');
      await offline(a);
      const sold = now();
      const ref = await sell(a, [['Masala chai', 1]]);
      await pay(a, ref, { Cash: 10 });
      await finish(a);
      await later(30 * MINUTE);
      await back(a);
      const { orders, bills } = await recordedBy(1, 1);
      const near = (time) => Math.abs(Date.parse(time) - sold) < 2 * MINUTE;
      same(
        `${hours} hours: price, day and time`,
        [orders[0]?.totalPaise, orders[0]?.businessDay, near(orders[0]?.placedAt), bills[0]?.totalPaise, bills[0]?.businessDay, near(bills[0]?.createdAt)],
        [1_000, '2026-12-30', true, 1_000, '2026-12-30', true],
      );
    }
  },

  '20: “It’s sorted out” asks twice, and only an owner can tap it': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    await pay(a, BEFORE.table, { UPI: BEFORE.rupees });
    await finish(a);
    // Paid on another device meanwhile.
    await a.page.goto('about:blank');
    await line('up');
    const b = await Device.open('b');
    await b.ready(`/studio/orders?pay=${BEFORE.id}`);
    await pay(b, null, { Cash: BEFORE.rupees }, { open: false });
    await recordedBy(0, 1);
    await a.go('/studio/orders');
    await says(a, PRD.needsLook, 'it needs a look', 45_000);

    await a.signIn('s');
    await a.go('/studio/orders', 2_500);
    await openLook(a);
    await says(a, PRD.askOwner, 'staff are told to ask an owner');
    same('staff can’t tap “It’s sorted out”', Boolean(await a.find(PRD.sorted, { ms: 800 })), false);
    await later(24 * HOUR);
    await a.go('/studio/orders', 2_500);
    await says(a, PRD.needsLook, 'a new day doesn’t remove it');
    await a.restart();
    await a.signIn('o');
    await a.go('/studio/orders', 2_500);
    await openLook(a);
    await a.tap(PRD.sorted);
    await a.shot('asks-again');
    yes('it asks a second time, and says the payment won’t be in the takings', PRD.notInTakings.test(`${plain(a.asked ?? '')} ${await a.text()}`));
    if (!a.asked) {
      await a.go('/studio/orders', 2_500);
      await says(a, PRD.needsLook, 'one tap and leaving doesn’t remove it');
      await openLook(a);
      await a.tap(PRD.sorted);
      await a.tap(GUESS.confirmSorted);
    }
    await a.go('/studio/orders', 2_500);
    yes('then it is gone', !PRD.needsLook.test(await a.text()));
    same(
      'and only the other payment is in the takings',
      recorded().payments.map((payment) => payment.method),
      ['cash'],
    );
  },

  'put: “It’s sorted out” where the payment was just taken never says it was sent': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    // Nobody taps Done: the page stays on what was just saved.
    await pay(a, BEFORE.table, { UPI: BEFORE.rupees });
    const slip = (await a.refs())[0];
    const b = await Device.open('b', { ownLine: true });
    await b.ready(`/studio/orders?pay=${BEFORE.id}`);
    await pay(b, null, { Cash: BEFORE.rupees }, { open: false });
    await recordedBy(0, 1);
    await line('up');
    await says(a, /needs a look/i, 'it needs a look', 60_000);
    await a.shot('refused', true);
    await a.tap(PRD.sorted);
    await a.shot('asks', true);
    await a.tap(GUESS.confirmSorted);
    await sleep(1_500);
    await a.shot('put-away', true);
    same(
      'only the other payment is recorded',
      recorded().payments.map((payment) => payment.method),
      ['cash'],
    );
    const page = await a.text();
    yes(`the page doesn't say ${slip} was sent or is in Bills. It says: ${page.slice(0, 200)}`, !/is sent|in Orders and Bills now/.test(page));
  },

  // Whether an owner manages it with nobody explaining is for a person. This walks the same steps on a phone.
  '1: the 30-minute cut, on a phone': async () => {
    await stage();
    const a = await Device.open('phone', { width: 375, height: 760, printer: 'on' });
    await a.ready('/studio/orders/new');
    await line('cut');
    await offline(a);
    const wide = async (where) => same(`${where} fits the phone`, await a.page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0);
    await wide('the page for a cut');
    const takeaway = await sell(a, [['Bhel puri', 1]], { name: 'Ravi' });
    const rounds = [
      await sell(
        a,
        [
          ['Vada pav', 2],
          ['Filter coffee', 1],
        ],
        { table: 'Table 4' },
      ),
    ];
    await a.tap(PRD.printTicket, { near: rounds[0] });
    const ticket = (
      await until(
        () => a.paper(),
        (list) => list.length > 0,
        8_000,
      )
    ).at(-1);
    yes(
      'the ticket has its reference, table and dishes',
      [rounds[0], 'Table 4', 'Vada pav', 'Filter coffee'].every((words) => ticket?.includes(words)),
    );
    await later(15 * MINUTE);
    rounds.push(await sell(a, [['Bun maska', 2]], { table: 'Table 4' }));
    await wide('with three orders saved');
    same('to pay for the table', await pay(a, 'Table 4', { Cash: 100, UPI: 115 }), 215);
    await a.tap(GUESS.printBill);
    const bill =
      (
        await until(
          () => a.paper(),
          (list) => list.length > 1,
          8_000,
        )
      ).at(-1) ?? '';
    const slip = bill.match(/Paid, slip ([A-Z]{3}-\d+)/)?.[1];
    yes('the bill says “Paid, slip KTP-2”', slip);
    for (const words of [...rounds, 'Vada pav', 'Bun maska', '215', '100', '115', PRD.slipEnd]) yes(`the bill has “${words}”`, bill.includes(words));
    await finish(a);
    await a.shot('in-the-cut');
    await later(15 * MINUTE);
    await back(a);
    await recordedBy(3, 1);
    await sleep(3_000);
    const { orders, bills, payments } = recorded();
    same('three orders, once each', orders.map(refOf).sort(), [takeaway, ...rounds].sort());
    same(
      'one bill for the two rounds',
      bills.map((entry) => [entry.slip, entry.totalPaise, entry.orderNumbers.length]),
      [[slip, 21_500, 2]],
    );
    same('cash and UPI', payments.map((payment) => [payment.method, payment.paise]).sort(), [
      ['cash', 10_000],
      ['upi', 11_500],
    ]);
    const of = (ref) => orders.find((order) => refOf(order) === ref)?.number;
    same(
      'the kitchen hears of the two it wasn’t told about',
      (await ringing()).filter((number) => number > 12),
      [of(takeaway), of(rounds[1])].sort((x, y) => x - y),
    );

    await a.go('/studio/orders', 2_000);
    await says(a, new RegExp(`${of(takeaway)},? ${takeaway}(?!\\d)`), 'Orders shows the reference beside the number');
    await a.shot('orders', true);
    await a.go('/studio/bills', 2_000);
    await says(a, slip ?? 'no slip', 'Bills shows the reference');
    // Ten bills were there, with a refund of ₹70. Ours is on top of what they came to, to the rupee.
    const { takings } = everyBill();
    const bills11 = await a.text();
    for (const words of [
      '11 bills.',
      `Today, ₹${takings.kept.toLocaleString('en-IN')}.`,
      `Cash ₹${takings.cash.toLocaleString('en-IN')} UPI ₹${takings.upi.toLocaleString('en-IN')} Card ₹${takings.card.toLocaleString('en-IN')}`,
    ])
      yes(`Bills says “${words}”`, bills11.toLowerCase().includes(words.toLowerCase()));
    await a.shot('bills', true);
    await a.tap([slip]);
    await sleep(1_500);
    await says(a, `Slip ${slip}`, 'the bill itself has the slip');
    await a.shot('the-bill', true);
    const kitchen = await a.tab();
    await kitchen.goto(kitchenPage, { waitUntil: 'domcontentloaded' });
    const shown = await until(
      () => a.text(kitchen),
      (text) => text.includes(rounds[1]),
      8_000,
    );
    yes('the kitchen display shows the reference beside the number', new RegExp(`${of(rounds[1])} ?${rounds[1]}`).test(shown));
    await a.shot('kitchen-display', false, kitchen);
    await kitchen.setViewport({ width: 1280, height: 800 });
    await kitchen.bringToFront();
    await kitchen.reload({ waitUntil: 'domcontentloaded' });
    await until(
      () => a.text(kitchen),
      (text) => text.includes(rounds[1]),
      8_000,
    );
    await kitchen.evaluate(
      (ref) =>
        [...document.querySelectorAll('*')]
          .filter((el) => el.children.length === 0 && el.textContent.includes(ref))
          .at(-1)
          ?.scrollIntoView({ block: 'center' }),
      rounds[1],
    );
    await sleep(400);
    await a.shot('kitchen-display-wide', true, kitchen);
    await a.page.bringToFront();
    same('errors on the page', a.errors, []);
  },

  '3b: a tap on a tab in the cut leaves the banner as the way there': async () => {
    await stage();
    const a = await Device.open('phone', { width: 375, height: 667 });
    await a.ready('/studio/orders');
    await line('cut');
    await says(a, PRD.noInternet, 'Orders notices the cut', 45_000);
    await a.shot('orders-in-the-cut');
    await a.tap(['Menu'], { exact: true });
    await sleep(13_000);
    await a.shot('after-the-tab');
    await says(a, PRD.noInternet, 'the banner is still there after the tap');
    if (!a.page.url().includes(GUESS.offlinePage)) await a.tap(PRD.carryOn);
    await sleep(1_500);
    yes('it opens the page for a cut', a.page.url().includes(GUESS.offlinePage));
    await says(a, 'Sell without internet.');
    await a.shot('page-for-a-cut', true);
    // On a line that hangs, the page the tap was made on stays, with the banner.
    await line('up');
    await a.ready('/studio/orders');
    await line('hang');
    await a.tap(['Promos'], { exact: true });
    await says(a, PRD.noInternet, 'on a line that hangs, the banner comes after the tap', 20_000);
    await a.shot('after-the-tab-hanging');
    if (!a.page.url().includes(GUESS.offlinePage)) await a.tap(PRD.carryOn);
    await until(
      async () => a.page.url(),
      (url) => url.includes(GUESS.offlinePage),
      5_000,
    );
    yes('and it opens the page for a cut', a.page.url().includes(GUESS.offlinePage));
    await line('cut');
    // Opened again by its address, an owner page goes there by itself.
    await a.go('/studio/promos', 3_000);
    yes('an owner page opened in the cut goes there by itself', a.page.url().includes(GUESS.offlinePage));
  },

  '11: paid in the cut, and the order changed or was cancelled meanwhile': async () => {
    for (const what of ['amount', 'cancelled']) {
      await stage();
      const a = await Device.open(what, { width: 375, height: 760 });
      await a.ready();
      await line('cut');
      await offline(a);
      await pay(a, BEFORE.table, { UPI: BEFORE.rupees });
      await finish(a);
      // The kitchen and the owner's own phone still have internet.
      if (what === 'amount') await kitchenTap({ type: 'unavailable', lineId: 'o11:2' });
      else {
        const other = await Device.open('owner', { ownLine: true });
        await other.go('/studio/orders', 2_500);
        await other.tap(['Change'], { exact: true });
        await other.tap(['Cancel this order']);
        await other.shot('cancelling');
        await other.tap(['Cancelled at the counter.']);
        await until(
          async () => orderNumber(11).state,
          (state) => state === 'cancelled',
          8_000,
        );
        same('the order was cancelled', orderNumber(11).state, 'cancelled');
        await other.close();
      }
      await back(a);
      await says(a, /1 sale needs a look/i, 'the owner bar says one needs a look', 45_000);
      await a.shot('owner-bar');
      await openLook(a);
      if (what === 'amount') await says(a, /Order 11 is now ₹140\. You took ₹260\./, 'it says what the order is now and what was taken');
      else await says(a, /Order 11 was cancelled\. You took ₹260\./, 'it says it was cancelled and what was taken');
      await says(a, /₹260 by UPI at 1:0\d pm, slip [A-Z]{3}-\d+/, 'it says how and when');
      await a.shot('look', true);
      same('nothing is recorded', [recorded().bills.length, recorded().payments.length], [0, 0]);
      await a.go('/studio/bills', 2_000);
      await says(a, PRD.needsLook, 'Bills points to it too');
      if (what === 'amount') {
        // What it tells staff to do works: the payment at the new amount, then it's sorted out.
        await openLook(a);
        await a.tap(['Open Orders']);
        await sleep(2_500);
        await pay(a, BEFORE.table, { UPI: 140 });
        await recordedBy(0, 1);
        same(
          'the new amount is recorded',
          recorded().bills.map((bill) => bill.totalPaise),
          [14_000],
        );
      }
    }
  },

  '13: 3:55 am sent at 4:10, and an evening’s payment sent in the morning': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    await later(8 * HOUR); // 9:05 pm
    await pay(a, BEFORE.table, { Cash: BEFORE.rupees });
    await finish(a);
    const evening = now();
    await later(6 * HOUR + 50 * MINUTE); // 3:55 am
    const ref = await sell(a, [['Vada pav', 1]]);
    await pay(a, ref, { UPI: 45 });
    await finish(a);
    await later(15 * MINUTE); // 4:10 am, a new day
    await back(a);
    const { orders, bills } = await recordedBy(1, 2);
    same(
      'the order is on the day before',
      orders.map((order) => order.businessDay),
      ['2026-12-30'],
    );
    same(
      'both bills are too',
      bills.map((bill) => [bill.totalPaise, bill.businessDay]).sort((x, y) => x[0] - y[0]),
      [
        [4_500, '2026-12-30'],
        [26_000, '2026-12-30'],
      ],
    );
    yes('the evening’s bill has the evening’s time', Math.abs(Date.parse(bills.find((bill) => bill.totalPaise === 26_000)?.createdAt) - evening) < 3 * MINUTE);
    await a.go('/studio/bills?day=2026-12-30', 2_000);
    await says(a, /Arrived 31 Dec, 4:1\d am/, 'the day before says when it arrived');
    await a.shot('day-before', true);
    await a.go('/studio/bills', 2_000);
    await says(a, 'Nothing taken yet', 'the new day has no takings');
  },

  '14: the kitchen: rings within minutes, not after 2 hours, never when told': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const old = await sell(a, [['Vada pav', 1]]);
    const told = await sell(a, [['Bun maska', 1]]);
    await a.tap(PRD.told, { near: told });
    await later(2 * HOUR + 5 * MINUTE);
    const fresh = await sell(a, [['Bhel puri', 1]]);
    await back(a);
    const { orders } = await recordedBy(3, 0);
    await sleep(1_500);
    const number = (ref) => orders.find((order) => refOf(order) === ref)?.number;
    const rings = await ringing();
    same(
      'only the fresh one rings',
      [old, told, fresh].map((ref) => rings.includes(number(ref))),
      [false, false, true],
    );
    await says(a, `Check that order ${number(old)} got its food.`, 'staff are told which one was too late');
    yes('and not about the one the kitchen was told of', !(await a.text()).includes(`Check that orders`));
    await a.shot('orders', true);
    await a.tap(['They did']);
    await sleep(800);
    yes('it goes once they say so', !(await a.text()).includes('got its food'));
  },

  '16: sold out, hidden, repriced and renamed since, and marked for the owner (22)': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    await later(4 * HOUR);
    const dishes = [
      ['Vada pav', 1],
      ['Bun maska', 1],
      ['Cold coffee', 1],
      ['Bhel puri', 1],
      ['Filter coffee', 1],
    ];
    const refs = {};
    for (const [dish, count] of dishes) {
      const ref = await sell(a, [[dish, count]]);
      refs[dish] = ref;
      await a.tap(PRD.told, { near: ref });
      await pay(a, ref, { Cash: PRICE[dish] });
      await finish(a);
    }
    await change('menus', (file) => ({
      ...file,
      menus: {
        ...file.menus,
        r1: {
          ...file.menus.r1,
          categories: file.menus.r1.categories.map((group) => ({
            ...group,
            items: group.items.map((item) => ({
              ...item,
              ...{
                'Vada pav': { prices: [{ label: '', paise: 5_500 }] },
                'Bun maska': { name: 'Bun butter' },
                'Cold coffee': { soldOutOn: '2026-12-31' },
                'Bhel puri': { hidden: true },
              }[item.name],
            })),
          })),
        },
      },
    }));
    await later(16 * HOUR); // the next morning
    await back(a);
    const { orders, bills } = await recordedBy(5, 5);
    const of = (dish) => orders.find((order) => refOf(order) === refs[dish]);
    same(
      'each at the price the guest paid',
      dishes.map(([dish]) => [dish, of(dish)?.totalPaise, of(dish)?.lines[0]?.name]),
      dishes.map(([dish]) => [dish, PRICE[dish] * 100, dish]),
    );
    same('nothing needs a look, all is paid', [bills.length, orders.every((order) => order.payment)], [5, true]);
    await a.go('/studio/bills?day=2026-12-30', 2_000);
    await a.shot('bills', true);
    const rows = await a.page.evaluate(() => [...document.querySelectorAll('main li a')].map((e) => e.innerText.replace(/\s+/g, ' ')));
    const row = (dish) => rows.find((words) => words.includes(`order ${of(dish)?.number}`) && /slip/.test(words)) ?? '';
    same(
      'Bills marks what differs from the menu',
      dishes.map(([dish]) => [dish, /A price or a name differs from your menu/.test(row(dish))]),
      [
        ['Vada pav', true],
        ['Bun maska', true],
        ['Cold coffee', false],
        ['Bhel puri', false],
        ['Filter coffee', false],
      ],
    );
    same(
      'and says when each arrived',
      dishes.map(([dish]) => /Arrived 31 Dec, 9:\d\d am/.test(row(dish))),
      dishes.map(() => true),
    );
  },

  '21: an order cancelled on the device': async () => {
    await stage();
    const a = await Device.open('a', { width: 375, height: 760 });
    await a.ready();
    await line('cut');
    await offline(a);
    const quiet = await sell(a, [['Vada pav', 1]]);
    await a.tap(PRD.cancel);
    await a.shot('asks', true);
    yes('it asks first', !(await a.text()).includes(`Order ${quiet} is cancelled.`));
    await a.tap(PRD.cancel);
    await says(a, `Order ${quiet} is cancelled.`);
    const told = await sell(a, [['Bun maska', 1]]);
    await a.tap(PRD.told);
    await a.tap(PRD.cancel);
    await a.tap(PRD.cancel);
    await says(a, `Order ${told} is cancelled.`);
    await says(a, 'Tell the kitchen to stop.');
    await a.shot('cancelled', true);
    await finish(a);
    same('nothing to pay for them', Boolean(await a.find(LIVE.takePayment, { near: quiet, ms: 600 })), false);
    // Paid, or tried: no way to cancel any more.
    const paid = await sell(a, [['Bhel puri', 1]]);
    await pay(a, paid, { Cash: 60 });
    same('a paid order can’t be cancelled', Boolean(await a.find(PRD.cancel, { ms: 800 })), false);
    await back(a);
    const { orders } = await recordedBy(3, 1);
    await sleep(1_500);
    same(
      'both arrive as cancelled',
      [quiet, told].map((ref) => orders.find((order) => refOf(order) === ref)?.state),
      ['cancelled', 'cancelled'],
    );
    const rings = await ringing();
    same(
      'neither rings',
      orders.filter((order) => order.state === 'cancelled').map((order) => rings.includes(order.number)),
      [false, false],
    );
    await a.go('/studio/orders', 2_000);
    await a.tap(['Finished today']);
    await says(a, "The kitchen hadn't been told.");
    await says(a, 'The kitchen had been told.');
    await a.shot('orders', true);
  },

  'two: two devices side by side in the cut, two tabs on one, and a third with internet': async () => {
    await stage();
    const [a, b, c] = [await Device.open('a'), await Device.open('b', { who: 's' }), await Device.open('c', { ownLine: true })];
    for (const d of [a, b]) await d.ready();
    await c.go('/studio/orders', 2_500);
    await line('cut');
    await offline(a);
    await offline(b);
    const mine = await sell(a, [['Vada pav', 1]], { table: 'Table 3' });
    const theirs = await sell(b, [['Bun maska', 1]], { table: 'Table 3' });
    yes('neither device shows the other’s sale', !(await a.text()).includes(theirs) && !(await b.text()).includes(mine));
    // Another tab on the first device, open next to it.
    const first = a.page;
    a.page = await a.tab();
    await a.go(GUESS.offlinePage, 1_500);
    await says(a, mine, 'the second tab has the first tab’s order');
    await pay(a, 'Table 3', { Cash: 45 });
    const slip = (await a.text()).match(/Paid, slip ([A-Z]{3}-\d+)/)?.[1];
    yes('it is paid in the second tab', slip);
    a.page = first;
    await first.bringToFront();
    await a.tap(GUESS.done, { exact: true });
    yes(
      'the first tab knows it is paid, without a reload',
      !(
        await until(
          () => a.text(),
          (text) => !/Table 3/.test(text.split('Still to pay')[1] ?? ''),
          6_000,
        )
      )
        .split('Still to pay')[1]
        ?.includes('Table 3'),
    );
    await a.shot('first-tab', true);
    // The third sells and takes Table 7's money with internet meanwhile.
    await c.tap(LIVE.takePayment, { near: BEFORE.table });
    await pay(c, null, { UPI: BEFORE.rupees }, { open: false });
    await recordedBy(0, 1);
    await finish(c);
    await line('up');
    await recordedBy(2, 2, 60_000);
    await sleep(2_500);
    const { orders, bills } = recorded();
    same(
      'orders',
      orders.map((order) => [refOf(order), order.totalPaise]).sort(),
      [
        [mine, 4_500],
        [theirs, 4_000],
      ].sort(),
    );
    same(
      'bills, each with its own number',
      [numbers(bills), bills.map((bill) => bill.totalPaise).sort((x, y) => x - y)],
      [
        [11, 12],
        [4_500, 26_000],
      ],
    );
    // The pages for a cut sent them by themselves: nobody opened anything.
    await says(c, theirs, 'the device with internet sees the unpaid one by itself', 45_000);
    await c.shot('third-device', true);
    yes('and only that is still to pay for Table 3', /Table 3/.test(await c.text()));
    await b.shot('second-after', true);
  },

  'keys: an order and its payment with the keyboard alone': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const step = async (words, key = 'Enter') => {
      const at = await a.tabTo(words);
      if (!at) throw new Stopped(`The Tab key never reaches “${words}”.`);
      yes(`“${words}” shows that it is chosen, and is in view`, at.ring && at.inView);
      await a.shot(
        String(words)
          .toLowerCase()
          .replace(/[^a-z]+/g, '-'),
      );
      await a.page.keyboard.press(key);
      await sleep(700);
      // Whoever reads the page by ear, or goes on with Tab, is somewhere: not thrown back to the top.
      yes(`after “${words}” the keyboard keeps its place`, await a.page.evaluate(() => document.activeElement !== document.body));
    };
    await step('New order');
    await step('Vada pav');
    await step('Save the order');
    await says(a, PRD.saved);
    const at = await a.page.evaluate(() => document.activeElement?.innerText ?? '');
    yes('after the save, the keyboard is at what was saved', /is saved/.test(at) && at.length < 600);
    await step("I've told the kitchen");
    await step('Take payment');
    yes('the payment is open', Number.isFinite(await asked(a)));
    yes('the keyboard is inside it', await a.page.evaluate(() => Boolean(document.activeElement?.closest('dialog'))));
    await a.page.keyboard.press('Escape');
    await sleep(600);
    yes('Escape closes it', !(await a.page.evaluate(() => document.querySelector('dialog[open]'))));
    yes('after Escape the keyboard keeps its place', await a.page.evaluate(() => document.activeElement !== document.body));
    await step(/Take payment.*Order [A-Z]{3}-1|Order [A-Z]{3}-1.*Take payment/);
    await step('Cash');
    await step('Record ₹45');
    await says(a, /Paid, slip [A-Z]{3}-\d+\./);
    await step('Done');
    await step('Saved here');
    await a.shot('saved-here');
    await back(a);
    same('it arrives', [(await recordedBy(1, 1)).orders.length, recorded().payments.map((payment) => [payment.method, payment.paise])], [1, [['cash', 4_500]]]);
  },

  'full: when the device can’t keep it, nothing says it is saved': async () => {
    await stage();
    const a = await Device.open('a', { width: 375, height: 760 });
    await a.ready();
    await line('cut');
    await offline(a);
    await a.tap(GUESS.newOrder);
    await fillOrder(a, [['Vada pav', 1]], { table: 'Table 5' });
    await a.page.evaluate(() => {
      let n = 0;
      for (let size = 1 << 20; size > 0; size >>= 1)
        for (;;) {
          try {
            localStorage.setItem(`fill-${n}`, 'x'.repeat(size));
            n += 1;
          } catch {
            break;
          }
        }
    });
    await a.tap(GUESS.saveOrder);
    await sleep(800);
    await a.shot('not-saved');
    await says(a, "This order isn't saved.");
    yes('nothing says it is saved', !(await a.text()).includes(PRD.saved));
    await says(a, 'Vada pav', 'what was typed is still there');
    await a.page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('fill-')) localStorage.removeItem(key);
    });
    await a.tap(GUESS.saveOrder);
    await says(a, PRD.saved, 'with room again, the same tap saves it');
    await back(a);
    same('it is there once', (await recordedBy(1, 0)).orders.length, 1);
  },

  // Both ways round: the device has heard of the order from us before the cut, or only hears of it once it is back.
  'hang: the line hangs while a payment is recorded, and the page is reloaded, closed or left': async () => {
    for (const had of [true, false])
      for (const leave of ['reload', 'close', 'back', 'back twice', 'stay']) {
        const when = `${leave}, ${had ? 'the server had it' : 'it never arrived'}`;
        await stage();
        const a = await Device.open('a');
        await a.ready('/studio/bills');
        await a.tap(['Orders'], { exact: true });
        await a.sees('Orders now', 10_000);
        await a.tap(LIVE.takePayment, { near: BEFORE.table });
        await line('block?path=/api/studio/offline&method=POST');
        await line(`hold?path=/studio/orders&forward=${had ? 1 : 0}`);
        await pay(a, null, { Cash: BEFORE.rupees }, { open: false });
        await until(
          () => passed(had ? 'held, and the server had it' : 'held /studio/orders'),
          (count) => count > 0,
          10_000,
        );
        same(`${when}: what the server has`, recorded().bills.length, had ? 1 : 0);
        await says(a, PRD.recording, `${when}: it asks to keep the page open`);
        a.asked = undefined;
        if (leave === 'reload') {
          await a.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
          yes(`${when}: the browser asks before the page goes`, a.asked !== undefined);
          await line('unhold');
        }
        if (leave === 'close') {
          const old = a.page;
          a.page = await a.tab();
          await old.close({ runBeforeUnload: false });
          await line('unhold');
          await a.go('/studio/orders', 300);
        }
        if (leave.startsWith('back')) {
          await a.page.evaluate(() => {
            history.back();
          });
          await sleep(3_000);
          await a.shot(`after-back-${had}`);
          // The payment's sheet stays on top until there is an answer, so nothing under it can be tapped.
          yes(
            `${when}: after Back it is still being recorded`,
            (await a.text()).includes(PRD.recording) && (await a.page.evaluate(() => document.querySelectorAll('dialog[open]').length)) === 1,
          );
          if (leave === 'back twice') {
            await a.page.evaluate(() => {
              history.back();
            });
            await sleep(2_500);
            yes(`${when}: the second Back leaves`, !a.page.url().includes('/studio'));
          }
          await line('unhold');
          await sleep(4_000);
          await a.shot(`${leave.replace(' ', '-')}-answered-${had}`);
          await a.go('/studio/orders', 300);
        }
        if (leave === 'stay') {
          // Every try ends without an answer, and there is internet.
          await line('lose?n=99&path=/studio/orders');
          await line('unhold');
          await says(a, PRD.gotNoAnswer, `${when}: it says it is kept`, 30_000);
          await a.shot(`stay-${had}`);
          await finish(a);
          await line('lose?n=0');
        }
        // The sale can't go yet, so this is what staff see until it does. Every look counts, from the first moment.
        let offered = 0,
          looks = 0,
          slip = null;
        for (const until_ = Date.now() + 9_000; Date.now() < until_; looks += 1) {
          const text = await a.text();
          slip = text.match(/Paid here, ([A-Z]{3}-\d+)/)?.[1] ?? slip;
          if (text.includes('Orders now') && (await offers(a, BEFORE.table))) offered += 1;
          await sleep(200);
        }
        await a.shot(`${leave.replace(' ', '-')}-${had}`, true);
        if (offered > 0) console.log(`      (${when}: Table 7's payment was offered in ${offered} of ${looks} looks)`);
        yes(`${when}: at the end of 9 seconds it isn't offered again`, !(await offers(a, BEFORE.table)));
        // The browser may have sent it again by itself once the line was free: then it is recorded, and there is nothing to say.
        if (recorded().bills.length === 0) yes(`${when}: Orders says it is paid here, with its slip`, slip);
        await line('unblock');
        await a.go('/studio/orders', 500);
        await recordedBy(0, 1, 45_000);
        await sleep(6_000);
        same(
          `${when}: one bill, one payment`,
          [recorded().bills.map((bill) => [bill.orderNumbers, bill.totalPaise]), recorded().payments.map((payment) => [payment.method, payment.paise])],
          [[[[11], 26_000]], [['cash', 26_000]]],
        );
        await a.go('/studio/orders', 2_500);
        const text = await a.text();
        yes(`${when}: nothing needs a look or waits`, !PRD.needsLook.test(text) && !/still to send|Paid here/.test(text));
      }
  },

  'again: a lost reply on an order, a try to change it, a reload, a cut and saving it': async () => {
    for (const had of [true, false]) {
      const when = had ? 'the server had it' : 'it never arrived';
      await stage();
      const a = await Device.open('a', had ? {} : { width: 375, height: 760 });
      await a.ready('/studio/orders/new');
      await fillOrder(a, [['Vada pav', 2]], { table: 'Table 2' });
      await line('block?path=/api/studio/offline&method=POST');
      await line(had ? 'lose?n=99&path=/studio/orders/new' : 'block?path=/studio/orders/new&method=POST');
      await a.tap(LIVE.send);
      await says(a, PRD.noAnswer, `${when}: it says there was no answer`, 25_000);
      await says(a, PRD.lockLive, `${when}: it says why it can't change`);
      await a.shot(`locked-${had}`, true);
      same(`${when}: what the server has`, recorded().orders.length, had ? 1 : 0);
      const locked = async (at) => {
        // As hard as anyone can try: every button with the dish's name, whether it looks dead or not.
        await a.page.evaluate(() => {
          for (const e of document.querySelectorAll('button'))
            if (/^(Bun maska|Vada pav)|(add|one more|one less|remove|take off).*(vada pav|bun maska)/i.test(`${e.innerText} ${e.getAttribute('aria-label') ?? ''}`.trim()))
              e.click();
        });
        await sleep(400);
        const text = await a.text();
        yes(`${when}, ${at}: it is still 2 Vada pav for ₹90`, /2 × Vada pav/.test(text) && !/× Bun maska/.test(text) && /Total ₹90/.test(text));
      };
      await locked('after a try to change it');
      await a.page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(2_500);
      if (!had) {
        yes('a phone’s bar says to send it again', await a.find(['Check it and send again']));
        await a.tap(['Check it and send again']);
      }
      await says(a, PRD.lockLive, `${when}: after a reload it is still locked`);
      yes(`${when}: it offers to send it again`, (await a.find(['Send again'], { exact: true })) && (await a.find(['Send again and take payment'])));
      await locked('after a reload');
      await a.shot(`reloaded-${had}`);
      await line('cut');
      if (!had) {
        await a.page.keyboard.press('Escape');
        await sleep(500);
      }
      await carryOn(a);
      await sleep(800);
      if (!had) {
        await says(a, PRD.lockCut, `${when}: a phone says so before the order is opened`);
        await a.tap(GUESS.checkOrder);
      }
      await says(a, PRD.lockCut, `${when}: the page for a cut says to save it as it is`);
      await a.shot(`in-the-cut-${had}`, true);
      await locked('in the cut');
      await a.tap(GUESS.saveOrder);
      await says(a, PRD.saved);
      await says(a, PRD.maybeSent, `${when}: it says the kitchen may have it`);
      await a.shot(`kept-${had}`, true);
      const ref = (await a.refs())[0];
      await line('unblock');
      await line('lose?n=0');
      await back(a);
      await recordedBy(1, 0, 45_000);
      await until(() => passed('POST /api/studio/offline 200'), Boolean, 45_000);
      await sleep(3_000);
      same(
        `${when}: one order, once in the kitchen`,
        [recorded().orders.map((order) => [order.number, order.totalPaise, order.table?.name, refOf(order)]), (await ringing()).filter((number) => number > 12)],
        [[[13, 9_000, 'Table 2', ref]], [13]],
      );
      await a.go('/studio/orders/new', 2_000);
      yes(`${when}: the next order starts empty`, !/Vada pav, \d|× Vada pav|may already be with/.test(await a.text()));
    }
    // With internet, without a cut.
    await stage();
    const a = await Device.open('a');
    await a.ready('/studio/orders/new');
    await fillOrder(a, [['Vada pav', 2]], { table: 'Table 2' });
    await line('lose?n=99&path=/studio/orders/new');
    await a.tap(LIVE.send);
    await says(a, PRD.lockLive, undefined, 25_000);
    await line('lose?n=0');
    await a.tap(['Send again'], { exact: true });
    await says(a, 'Order 13 is with the kitchen', 'sent again, it is the same order', 10_000);
    await a.shot('sent-again', true);
    same(
      'sent again: one order, once in the kitchen',
      [recorded().orders.map((order) => [order.number, order.totalPaise]), (await ringing()).filter((number) => number > 12)],
      [[[13, 9_000]], [13]],
    );
  },

  'other: the same secret with other dishes is refused, live and from the device': async () => {
    for (const live of [true, false]) {
      const when = live ? 'live' : 'from the device';
      await stage();
      const a = await Device.open('a');
      await a.ready('/studio/orders/new');
      await fillOrder(a, [['Vada pav', 2]], { table: 'Table 2' });
      // A duplicated tab has the same order in it, as the browser copies what the tab keeps.
      const first = a.page;
      const opened = new Promise((done) => first.once('popup', done));
      await first.evaluate(() => {
        window.open('/studio/orders/new');
      });
      const copy = await opened;
      await copy.setViewport(a.size);
      copy.on('dialog', (dialog) => void dialog.accept().catch(() => undefined));
      await a.inject(copy);
      await copy.reload({ waitUntil: 'domcontentloaded' });
      await sleep(2_500);
      a.page = copy;
      await copy.bringToFront();
      if (!/2 × Vada pav|Vada pav, 2|₹90/.test(await a.text())) throw new Stopped(`The copied tab hasn't got the order. The page: ${(await a.text()).slice(0, 300)}`);
      await a.dish('Bun maska');
      a.page = first;
      await first.bringToFront();
      await a.tap(LIVE.send);
      await recordedBy(1, 0);
      const before = JSON.stringify(recorded().orders[0].lines.map((entry) => [entry.name, entry.quantity]));
      a.page = copy;
      await copy.bringToFront();
      const unchanged = () =>
        same(
          `${when}: the first order is unchanged, alone, and once in the kitchen`,
          [recorded().orders.map((order) => [order.number, order.totalPaise, JSON.stringify(order.lines.map((entry) => [entry.name, entry.quantity]))])],
          [[[13, 9_000, before]]],
        );
      if (live) {
        await a.tap(LIVE.send);
        await says(a, /Order 13 was already sent with other dishes/, 'live: it says so', 10_000);
        await says(a, 'What you typed:');
        await says(a, 'Bun maska');
        yes('live: it offers “Nothing is missing”', await a.find(['Nothing is missing']));
        await a.shot('refused-live', true);
        unchanged();
        same(
          'live: once in the kitchen',
          (await ringing()).filter((number) => number > 12),
          [13],
        );
        await a.tap(['Open order 13']);
        await sleep(2_000);
        yes('live: it opens that order', (await a.page.evaluate(() => location.search)).includes('order='));
        await says(a, /What you typed:.*Bun maska/, 'live: what was typed is there too');
        await a.shot('that-order', true);
        await a.dish('Bun maska');
        await a.tap(['Save the order']);
        await until(
          async () => recorded().orders[0].totalPaise,
          (paise) => paise === 13_000,
          8_000,
        );
        same(
          'live: what was missing goes on that order',
          recorded().orders.map((order) => [order.number, order.totalPaise]),
          [[13, 13_000]],
        );
        await a.go('/studio/orders/new', 2_000);
        yes('live: then it is done with', !(await a.text()).includes('What you typed:'));
        continue;
      }
      await line('cut');
      await carryOn(a);
      await a.tap(GUESS.saveOrder);
      await says(a, PRD.saved);
      const ref = (await a.refs())[0];
      await pay(a, 'Table 2', { UPI: 130 });
      const slip = (await a.text()).match(/Paid, slip ([A-Z]{3}-\d+)/)?.[1];
      await back(a);
      await says(a, PRD.needsLook, 'from the device: it needs a look', 45_000);
      unchanged();
      same(
        'from the device: once in the kitchen',
        (await ringing()).filter((number) => number > 12),
        [13],
      );
      await openLook(a);
      await a.shot('refused-from-the-device', true);
      await says(a, /Order 13 was already sent with other dishes\. Change it in Orders\./);
      await says(a, new RegExp(`Order ${ref}, Table 2, ₹130`), 'from the device: what this device has');
      await says(a, /1 × Bun maska/, 'from the device: and its dishes');
      // The payment went by itself, and the order is worth less than what was taken.
      await says(a, /Order 13 is now ₹90\. You took ₹130\./, 'from the device: its payment went by itself, and says what differs', 15_000);
      await says(a, `₹130 by UPI`, 'from the device: what was taken');
      yes('from the device: the payment’s slip is there', slip && (await a.text()).includes(slip));
      same('from the device: no bill at a wrong amount', recorded().bills.length, 0);
      await a.shot('and-its-payment', true);
      yes(
        'from the device: it never offers to try again or to tell the kitchen',
        !(await a.find(PRD.tryAgain, { ms: 500 })) && !(await a.find(PRD.told, { ms: 500 })) && !(await a.find(PRD.printTicket, { ms: 500 })),
      );
      await a.tap(['Open Orders']);
      await sleep(2_000);
      yes('from the device: Orders lets staff change order 13', await a.find(['Change'], { near: '13' }));
      await a.shot('orders-from-the-card', true);
    }
  },

  'round: a table with a round paid here and another added is charged for the new one only': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    await pay(a, BEFORE.table, { UPI: BEFORE.rupees });
    const slip = (await a.refs())[0];
    await finish(a);
    // In the cut.
    const second = await sell(a, [['Vada pav', 1]], { table: BEFORE.table });
    await a.tap(PRD.told);
    const inCut = await pay(a, BEFORE.table, { Cash: 45 });
    same('in the cut, only the new round is to pay', inCut, 45);
    await finish(a);
    // With internet, before the payments could go.
    await line('block?path=/api/studio/offline&method=POST');
    await line('up');
    await a.go('/studio/orders', 3_000);
    await says(a, `Paid here, ${slip}`, 'Orders says the first round is paid here');
    await a.shot('paid-here', true);
    yes('Table 7 isn’t to pay', !(await offers(a, BEFORE.table)));
    await a.go('/studio/orders/new', 2_000);
    await fillOrder(a, [['Bun maska', 1]], { table: BEFORE.table });
    await a.tap(LIVE.send);
    await until(
      async () => recorded().orders.length,
      (count) => count === 1,
      8_000,
    );
    await a.go('/studio/orders', 3_000);
    await a.shot('another-round', true);
    await a.tap(LIVE.takePayment, { near: BEFORE.table });
    await says(a, `Order 11 is paid here, slip ${slip}.`, 'the sheet says what was paid here');
    const live = await pay(a, null, { Card: 40 }, { open: false });
    same('live, only the new round is to pay', live, 40);
    await recordedBy(1, 1);
    await finish(a);
    await line('unblock');
    await a.go('/studio/orders', 500);
    await recordedBy(2, 3, 45_000);
    await sleep(3_000);
    const { orders, bills, payments } = recorded();
    const of = (test) => orders.find(test)?.number;
    same(
      'three bills, each for its own round',
      bills.map((bill) => [bill.orderNumbers, bill.totalPaise]).sort((x, y) => x[1] - y[1]),
      [
        [[of((order) => order.totalPaise === 4_000)], 4_000],
        [[of((order) => refOf(order) === second)], 4_500],
        [[11], 26_000],
      ],
    );
    same(
      'and three payments',
      payments.map((payment) => [payment.method, payment.paise]).sort((x, y) => x[1] - y[1]),
      [
        ['card', 4_000],
        ['cash', 4_500],
        ['upi', 26_000],
      ],
    );
    await a.go('/studio/orders', 2_500);
    yes('nothing needs a look', !PRD.needsLook.test(await a.text()));
  },

  'gone: an order sorted out while its payment waits': async () => {
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('cut');
    await offline(a);
    const ref = await sell(a, [['Vada pav', 1]]);
    await a.tap(PRD.told);
    await finish(a);
    await pay(a, ref, { Cash: 45 });
    const slip = (await a.text()).match(/Paid, slip ([A-Z]{3}-\d+)/)?.[1];
    yes('it is paid', slip);
    await finish(a);
    // Nothing staff do makes us refuse an order, so this stands in for a fault in the device's own sum: ₹45 kept as ₹46.
    const spoilt = await a.page.evaluate(
      () =>
        Object.keys(localStorage).filter((key) => {
          const text = localStorage.getItem(key);
          if (!/"kind":"order"/.test(text) || !/"totalPaise":4500/.test(text)) return false;
          localStorage.setItem(key, text.replace('"totalPaise":4500', '"totalPaise":4600'));
          return true;
        }).length,
    );
    if (spoilt !== 1) throw new Stopped(`${spoilt} kept orders to spoil, not 1.`);
    await back(a);
    await says(a, PRD.needsLook, 'it needs a look', 60_000);
    same('nothing is recorded', [recorded().orders.length, recorded().bills.length], [0, 0]);
    await openLook(a);
    await a.shot('the-order', true);
    await says(a, `Already taken for it: ₹45 by cash, slip ${slip}. It waits here too, so don’t take it again.`, 'the order’s card says what was taken');
    await a.tap(PRD.sorted);
    await a.shot('asks', true);
    await says(a, `A payment of ₹45, slip ${slip}, waits for it and can’t be recorded without it.`, 'the question says what the payment loses');
    await a.tap(GUESS.confirmSorted);
    await says(a, "Its order was sorted out here, so this payment can't be recorded by itself.", 'the payment is on a card of its own', 45_000);
    await a.shot('the-payment', true);
    const text = await a.text();
    yes('it says what was taken', text.includes(`₹45 by cash`) && text.includes(slip));
    yes('it doesn’t offer to try again', !(await a.find(PRD.tryAgain, { ms: 500 })));
    await a.page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(2_500);
    await says(a, "Its order was sorted out here, so this payment can't be recorded by itself.", 'it is still there after a reload');
    // Staff can't close it.
    await a.signIn('s');
    await a.go('/studio/orders', 3_000);
    await says(a, PRD.needsLook, 'staff see that it needs a look too', 10_000);
    await openLook(a);
    yes('staff can’t close it', !(await a.find(PRD.sorted, { ms: 800 })));
    await a.shot('staff', true);
    await a.signIn('o');
    await a.go('/studio/orders', 3_000);
    await openLook(a);
    await a.tap(PRD.sorted);
    await says(a, PRD.notInTakings, 'it asks a second time');
    await a.tap(GUESS.confirmSorted);
    await sleep(1_500);
    await a.shot('closed', true);
    yes(
      'then it is gone',
      !(await a.page.evaluate((wanted) => [...document.querySelectorAll('main li')].some((e) => e.getClientRects().length > 0 && e.innerText.includes(wanted)), slip)),
    );
    await a.go('/studio/orders', 3_000);
    yes('and nothing waits or needs a look', !PRD.needsLook.test(await a.text()) && !/still to send/.test(await a.text()));
    same('nothing was recorded', [recorded().orders.length, recorded().bills.length], [0, 0]);
  },

  'change: dishes added to an order we have, when the line goes during a refresh': async () => {
    await stage();
    const a = await Device.open('a');
    const lost = [];
    for (const wait of [0, 30, 60]) {
      await line('up');
      await a.ready('/studio/orders/new?order=o12');
      await a.dish('Bun maska');
      const mine = a.page;
      const other = await a.tab();
      await other.bringToFront();
      await sleep(1_500);
      await mine.bringToFront();
      await sleep(wait);
      await line('cut');
      await sleep(6_000);
      await a.shot(`change-${wait}`);
      await other.close();
      await line('up');
      if (!/order=o12/.test(mine.url())) {
        await a.go('/studio/orders/new?order=o12', 2_500);
        if (!/Bun maska ₹|× Bun maska|Bun maska, 1/.test((await a.text()).split('Total')[0].split('2 × Vada pav')[1] ?? '')) lost.push(`${wait} ms`);
        await a.shot(`change-back-${wait}`);
      }
    }
    same('nothing typed is lost', lost, []);
  },

  'late: the first dish is typed while a refresh is on its way, and the line goes': async () => {
    await stage();
    const a = await Device.open('a');
    let moved = 0;
    for (const path of ['/studio/orders/new', '/studio/orders/new?order=o12'])
      for (const wait of [0, 10, 20, 30, 40, 60]) {
        const when = `${path}, ${wait} ms`;
        await line('up');
        await a.go('/studio/orders', 1_000);
        await a.page.evaluate(() => sessionStorage.clear());
        await a.ready(path);
        const mine = a.page;
        const other = await a.tab();
        await other.bringToFront();
        await sleep(1_500);
        const dish = await mine.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.innerText.trim().startsWith('Bun maska')));
        await mine.bringToFront();
        await sleep(wait);
        await dish.evaluate((e) => e.click());
        await line('cut');
        await sleep(6_000);
        // A page that "couldn't load" is `torn`'s to report: here only the dish counts.
        const went = await mine.evaluate((at) => !location.href.endsWith(at) || /couldn.t load/i.test(document.body.innerText), path);
        if (went) moved += 1;
        await other.close();
        await line('up');
        if (went) await a.go(path, 2_500);
        yes(`${when}: the dish is still there${went ? ' after the page went' : ''}`, (await orderText(a)).includes('Bun maska'));
        await a.shot(`${path.includes('?') ? 'change' : 'new'}-${wait}`);
      }
    console.log(`      (the page went to the one for a cut ${moved} of 12 times)`);
  },
  'torn: the line goes in the middle of a refresh': async () => {
    await stage();
    const a = await Device.open('a');
    for (const [path, dish] of [
      ['/studio/orders', false],
      ['/studio/orders/new', true],
      ['/studio/orders/new?order=o12', true],
    ])
      for (const at of [0.1, 0.5, 0.9]) {
        const when = `${path}, ${at * 100}% of it came`;
        await line('up');
        await a.go('/studio/orders', 1_000);
        await a.page.evaluate(() => sessionStorage.clear());
        await a.ready(path);
        const before = await passed('torn');
        const tear = () => line(`tear?path=${path.split('?')[0]}&at=${at}`);
        if (!dish) await tear();
        else {
          // It asks when someone comes back to it, and the first dish is typed before the answer is there.
          const mine = a.page;
          const other = await a.tab();
          await other.bringToFront();
          await sleep(1_000);
          const button = await mine.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.innerText.trim().startsWith('Bun maska')));
          await tear();
          await mine.bringToFront();
          await sleep(15);
          await button.evaluate((e) => e.click());
          await other.close();
        }
        const torn = await until(
          () => passed('torn'),
          (count) => count > before,
          15_000,
        );
        if (torn === before) await line('cut');
        await sleep(12_000);
        const text = await a.text();
        await a.shot(`${path.replace(/\W+/g, '-')}-${at * 100}`);
        console.log(`      (${when}, ${torn > before ? 'torn' : 'no refresh'}: ${a.page.url().replace(LINE, '')} says “${text.slice(0, 90)}”)`);
        yes(`${when}: the page still stands, with the way to bill in the cut`, !/couldn.t load/i.test(text) && /No internet/.test(text));
        if (/couldn.t load/i.test(text)) {
          await a.tap(['Reload'], { exact: true });
          await sleep(12_000);
          console.log(`      (${when}: after Reload in the cut ${a.page.url().replace(LINE, '')} says “${(await a.text()).slice(0, 90)}”)`);
        }
        await line('up');
        await a.go(path, 2_500);
        if (dish) yes(`${when}: the dish comes back`, (await orderText(a)).includes('Bun maska'));
      }
    // The same for the answer to a payment, which we had.
    for (const at of [0.1, 0.5, 0.9]) {
      const when = `a payment, ${at * 100}% of the answer came`;
      await stage();
      const b = await Device.open('b');
      await b.ready();
      await line(`tear?path=/studio/orders&method=POST&at=${at}`);
      await pay(b, BEFORE.table, { Cash: BEFORE.rupees });
      await sleep(15_000);
      const text = await b.text();
      await b.shot(`payment-${at * 100}`);
      console.log(`      (${when}: ${b.page.url().replace(LINE, '')} says “${text.slice(0, 160)}”)`);
      yes(`${when}: the page still stands`, !/couldn.t load/i.test(text));
      await line('up');
      await b.go('/studio/orders', 3_000);
      yes(`${when}: it isn't offered again`, !(await offers(b, BEFORE.table)));
      await sleep(20_000);
      same(`${when}: one bill, paid once`, [recorded().bills.length, recorded().payments.map((payment) => payment.paise)], [1, [26_000]]);
      yes(`${when}: nothing needs a look`, !PRD.needsLook.test(await b.text()));
      await b.close();
    }
  },
  'stays: the page never moves under someone taking an order, whenever the line goes': async () => {
    await stage();
    const a = await Device.open('a');
    const moved = [];
    for (const wait of [0, 30, 60, 100, 150, 200, 300, 500, 0, 30, 60, 100]) {
      await line('up');
      await a.ready('/studio/orders/new');
      if (!(await a.sees('₹45 Vada', 200)) && !/1 × Vada pav|₹45 Send/.test(await a.text())) await a.dish('Vada pav');
      const mine = a.page;
      const other = await a.tab();
      await other.bringToFront();
      await sleep(1_500);
      const at = mine.url();
      // Staff look at another tab and come back, which is when the page asks for what is new.
      await mine.bringToFront();
      await sleep(wait);
      await line('cut');
      await sleep(6_000);
      if (mine.url() !== at) {
        moved.push(`${wait} ms: ${new URL(mine.url()).pathname}${new URL(mine.url()).hash}`);
        await a.shot(`moved-${wait}`);
      }
      await other.close();
    }
    same('the page stayed each time', moved, []);
  },

  'lost: a live order whose reply was lost counts once in what the table pays': async () => {
    for (const heard of [true, false]) {
      const when = heard ? 'when the device heard of it from us' : 'when it hadn’t';
      await stage();
      const a = await Device.open('a');
      await a.ready('/studio/orders/new');
      await fillOrder(a, [['Vada pav', 2]], { table: BEFORE.table });
      await line(`block?path=/api/studio/offline&method=${heard ? 'POST' : 'GET'}`);
      // Every try is lost until the cut: Chrome sends it once more by itself when a used connection ends without an answer.
      await line(`lose?n=${heard ? 99 : 1}&path=/studio/orders/new${heard ? '' : '&then=cut'}`);
      await a.tap(LIVE.send);
      await until(
        () => passed('reply lost'),
        (count) => count >= 1,
        10_000,
      );
      await sleep(1_500);
      same(
        `${when}, the server had saved it`,
        recorded().orders.map((order) => order.totalPaise),
        [9_000],
      );
      if (heard) {
        const before = await passed('GET /api/studio/offline');
        const tab = await a.tab();
        await tab.goto(`${LINE}/studio/orders`, { waitUntil: 'domcontentloaded' });
        if (
          (await until(
            () => passed('GET /api/studio/offline'),
            (count) => count > before,
            20_000,
          )) <= before
        )
          throw new Stopped('The device never asked for the unpaid orders again.');
        await sleep(1_500);
        await line('cut');
        await tab.close();
        await a.page.bringToFront();
      }
      await line('unblock');
      await line('lose?n=0');
      await a.shot(heard ? 'after-the-cut' : 'cut-at-once');
      // It may have been sent, so it is locked: staff take it along and save it as it is.
      if (heard) {
        await carryOn(a);
        await says(a, PRD.lockCut);
        await a.tap(GUESS.saveOrder);
      }
      // Until the page has said what became of it: staff don't leave while it still says so.
      await until(
        async () => a.page.url(),
        (url) => url.includes(GUESS.offlinePage),
        20_000,
      );
      await a.shot(heard ? 'then' : 'then-at-once');
      await offline(a);
      const ref = (await a.refs())[0];
      yes(`${when}, the order is kept on the device too, with a reference`, ref);
      if (heard) await says(a, /Orders? (11, )?13(?!\d)/, 'it goes by our number once we turn out to have it');
      const amount = await pay(a, BEFORE.table, { Cash: BEFORE.rupees + 90 });
      same(`${when}, Table 7 pays for it once`, amount, BEFORE.rupees + 90);
      await finish(a);
      await back(a);
      await until(
        () => passed('POST /api/studio/offline 200'),
        (count) => count >= 2,
        45_000,
      );
      await sleep(3_000);
      const { orders, bills, payments } = recorded();
      same(
        `${when}, one order, one bill for both rounds, the right amount`,
        [
          orders.map((order) => [order.number, refOf(order)]),
          bills.map((bill) => [[...bill.orderNumbers].sort((x, y) => x - y), bill.totalPaise]),
          payments.map((payment) => payment.paise),
        ],
        [[[13, ref]], [[[11, 13], 35_000]], [35_000]],
      );
      yes(`${when}, nothing needs a look`, !PRD.needsLook.test(await a.text()));
    }
  },
  'twice: a payment taken again while the first one is still being answered, or its page has just gone': async () => {
    /** Table 7's cash is on its way from `d`, and no answer comes. */
    const send = async (d, had) => {
      await line('block?path=/api/studio/offline&method=POST');
      await line(`hold?path=/studio/orders&forward=${had ? 1 : 0}`);
      await pay(d, BEFORE.table, { Cash: BEFORE.rupees });
      await until(
        () => passed(had ? 'held, and the server had it' : 'held /studio/orders'),
        (count) => count > 0,
        10_000,
      );
      await line('hold?path=/nowhere');
    };
    const onceOnly = (when) =>
      same(
        `${when}: one bill, paid once`,
        [recorded().bills.map((bill) => [bill.orderNumbers, bill.totalPaise]), recorded().payments.map((payment) => payment.paise)],
        [[[[11], 26_000]], [26_000]],
      );

    // On the same device nobody can take it again: from a tab that has the payment open already, or a page opened as the first one goes.
    for (const had of [true, false])
      for (const how of ['another tab', 'closed', 'closed after the new page opened']) {
        const when = `${how}, ${had ? 'the server had it' : 'it never arrived'}`;
        await stage();
        const a = await Device.open('a');
        await a.ready();
        const front = a.page;
        const next = await a.tab();
        if (how === 'another tab') {
          a.page = next;
          await a.go('/studio/orders', 2_500);
          await a.tap(LIVE.takePayment, { near: BEFORE.table });
          a.page = front;
        } else await next.evaluateOnNewDocument(watchOffers, BEFORE.table);
        await front.bringToFront();
        await send(a, had);
        a.page = next;
        await next.bringToFront();
        if (how === 'closed') await front.close({ runBeforeUnload: false });
        if (how !== 'another tab') await a.go('/studio/orders', 1_000);
        if (how === 'closed after the new page opened') await front.close({ runBeforeUnload: false });
        await sleep(3_000);
        // "Record" waits for how they paid, so that is what must be gone.
        yes(`${when}: it can't be recorded again`, !(await a.find(['UPI'], { exact: true, ms: 500 })));
        yes(`${when}: nor is it offered`, how === 'another tab' || !(await offers(a, BEFORE.table)));
        if (!had || how === 'another tab') await says(a, /paid here/i, `${when}: it says why`);
        await a.shot('not-again', true);
        if (how !== 'another tab') {
          const { shown, tappable, opened } = await next.evaluate(() => window.__offers);
          console.log(
            `      (${when}: the button was there for ${Math.round(shown)} ms and could be tapped for ${Math.round(tappable)} ms${opened ? '; tapped at once, it opened' : ''})`,
          );
          yes(`${when}: a tap could open it for less than a second`, tappable < 1_000);
        }
        await line('unhold');
        await line('unblock');
        await a.go('/studio/orders', 1_000);
        await recordedBy(0, 1, 45_000);
        await sleep(12_000);
        onceOnly(when);
        await a.go('/studio/orders', 3_000);
        yes(`${when}: nothing needs a look`, !PRD.needsLook.test(await a.text()));
        await a.close();
      }

    // Another device can't know, so there the guest may pay twice. It never goes unnoticed.
    for (const had of [true, false])
      for (const cut of [false, true]) {
        const when = `another device, ${had ? 'the server had the first' : 'the first never arrived'}${cut ? ', and the line goes during the second' : ''}`;
        await stage();
        const a = await Device.open('a');
        const b = await Device.open('b');
        await a.ready();
        await b.ready();
        await b.tap(LIVE.takePayment, { near: BEFORE.table });
        await a.page.bringToFront();
        await send(a, had);
        await b.page.bringToFront();
        if (cut) await line('lose?n=1&path=/studio/orders&then=cut');
        await pay(b, null, { UPI: BEFORE.rupees }, { open: false });
        await sleep(3_000);
        await b.shot('second', true);
        const told = !cut && had;
        if (told) await says(b, /Order 11 is already paid/, `${when}: staff are told at once`);
        same(`${when}: never two bills`, recorded().bills.length, 1);
        // The first gets no answer: its device keeps it and sends it again.
        await line('up');
        if (!had) await line('lose?n=9&path=/studio/orders');
        await line('unhold');
        await sleep(12_000);
        await line('lose?n=0');
        await line('unblock');
        for (const d of [a, b]) {
          await d.page.bringToFront();
          await d.go('/studio/orders', 1_000);
        }
        await sleep(25_000);
        onceOnly(when);
        same(`${when}: the first that arrived counts`, recorded().payments[0]?.method, had ? 'cash' : 'upi');
        if (told) continue;
        // The device whose money isn't recorded says so.
        const late = had ? b : a;
        await late.page.bringToFront();
        await late.go('/studio/orders', 3_000);
        await says(late, PRD.needsLook, `${when}: the other one needs a look`);
        await openLook(late);
        await says(late, /Order 11 is already paid/, `${when}: it says the order is paid`);
        await says(late, 'If the guest paid twice, give the money back.', `${when}: and what to do`);
        await says(late, /This device took ₹260 by (cash|UPI) at 1:\d\d pm, slip [A-Z]{3}-\d+/, `${when}: and what was taken`);
        await late.shot('look', true);
        await a.close();
        await b.close();
      }
  },
  'noroom: a payment on a full device, its answer lost and its page closed': async () => {
    // `room` comes back never, before it is sent, or while its answer is on its way.
    for (const what of ['we have it', 'it never arrived', 'another device was paid'])
      for (const tabs of [1, 2])
        for (const room of ['never', 'before', 'halfway']) {
          const when = `${what}, ${tabs} tab${tabs > 1 ? 's' : ''}, room ${room}`;
          const had = what === 'we have it',
            twice = what === 'another device was paid';
          await stage();
          const a = await Device.open('a');
          const b = twice ? await Device.open('b') : null;
          await b?.ready();
          await a.ready();
          await line('block?path=/api/studio/offline&method=POST');
          await line(`hold?path=/studio/orders&forward=${had ? 1 : 0}`);
          await pay(a, BEFORE.table, { Cash: BEFORE.rupees });
          await until(
            () => passed(had ? 'held, and the server had it' : 'held /studio/orders'),
            (count) => count > 0,
            10_000,
          );
          await line('hold?path=/nowhere');
          yes(`${when}: the storage is full`, await fillUp(a));
          same(`${when}: the payment is noted`, await notes(a), 1);
          if (twice) {
            await pay(b, BEFORE.table, { UPI: BEFORE.rupees });
            await recordedBy(0, 1, 8_000);
            await finish(b);
            await a.page.bringToFront();
          }
          const front = a.page;
          const open = [];
          for (let n = 0; n < tabs; n += 1) {
            const next = await a.tab();
            await next.evaluateOnNewDocument(watchOffers, BEFORE.table, false);
            next.on('response', (reply) => {
              if (reply.request().method() === 'POST' && reply.url().includes('/api/studio/offline') && reply.ok())
                yes(`${when}: the answer carries our time`, Math.abs(Date.parse(reply.headers()['x-server-time']) - now()) < 10_000);
            });
            open.push(next);
          }
          await front.close({ runBeforeUnload: false });
          await Promise.all(open.map((page) => page.goto(`${LINE}/studio/orders`, { waitUntil: 'domcontentloaded' })));
          for (const page of open) {
            a.page = page;
            await page.bringToFront();
            await fillUp(a);
          }
          await line('unhold');
          await sleep(4_000);
          same(`${when}: still noted, and nothing more is recorded`, [await notes(a), recorded().bills.length], [1, had || twice ? 1 : 0]);
          await a.shot('noted', true);
          if (room === 'before') await makeRoom(a);
          if (room === 'halfway') await line('hold?path=/api/studio/offline&forward=1');
          await line('unblock');
          if (room === 'halfway') {
            const before = await passed('held, and the server had it');
            await until(
              () => passed('held, and the server had it'),
              (count) => count > before,
              40_000,
            );
            await makeRoom(a);
            await line('unhold');
          }
          // Each tab gets its turn in front, as a hidden one waits.
          for (let n = 0; n < 4; n += 1)
            for (const page of open) {
              await page.bringToFront();
              await sleep(12_000 / tabs);
            }
          same(
            `${when}: one bill, paid once`,
            [recorded().bills.map((bill) => [bill.orderNumbers, bill.totalPaise]), recorded().payments.map(({ method, paise }) => [method, paise])],
            [[[[11], 26_000]], [[twice ? 'upi' : 'cash', 26_000]]],
          );
          let seen = 0;
          for (const [n, page] of open.entries()) {
            a.page = page;
            await page.bringToFront();
            await sleep(500);
            const { tappable } = await page.evaluate(() => window.__offers);
            yes(`${when}: tab ${n + 1} never offered the payment (${Math.round(tappable)} ms)`, tappable < 1_000);
            await a.go('/studio/orders', 3_000);
            yes(`${when}: nor after a reload`, !(await offers(a, BEFORE.table)));
            await a.shot(`tab-${n + 1}`, true);
            if (!twice) {
              yes(`${when}: nothing needs a look`, !PRD.needsLook.test(await a.text()));
              continue;
            }
            await says(a, PRD.needsLook, `${when}: tab ${n + 1} says it needs a look`, 30_000);
            await openLook(a);
            await says(a, /Order 11 is already paid/, `${when}: the card says it is paid`, 30_000);
            await says(a, 'If the guest paid twice, give the money back.', `${when}: and what to do`);
            await says(a, /This device took ₹260 by cash at 1:\d\d pm/, `${when}: and what was taken`);
            yes(`${when}: no number nobody has`, !/[A-Z]{3}-\d{6,}/.test(await a.text()));
            await a.shot(`look-${n + 1}`, true);
            seen += 1;
          }
          if (twice) {
            await a.tap(PRD.sorted);
            await sleep(500);
            await a.tap(GUESS.confirmSorted);
            await sleep(1_500);
            await a.go('/studio/orders', 15_000);
            yes(`${when}: once it is sorted out it doesn't come back`, seen > 0 && !PRD.needsLook.test(await a.text()));
          }
          same(`${when}: still paid once`, recorded().payments.length, 1);
          await a.close();
          await b?.close();
        }

    // In a cut, the page for it says that we don't know.
    await stage();
    const a = await Device.open('a');
    await a.ready();
    await line('hold?path=/studio/orders&forward=0');
    await pay(a, BEFORE.table, { Cash: BEFORE.rupees });
    await until(
      () => passed('held /studio/orders'),
      (count) => count > 0,
      10_000,
    );
    await fillUp(a);
    const front = a.page;
    a.page = await a.tab();
    await line('cut');
    await line('unhold');
    await line('cut');
    await front.close({ runBeforeUnload: false });
    await offline(a);
    await fillUp(a);
    await sleep(2_000);
    await says(a, "We don't know if this payment reached us: ₹260 by cash for order 11.", 'in a cut: the card says so', 25_000);
    await says(a, 'Not confirmed in your orders or takings yet.', 'in a cut: and the line above it');
    yes('in a cut: it is not offered', !(await offers(a, BEFORE.table)));
    await a.shot('in-the-cut', true);
    await line('up');
    await recordedBy(0, 1, 60_000);
    await sleep(3_000);
    same(
      'in a cut: recorded once the line is back',
      recorded().payments.map(({ method, paise }) => [method, paise]),
      [['cash', 26_000]],
    );
    yes('in a cut: then the card is gone', !(await a.text()).includes("We don't know if this payment"));
    await a.shot('back', true);
  },
  // Without room for even a note, one that never arrived is gone with its page: nothing says so, and the guest is asked again. This only says what happens.
  'nonote: a payment on a device that was full before it, its answer lost': async () => {
    for (const had of [true, false])
      for (const leave of [false, true]) {
        const when = `${had ? 'we have it' : 'it never arrived'}, the page ${leave ? 'closed' : 'stays'}`;
        await stage();
        const a = await Device.open('a');
        await a.ready();
        yes(`${when}: the storage is full`, await fillUp(a));
        await line('block?path=/api/studio/offline&method=POST');
        await line(`hold?path=/studio/orders&forward=${had ? 1 : 0}`);
        await pay(a, BEFORE.table, { Cash: BEFORE.rupees });
        await until(
          () => passed(had ? 'held, and the server had it' : 'held /studio/orders'),
          (count) => count > 0,
          10_000,
        );
        const noted = await notes(a);
        await says(a, PRD.recording, `${when}: it asks to keep the page open`);
        yes(
          `${when}: the browser asks before the page goes`,
          await a.page.evaluate(() => {
            const leaving = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(leaving);
            return leaving.defaultPrevented;
          }),
        );
        // The line goes, so Chrome can't send it again by itself.
        await line('cut');
        if (leave) {
          const front = a.page;
          a.page = await a.tab();
          await front.close({ runBeforeUnload: false });
        }
        await line('unhold');
        await sleep(leave ? 0 : 16_000);
        const said = leave ? '' : (await a.text()).match(/That didn't reach us[^.]*\.[^.]*\.|We got no answer[^.]*\.|not saved[^.]*\./)?.[0];
        await a.shot('said', true);
        await line('up');
        if (!leave) {
          // Staff try again on the same sheet.
          await a.tap(GUESS.savePayment);
          await sleep(3_000);
          same(
            `${when}: trying again gives one bill, paid once`,
            recorded().payments.map(({ method, paise }) => [method, paise]),
            [['cash', 26_000]],
          );
          await a.shot('again', true);
        }
        await line('unblock');
        await a.go('/studio/orders', 25_000);
        console.log(
          `      (${when}: ${noted} notes; ${said ? `the page says “${said}”; ` : ''}${recorded().bills.length} bills; after a reload ${(await offers(a, BEFORE.table)) ? 'offered again' : 'not offered'})`,
        );
        yes(`${when}: at most one bill`, recorded().bills.length <= 1);
        if (had) same(`${when}: one bill, and not offered`, [recorded().bills.length, await offers(a, BEFORE.table)], [1, false]);
        await a.shot('after', true);
        await a.close();
      }
  },
  'latetap: more taps on “Show what changed” never take the money': async () => {
    for (const size of [{}, { width: 375, height: 760 }]) {
      const on = size.width ? 'phone' : 'computer';
      // Two rounds at Table 7. The second is taken off while the payment is open.
      await stage();
      const b = await Device.open('b');
      const second = await takeLive(b, [['Vada pav', 1]], { table: BEFORE.table });
      const a = await Device.open(`a-${on}`, size);
      await a.ready();
      await a.tap(LIVE.takePayment, { near: BEFORE.table });
      same(`${on}: both rounds are to pay`, await asked(a), 305);
      // UPI asks nothing more, so on a phone "Record" moves up to where the button was.
      await a.tap(['UPI'], { exact: true });
      await kitchenTap({ type: 'unavailable', lineId: second.lines[0].id });
      await a.tap(GUESS.savePayment);
      await says(a, 'Show what changed', `${on}: it is refused`);
      const landed = await hammer(a, 330);
      const onRecord = landed.filter(([, name]) => /Record/.test(name));
      console.log(`      (${on}, payment: ${landed.length} taps after the news, ${onRecord.length} of them on “Record”, the last at ${onRecord.at(-1)?.[0]} ms)`);
      // On a phone this size “Record” ends up just below that spot.
      if (!size.width) yes(`${on}: taps did land on Record, so this proves something`, onRecord.length > 0);
      await sleep(1_500);
      same(`${on}: they recorded nothing`, [recorded().bills.length, recorded().payments.length], [0, 0]);
      await says(a, '₹260', `${on}: the new total shows`);
      await a.tap(GUESS.savePayment);
      await recordedBy(0, 1, 8_000);
      same(
        `${on}: a tap a moment later records it, once`,
        [recorded().bills.map((bill) => [bill.orderNumbers, bill.totalPaise]), recorded().payments.map(({ method, paise }) => [method, paise])],
        [[[[11], 26_000]], [['upi', 26_000]]],
      );
      await a.close();
      await b.close();
      // One plain double click, without waiting for anything.
      await stage();
      const c = await Device.open(`c-${on}`, size);
      await c.ready();
      await c.tap(LIVE.takePayment, { near: BEFORE.table });
      await c.tap(['Cash'], { exact: true });
      await kitchenTap({ type: 'unavailable', lineId: 'o11:2' }, 'drinks').catch(() => kitchenTap({ type: 'unavailable', lineId: 'o11:2' }));
      await c.tap(GUESS.savePayment);
      const button = await c.find(['Show what changed']);
      await button.click({ count: 2, delay: 30 });
      await says(c, 'This is the new total, ₹140', `${on}, double click: the new total shows`);
      await sleep(1_500);
      same(`${on}, double click: nothing is recorded`, recorded().bills.length, 0);
      await c.tap(GUESS.savePayment);
      await recordedBy(0, 1, 8_000);
      same(
        `${on}, double click: then one payment`,
        recorded().payments.map(({ paise }) => paise),
        [14_000],
      );
      await c.close();
    }
  },
  'slip: a second tap a few pixels lower than the first doesn’t take the money either': async () => {
    for (const [on, size] of [
      ['phone', { width: 375, height: 760 }],
      ['wide phone', { width: 412, height: 860 }],
      ['computer', {}],
    ]) {
      await stage();
      const b = await Device.open('b');
      const second = await takeLive(b, [['Vada pav', 1]], { table: BEFORE.table });
      const a = await Device.open(`a-${on.replace(' ', '-')}`, size);
      await a.ready();
      await a.tap(LIVE.takePayment, { near: BEFORE.table });
      await a.tap(['UPI'], { exact: true });
      await kitchenTap({ type: 'unavailable', lineId: second.lines[0].id });
      await a.tap(GUESS.savePayment);
      await says(a, 'Show what changed', `${on}: it is refused`);
      const landed = await hammer(a, 330, 8);
      await sleep(1_500);
      console.log(
        `      (${on}: taps ${landed.map(([at, name]) => `${at} ms “${name}”`).join(', ')}; ${recorded().payments.length} payments of ${recorded().payments.map(({ paise }) => paise / 100)})`,
      );
      same(`${on}: nothing is recorded`, recorded().payments.length, 0);
      await a.shot('then');
      await a.close();
      await b.close();
    }
  },
  'broke: with internet, a page that breaks loads itself again once, then stays at its message': async () => {
    await stage();
    const a = await Device.open('a');
    const FAILED = "This page didn't load.";
    for (const path of ['/studio/orders', '/studio/orders/new']) {
      await line('untear');
      await a.go('/studio/orders', 1_000);
      await a.page.evaluate(() => sessionStorage.clear());
      await a.ready(path);
      let loads = 0;
      const count = (request) => {
        if (request.isNavigationRequest() && request.frame() === a.page.mainFrame()) loads += 1;
      };
      a.page.on('request', count);
      /** The next refresh breaks off, and so does every one after it. */
      const breaks = async () => {
        const before = await passed('torn');
        await line(`tear?path=${path}&at=0.6&stays=1`);
        const torn = await until(
          () => passed('torn'),
          (n) => n > before,
          60_000,
        );
        if (torn === before) throw new Stopped(`${path} asked for no refresh in a minute, so none broke off.`);
      };
      await breaks();
      await until(
        async () => loads,
        (n) => n > 0,
        8_000,
      );
      same(`${path}: it loads itself again`, loads, 1);
      await says(a, FAILED, `${path}: the second time it says so`, 30_000);
      await a.shot(`stays${path.replace(/\W+/g, '-')}`);
      await sleep(25_000);
      same(`${path}: and it doesn't go round`, loads, 1);
      yes(`${path}: it still says so, with “Try again”`, (await a.text()).includes(FAILED) && Boolean(await a.find(PRD.tryAgain)));
      await line('untear');
      await a.tap(PRD.tryAgain);
      await sleep(3_000);
      same(`${path}: “Try again” loads it once`, loads, 2);
      yes(`${path}: and then it is there`, !(await a.text()).includes(FAILED) && /Orders/.test(await a.text()));
      // More than five minutes later it helps itself again.
      await later(6 * MINUTE);
      await breaks();
      await line('untear');
      await sleep(8_000);
      same(`${path}: six minutes later it loads itself again`, loads, 3);
      yes(`${path}: and is there`, !(await a.text()).includes(FAILED));
      a.page.off('request', count);
    }
    a.errors = a.errors.filter((error) => !/network error/i.test(error));
  },
  'focus: with the keyboard alone, from a refusal to the new total, and no key in the first half second sends': async () => {
    const at = (d) => d.page.evaluate(() => (document.activeElement === document.body ? 'nowhere' : document.activeElement.innerText.trim().replace(/\s+/g, ' ')));
    const lands = (d, words) =>
      until(
        () => at(d),
        (text) => words.test(text),
        8_000,
      );
    /** Moves on with Tab until this button has the focus. */
    const tabTo = async (d, words) => {
      for (let n = 0; n < 40 && !words.test(await at(d)); n += 1) await d.page.keyboard.press('Tab');
      if (!words.test(await at(d))) throw new Stopped(`Tab never reached ${words}. It is on “${await at(d)}”.`);
    };
    /** From "Show what changed": Enter, then what a hurried hand does once the news is there. */
    const hurry = async (d, words, key) => {
      await d.page.evaluate(() => {
        window.__news = null;
        window.__keys = [];
        new MutationObserver(() => {
          if (window.__news === null && /This is the new total|The total is still/.test(document.body.innerText)) window.__news = performance.now();
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
        window.addEventListener(
          'keydown',
          (event) => window.__news !== null && window.__keys.push([Math.round(performance.now() - window.__news), event.key, event.target.innerText?.trim().slice(0, 24) ?? '']),
          true,
        );
      });
      await d.page.keyboard.press('Enter');
      await d.page.waitForFunction(() => window.__news !== null, { polling: 5, timeout: 15_000 });
      const first = await at(d);
      await d.page.keyboard.press(key);
      for (let n = 0; n < 6 && !words.test(await at(d)); n += 1) await d.page.keyboard.press('Tab');
      // Again and again until just before the half second is over.
      while ((await d.page.evaluate(() => performance.now() - window.__news)) < 430) {
        await d.page.keyboard.press(key);
        await sleep(30);
      }
      const keys = await d.page.evaluate(() => window.__keys);
      const early = keys.filter(([ms, name, target]) => ms < 480 && name !== 'Tab' && words.test(target));
      return { first, early: early.length, last: early.at(-1)?.[0] };
    };
    for (const key of ['Enter', 'Space']) {
      await stage();
      let a = await Device.open('payment');
      await a.ready();
      await a.tap(LIVE.takePayment, { near: BEFORE.table });
      await a.tap(['UPI'], { exact: true });
      await kitchenTap({ type: 'unavailable', lineId: 'o11:2' }, 'drinks').catch(() => kitchenTap({ type: 'unavailable', lineId: 'o11:2' }));
      await tabTo(a, /^Record/);
      await a.page.keyboard.press('Enter');
      yes(`payment, ${key}: after the refusal the focus is on “Show what changed”`, /^Show what changed/.test(await lands(a, /^Show what changed/)));
      let did = await hurry(a, /^Record/, key);
      yes(`payment, ${key}: then it is on the new total, not on “${did.first.slice(0, 60)}”`, /This is the new total, ₹140/.test(did.first));
      yes(`payment, ${key}: a key did reach Record in the first half second, so this proves something`, did.early > 0);
      await sleep(1_500);
      same(`payment, ${key}: nothing is recorded`, recorded().payments.length, 0);
      await a.shot('payment');
      await tabTo(a, /^Record/);
      await a.page.keyboard.press(key);
      await recordedBy(0, 1, 8_000);
      same(
        `payment, ${key}: later the same key records it, once`,
        [recorded().bills.map((bill) => bill.totalPaise), recorded().payments.map(({ method, paise }) => [method, paise])],
        [[14_000], [['upi', 14_000]]],
      );
      console.log(`      (payment, ${key}: ${did.early} on Record in the first half second, the last at ${did.last} ms)`);
      await a.close();

      for (const [label, sends] of [
        ['Send to kitchen', /^Send to kitchen/],
        ['Send and take payment', /^Send and take payment/],
      ]) {
        await stage();
        a = await Device.open('order');
        await a.ready('/studio/orders/new');
        await fillOrder(a, [['Vada pav', 2]]);
        await line('block?path=/api/studio/offline&method=GET');
        await change('menus', (file) => ({
          ...file,
          menus: {
            ...file.menus,
            r1: {
              ...file.menus.r1,
              categories: file.menus.r1.categories.map((group) => ({
                ...group,
                items: group.items.map((item) => (item.name === 'Vada pav' ? { ...item, prices: [{ label: '', paise: 5_500 }] } : item)),
              })),
            },
          },
        }));
        await sleep(7_000);
        await tabTo(a, sends);
        await a.page.keyboard.press('Enter');
        yes(`${label}, ${key}: after the refusal the focus is on “Show what changed”`, /^Show what changed/.test(await lands(a, /^Show what changed/)));
        did = await hurry(a, sends, key);
        yes(`${label}, ${key}: then it is on the new total, not on “${did.first.slice(0, 60)}”`, /This is the new total, ₹110/.test(did.first));
        yes(`${label}, ${key}: a key did reach it in the first half second, so this proves something`, did.early > 0);
        await sleep(1_500);
        same(`${label}, ${key}: nothing is sent`, recorded().orders.length, 0);
        await a.shot('order');
        await tabTo(a, sends);
        await a.page.keyboard.press(key);
        await recordedBy(1, 0, 8_000);
        await sleep(1_000);
        same(
          `${label}, ${key}: later the same key sends it, once`,
          recorded().orders.map((order) => order.totalPaise),
          [11_000],
        );
        console.log(`      (${label}, ${key}: ${did.early} on it in the first half second, the last at ${did.last} ms)`);
        await a.close();
      }

      // The same for a change to an order, with a dish to take off that the kitchen starts meanwhile.
      const saves = /^Save the order/;
      await stage();
      a = await Device.open('change');
      await a.ready('/studio/orders/new?order=o11');
      await a.dish('Vada pav');
      await a.tap(['Take off Cold coffee']);
      await line('block?path=/api/studio/offline&method=GET');
      await kitchenTap({ type: 'start', lineIds: ['o11:2'] }, 'drinks').catch(() => kitchenTap({ type: 'start', lineIds: ['o11:2'] }));
      await tabTo(a, saves);
      await a.page.keyboard.press('Enter');
      yes(`change, ${key}: after the refusal the focus is on “Show what changed”`, /^Show what changed/.test(await lands(a, /^Show what changed/)));
      did = await hurry(a, saves, key);
      yes(`change, ${key}: then it is on the new total, not on “${did.first.slice(0, 60)}”`, /₹305/.test(did.first));
      yes(`change, ${key}: a key did reach it in the first half second, so this proves something`, did.early > 0);
      await sleep(1_500);
      same(`change, ${key}: nothing is saved`, orderNumber(11).totalPaise, 26_000);
      await tabTo(a, saves);
      await a.page.keyboard.press(key);
      await until(
        async () => orderNumber(11).totalPaise,
        (paise) => paise === 30_500,
        8_000,
      );
      await sleep(1_000);
      same(`change, ${key}: later the same key saves it, once`, [orderNumber(11).totalPaise, orderNumber(11).lines.length], [30_500, 3]);
      console.log(`      (Save the order, ${key}: ${did.early} on it in the first half second, the last at ${did.last} ms)`);
      await a.close();
    }
  },
  'early: a page that stops loading halfway opens the page for a cut when it is reloaded': async () => {
    await stage();
    const a = await Device.open('a');
    for (const path of ['/studio/orders', '/studio/orders/new'])
      for (const at of [0.02, 0.1, 0.3, 0.5, 0.7, 0.9]) {
        const when = `${path}, ${Math.round(at * 100)}% of the page came`;
        await line('up');
        await a.ready();
        const before = await passed('torn');
        await line(`tear?path=${path}&at=${at}&load=1`);
        await a.go(path, 14_000);
        yes(`${when}: it did stop there`, (await passed('torn')) > before);
        const text = await a.text();
        await a.shot(`stopped-${path.split('/').at(-1)}-${Math.round(at * 100)}`);
        const alone = a.page.url().includes(GUESS.offlinePage);
        console.log(`      (${when}: ${a.page.url().replace(LINE, '')} says “${text.slice(0, 110)}”)`);
        await a.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
        yes(
          `${when}: ${alone ? 'it went by itself, and a reload' : 'a reload'} shows the page for a cut`,
          (await a.sees(PRD.noInternet, 14_000)) && a.page.url().includes(GUESS.offlinePage),
        );
        yes(`${when}: with what is to pay`, await offers(a, BEFORE.table));
      }
  },
  'changed: a refused order, change or payment shows what changed, with what was typed still there': async () => {
    const repriced = (rupees) => (file) => ({
      ...file,
      menus: {
        ...file.menus,
        r1: {
          ...file.menus.r1,
          categories: file.menus.r1.categories.map((group) => ({
            ...group,
            items: group.items.map((item) => (item.name === 'Vada pav' ? { ...item, prices: [{ label: '', paise: rupees * 100 }] } : item)),
          })),
        },
      },
    });
    for (const size of [{}, { width: 375, height: 760 }]) {
      const on = size.width ? 'phone' : 'computer';
      // A new order.
      await stage();
      let a = await Device.open(`order-${on}`, size);
      await a.ready('/studio/orders/new');
      await fillOrder(
        a,
        [
          ['Vada pav', 2],
          ['Bun maska', 1],
        ],
        { name: 'Asha', note: 'No chutney' },
      );
      await line('block?path=/api/studio/offline&method=GET');
      await change('menus', repriced(55));
      await sleep(7_000);
      const before = await orderText(a);
      yes(`${on}, order: before it goes it has the old total`, before.includes('₹130'));
      await a.tap(LIVE.send);
      await says(a, /Prices changed while you were choosing/, `${on}, order: it is refused and says why`);
      await a.shot('order-refused');
      same(`${on}, order: nothing is recorded`, recorded().orders.length, 0);
      yes(`${on}, order: there is a way to see it`, await a.find(['Show what changed']));
      await a.tap(['Show what changed']);
      await says(a, '₹150', `${on}, order: the new total shows`);
      await a.shot('order-shown');
      const after = await orderText(a);
      for (const words of ['Vada pav', 'Bun maska', 'No chutney']) yes(`${on}, order: “${words}” is still there`, after.includes(words));
      same(`${on}, order: the guest's name is still there`, await valueOf(a, "Guest's name"), 'Asha');
      // For half a second it takes no tap, and nobody reads a new total that fast.
      await sleep(500);
      await a.tap(LIVE.send);
      await recordedBy(1, 0, 8_000);
      same(
        `${on}, order: then it goes, once, at the new total`,
        recorded().orders.map((order) => [order.totalPaise, order.pickupName, order.lines.map((entry) => [entry.name, entry.quantity, entry.note])]),
        [
          [
            15_000,
            'Asha',
            [
              ['Vada pav', 2, 'No chutney'],
              ['Bun maska', 1, ''],
            ],
          ],
        ],
      );
      await a.close();
      // A change to an order, with a dish to take off that the kitchen starts meanwhile.
      await stage();
      a = await Device.open(`change-${on}`, size);
      await a.ready('/studio/orders/new?order=o11');
      await a.dish('Vada pav');
      if (size.width) await a.tap(['Order 11: check and save']);
      await a.tap(['Take off Cold coffee']);
      await line('block?path=/api/studio/offline&method=GET');
      await kitchenTap({ type: 'start', lineIds: ['o11:2'] }, 'drinks').catch(() => kitchenTap({ type: 'start', lineIds: ['o11:2'] }));
      await a.tap(['Save the order']);
      await says(a, /The kitchen has already started Cold coffee/, `${on}, change: it is refused and says why`);
      await a.shot('change-refused');
      same(`${on}, change: nothing changed`, orderNumber(11).totalPaise, 26_000);
      await a.tap(['Show what changed']);
      await says(a, 'Being made', `${on}, change: the dish that was started says so`);
      await says(a, '₹305', `${on}, change: the new total shows`);
      yes(`${on}, change: what was added is still there`, (await orderText(a)).includes('Vada pav'));
      await a.shot('change-shown');
      await sleep(500);
      await a.tap(['Save the order']);
      await until(
        async () => orderNumber(11).totalPaise,
        (paise) => paise === 30_500,
        8_000,
      );
      same(
        `${on}, change: then it is saved, once`,
        [
          orderNumber(11).totalPaise,
          orderNumber(11)
            .lines.map((entry) => entry.name)
            .sort(),
        ],
        [30_500, ['Cold coffee', 'Vada pav', orderNumber(11).lines[0].name].sort()],
      );
      await a.close();
      // A payment, with a discount and a mix typed.
      await stage();
      a = await Device.open(`payment-${on}`, size);
      await a.ready();
      await a.tap(LIVE.takePayment, { near: BEFORE.table });
      await a.tap(LIVE.discount);
      await a.type('Percent off', '10');
      await a.type("What it's for", 'Regular guest');
      await a.tap(LIVE.mix, { exact: true });
      await a.type('Cash', '134');
      await a.type('UPI', '100');
      await kitchenTap({ type: 'unavailable', lineId: 'o11:2' }, 'drinks').catch(() => kitchenTap({ type: 'unavailable', lineId: 'o11:2' }));
      same(`${on}, payment: the order is less now`, orderNumber(11).totalPaise, 14_000);
      await a.tap(GUESS.savePayment);
      await says(a, /now ₹140|just changed|is now/i, `${on}, payment: it is refused and says why`);
      await a.shot('payment-refused');
      same(`${on}, payment: nothing is recorded`, recorded().bills.length, 0);
      await a.tap(['Show what changed']);
      await says(a, 'To pay ₹126', `${on}, payment: the new amount shows, less the discount`);
      same(
        `${on}, payment: what was typed is still there`,
        [await valueOf(a, 'Percent off'), await valueOf(a, "What it's for"), await valueOf(a, 'Cash'), await valueOf(a, 'UPI')],
        ['10', 'Regular guest', '134', '100'],
      );
      await says(a, /₹108 too much/, `${on}, payment: and what doesn't add up is said`);
      await a.shot('payment-shown');
      await a.type('Cash', '26');
      await a.tap(GUESS.savePayment);
      await recordedBy(0, 1, 8_000);
      same(
        `${on}, payment: then one bill at the new amount`,
        [recorded().bills.map((bill) => bill.totalPaise), recorded().payments.map((payment) => [payment.method, payment.paise])],
        [
          [12_600],
          [
            ['cash', 2_600],
            ['upi', 10_000],
          ],
        ],
      );
      await a.close();
    }
  },
  'apart: a change to an order shows on that order only, and never to whoever signs in next': async () => {
    await stage();
    const a = await Device.open('a');
    const has = async () => /Bhel puri/.test(await orderText(a));
    const off = async () => /Keep it/.test(await orderText(a));
    await a.ready('/studio/orders/new?order=o11');
    await a.dish('Bhel puri');
    await a.tap(['Take off Cold coffee']);
    await a.go('/studio/orders/new?order=o11', 2_500);
    same('after a reload it is there, with what to take off', [await has(), await off()], [true, true]);
    await a.shot('back');
    await a.go('/studio/orders/new?order=o12', 2_500);
    same('not on another order', [await has(), await off()], [false, false]);
    await a.dish('Filter coffee');
    await a.go('/studio/orders/new', 2_500);
    same('not on a new order', [await has(), await off(), /Filter coffee/.test(await orderText(a))], [false, false, false]);
    // By links, without loading a page.
    await a.go('/studio/orders', 2_000);
    await a.tap(['Take an order', 'New order']);
    await sleep(1_500);
    same('not on a new order opened from Orders', [await has(), /Filter coffee/.test(await orderText(a))], [false, false]);
    await a.dish('Bun maska');
    await a.go('/studio/orders/new?order=o11', 2_500);
    same('a new order stays off it too', [await has(), /Bun maska/.test(await orderText(a))], [true, false]);
    await line('cut');
    await a.go(GUESS.offlinePage, 2_500);
    await a.tap(['Go on with the order, 1 dish']);
    await sleep(1_000);
    same('in a cut only the new order comes along', [await has(), /Bun maska/.test(await orderText(a)), /Filter coffee/.test(await orderText(a))], [false, true, false]);
    await a.shot('in-the-cut');
    await line('up');
    await a.ready();
    // Signed out in another tab, then someone else signs in and opens the same order in the first.
    const mine = a.page;
    await a.go('/studio/orders/new?order=o11', 2_500);
    same('it is still there before signing out', await has(), true);
    a.page = await a.tab();
    await a.go('/studio', 2_000);
    await a.tap(LIVE.signOut);
    await sleep(2_500);
    await a.signIn('s');
    a.page = mine;
    await mine.bringToFront();
    await a.go('/studio/orders/new?order=o11', 2_500);
    yes('staff are signed in', (await a.text()).includes('Order 11'));
    same('whoever signs in next does not get it', [await has(), await off()], [false, false]);
    await a.shot('next-person');
    await a.go('/studio/orders/new?order=o12', 2_500);
    same('nor the other order', /Filter coffee/.test((await orderText(a)).replace(/^.*?Masala chai/, '')), false);
    await a.go('/studio/orders/new', 2_500);
    same('nor the new one', /Bun maska/.test(await orderText(a)), false);
    // It goes after 30 minutes, and once it is saved.
    await a.go('/studio/orders/new?order=o11', 2_500);
    await a.dish('Bhel puri');
    await later(31 * MINUTE);
    await a.go('/studio/orders/new?order=o11', 2_500);
    same('after 31 minutes it is gone', await has(), false);
    await a.dish('Bhel puri');
    await a.tap(['Save the order']);
    await until(
      async () => orderNumber(11).totalPaise,
      (paise) => paise === 32_000,
      8_000,
    );
    await a.go('/studio/orders/new?order=o11', 2_500);
    same('once saved it is on the order once, and not typed any more', [orderNumber(11).totalPaise, ((await orderText(a)).match(/Bhel puri/g) ?? []).length], [32_000, 1]);
  },
  'resaved: a change to an order whose reply was lost, then a reload': async () => {
    for (const had of [true, false]) {
      const when = had ? 'we had it' : 'it never arrived';
      await stage();
      const a = await Device.open('a');
      await a.ready('/studio/orders/new?order=o11');
      await a.dish('Bhel puri');
      if (had) await line('lose?n=9&path=/studio/orders');
      else await line('block?path=/studio/orders&method=POST');
      await a.tap(['Save the order']);
      await says(a, "We didn't get an answer.", `${when}: it says so`, 30_000);
      await line('lose?n=0');
      await line('unblock');
      same(`${when}: what the server has`, orderNumber(11).totalPaise, had ? 32_000 : 26_000);
      await a.go('/studio/orders/new?order=o11', 2_500);
      await says(a, 'This change may already be saved. Save it again first, then change more.', `${when}: after a reload it is still locked`);
      yes(`${when}: with its dish`, (await orderText(a)).includes('Bhel puri'));
      await a.shot(`locked-${had}`);
      await a.go('/studio/orders/new?order=o12', 2_500);
      yes(`${when}: another order isn't locked`, !(await a.text()).includes('This change may already be saved'));
      await a.go('/studio/orders/new?order=o11', 2_500);
      await a.tap(['Save again']);
      await until(
        () => a.page.url(),
        (url) => !url.includes('order='),
        8_000,
      );
      same(`${when}: the dish is on the order once`, [orderNumber(11).totalPaise, orderNumber(11).lines.filter((entry) => entry.name === 'Bhel puri').length], [32_000, 1]);
      await a.go('/studio/orders/new?order=o11', 2_500);
      yes(`${when}: then it is done with`, !(await a.text()).includes('This change may already be saved') && !(await a.find(['Save the order'], { ms: 500 })));
      await a.close();
    }
  },
  'soldout: a dish that sells out while an order is open': async () => {
    for (const what of ['new order', 'change']) {
      await stage();
      const a = await Device.open('a');
      await a.ready(what === 'change' ? '/studio/orders/new?order=o11' : '/studio/orders/new');
      await a.dish('Vada pav');
      await a.dish('Bun maska');
      const owner = await Device.open('owner', { ownLine: true });
      await owner.go('/studio/menu', 2_500);
      const at = Date.now();
      await owner.tap(['Vada pav sold out today']);
      await a.page.bringToFront();
      // Sent before this device has heard of it.
      if (what === 'new order') {
        await a.tap(LIVE.send);
        await sleep(1_500);
        same('new order: sent at once, it is refused', recorded().orders.length, 0);
        await says(a, /sold out/i, 'new order: it says so');
        await a.shot('refused-at-once');
      }
      const heard = await until(
        () => orderText(a),
        (text) => /sold out/i.test(text),
        45_000,
      );
      const seconds = Math.round((Date.now() - at) / 1_000);
      console.log(`      (${what}: sold out shows after ${seconds} s)`);
      yes(`${what}: the open order says it is sold out within 30 seconds`, /sold out/i.test(heard) && seconds <= 30);
      yes(`${what}: the other dish is still there`, heard.includes('Bun maska'));
      await a.shot(`${what.replace(' ', '-')}-heard`);
      yes(`${what}: it can't be sent like this`, !(await a.find(what === 'change' ? ['Save the order'] : LIVE.send, { ms: 500 })));
      if (what === 'new order') {
        // The page behind the button, asked by hand: the server says no too.
        same('new order: still nothing recorded', recorded().orders.length, 0);
      } else {
        await line('block?path=/api/studio/offline&method=GET');
        await owner.tap(['Bun maska sold out today']);
        await sleep(500);
        await a.tap(['Remove', 'Take off Vada pav'], { near: 'Vada pav' }).catch(() => undefined);
        const text = await orderText(a);
        if (!/sold out/i.test(text)) {
          await a.tap(['Save the order']);
          await sleep(1_500);
          same('change: sent before this device heard, it is refused', orderNumber(11).totalPaise, 26_000);
          await says(a, /sold out/i, 'change: it says so');
          await a.shot('change-refused');
        } else yes('change: the sold out dish could be removed', false);
      }
      await owner.close();
      await a.close();
    }
  },
};

/** Opens "Needs a look" when it isn't open already. */
async function openLook(d) {
  if (d.page.url().includes(GUESS.offlinePage)) return;
  await d.tap(GUESS.seeLook);
  await sleep(1_200);
}
/** Where a device that lost its session lands: the page for a cut, or an owner page. */
async function offlineOr(d) {
  await d.go(GUESS.offlinePage, 2_500);
  if (!/Sign in to send/.test(await d.text())) await d.go('/studio/orders', 2_500);
}

const wanted = process.argv.slice(2);
const chosen = Object.entries(CHECKS).filter(([name]) => wanted.length === 0 || wanted.includes(name.split(':')[0]));
const results = [];
process.on('SIGINT', () => void end().finally(() => process.exit(130)));
try {
  if (chosen.length === 0)
    throw new Error(
      `No such check. There are: ${Object.keys(CHECKS)
        .map((name) => name.split(':')[0])
        .join(', ')}`,
    );
  await begin();
  for (const [name, check] of chosen) {
    wrong = [];
    picturesTo(name.split(':')[0]);
    let result = 'PASS';
    try {
      await check();
    } catch (error) {
      result = error instanceof Stopped ? 'STOPPED' : 'BROKE';
      wrong.push(error instanceof Stopped ? error.message : (error.stack ?? String(error)).slice(0, 600));
    }
    if (result === 'PASS' && wrong.length > 0) result = 'FAIL';
    for (const device of openDevices()) await device.shot('at-the-end', true);
    const thrown = openDevices().flatMap((device) => device.errors);
    results.push(result);
    console.log(
      `${result}  ${name}${wrong.map((entry) => `\n      ${entry}`).join('')}${thrown.length > 0 ? `\n      errors on the page: ${[...new Set(thrown)].join(' / ')}` : ''}`,
    );
  }
} catch (error) {
  results.push('BROKE');
  console.log(error.message);
} finally {
  await end();
}
console.log(`${results.filter((result) => result === 'PASS').length} of ${results.length} pass.`);
process.exit(results.every((result) => result === 'PASS') ? 0 : 1);
