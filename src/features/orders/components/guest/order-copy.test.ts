import { describe, expect, test } from 'vitest';
import { order, orderLine } from './fixtures';
import { orderWords, payLine, ranOutLine, shouldRing, waitLine, wasBroughtBack } from './order-copy';

describe('what the status page says', () => {
  test.each([
    ['waiting its turn', order({ ahead: 3 }), 'waiting', 'In the queue.', '3 orders ahead of yours.'],
    ['one ahead', order({ ahead: 1 }), 'waiting', 'In the queue.', '1 order ahead of yours.'],
    ['next', order({ ahead: 0 }), 'waiting', 'In the queue.', 'You’re next.'],
    ['waiting for payment', order({ awaitingPayment: true, ahead: null }), 'pay', 'Pay ₹80 at the counter.', 'Show this number. The kitchen starts once it’s paid.'],
    ['started', order({ state: 'preparing', lines: [orderLine({ state: 'cooking' })] }), 'cooking', 'Being made.', 'The kitchen has started.'],
    ['partly done', order({ state: 'preparing', lines: [orderLine({ state: 'done' }), orderLine(), orderLine({ state: 'unavailable' })] }), 'cooking', 'Being made.', '1 of 2 done.'],
    ['ready to collect', order({ state: 'ready' }), 'ready', 'Ready.', 'Collect it at the counter.'],
    ['ready for a table', order({ state: 'ready', service: 'dine-in', table: 'Table 4' }), 'ready', 'Ready.', 'It’s on its way to Table 4.'],
    ['served', order({ state: 'completed', service: 'dine-in', lines: [orderLine({ state: 'done' }), orderLine({ state: 'unavailable' })] }), 'over', 'Enjoy your meal.', 'This order has been served.'],
    ['finished by the clock, with a dish nobody marked made', order({ state: 'completed', service: 'dine-in', lines: [orderLine({ state: 'done' }), orderLine()] }), 'over', 'This order is finished.', 'Ask the staff if something is missing.'],
    ['cancelled with a reason', order({ state: 'cancelled', reason: 'We’re closing early.' }), 'over', 'Order cancelled.', 'We’re closing early.'],
  ])('%s', (_, given, tone, headline, line) => {
    expect(orderWords(given)).toMatchObject({ tone, headline, line });
  });

  test('the tab names the state and the number', () => {
    expect(orderWords(order({ state: 'ready' })).title).toBe('Ready: order 42');
  });

  test('an order the kitchen took back reads calmly', () => {
    expect(orderWords(order({ state: 'preparing' }), true).headline).toBe('Nearly there.');
  });

  test('dishes that ran out are named with the new total, unless the whole order is over', () => {
    const lines = [orderLine({ name: 'Idli', state: 'unavailable' }), orderLine({ name: 'Vada', state: 'unavailable' }), orderLine()];
    expect(ranOutLine(order({ lines }))).toBe('The kitchen ran out of Idli and Vada. Your total is now ₹80.');
    expect(ranOutLine(order({ lines, state: 'cancelled' }))).toBeNull();
    expect(ranOutLine(order())).toBeNull();
  });
});

describe('about how long', () => {
  const now = Date.parse('2026-12-29T07:00:00.000Z');
  const around = (readyAround: string | null) => order({ readyAround });
  test.each([
    ['at the start', around('2026-12-29T07:08:00.000Z'), 'About 8 minutes.'],
    ['by a clock a second off', around('2026-12-29T07:08:00.900Z'), 'About 8 minutes.'],
    ['to the nearest minute', around('2026-12-29T07:06:40.000Z'), 'About 7 minutes.'],
    ['at the end', around('2026-12-29T07:00:20.000Z'), 'About 1 minute.'],
    ['when it is past', around('2026-12-29T07:00:00.000Z'), 'Taking a little longer than usual.'],
    ['when we can’t say', around(null), 'We can’t say how long yet.'],
  ])('%s', (_, given, text) => {
    expect(waitLine(given, now)?.text).toBe(text);
  });
  test('says nothing when there is nothing to say, or when "Nearly there." says it', () => {
    expect(waitLine(order(), now)).toBeNull();
    expect(waitLine(around('2026-12-29T07:08:00.000Z'), now, true)).toBeNull();
  });
});

describe('where to pay an order that isn’t paid yet', () => {
  const table = { service: 'dine-in', table: 'Table 4' } as const;

  test('is the counter for takeaway, and the staff at a table, also once it is served', () => {
    expect(payLine(order())).toBe('Pay at the counter.');
    expect(payLine(order({ state: 'ready' }))).toBe('Pay at the counter.');
    expect(payLine(order(table))).toBe('Pay the staff when you’re ready.');
    expect(payLine(order({ ...table, state: 'completed' }))).toBe('Pay the staff when you’re ready.');
  });

  test.each([
    ['paid', order({ paid: true })],
    ['Pay first, which says it at the top', order({ awaitingPayment: true })],
    ['cancelled', order({ state: 'cancelled' })],
    ['closed', order({ state: 'closed' })],
    ['free', order({ totalPaise: 0 })],
  ])('is not said when it is %s', (_, given) => {
    expect(payLine(given)).toBeNull();
  });
});

describe('the ready alert', () => {
  const cooking = order({ state: 'preparing' });
  const ready = order({ state: 'ready' });

  test('rings on the change to Ready, and again after an undo, but not on opening a ready order', () => {
    expect(shouldRing(cooking, ready)).toBe(true);
    expect(shouldRing(ready, ready)).toBe(false);
    expect(shouldRing(null, ready)).toBe(false);
    expect(shouldRing(order({ state: 'completed' }), ready)).toBe(false);
  });

  test('knows when the kitchen took a ready order back', () => {
    expect(wasBroughtBack(ready, cooking)).toBe(true);
    expect(wasBroughtBack(ready, order({ state: 'completed' }))).toBe(false);
    expect(wasBroughtBack(null, cooking)).toBe(false);
  });
});
