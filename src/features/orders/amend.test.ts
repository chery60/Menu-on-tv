import { describe, expect, it } from 'vitest';
import { amendOrder, withoutLines, type Amendment } from './amend';
import { applyMove } from './lifecycle';
import { orderSchema, type OrderLine } from './schema';
import { later, line, NOW, order } from './test-fixtures';

const chai = (change: Partial<OrderLine> = {}): OrderLine => line({ id: 'o1:x-1', itemId: 'chai', name: 'Chai', paise: 3_000, ...change });
const change = (parts: Partial<Amendment>): Amendment => ({ key: 'k1', add: [], remove: [], seenTotalPaise: 15_000, ...parts });
const combo = { id: 'combo', name: 'Morning combo' };

describe('changing an order that is already placed', () => {
  it('brings a Ready order back to the kitchen, and it is Ready again when the new dish is done', () => {
    const ready = applyMove(order(), { type: 'done', lineIds: ['o1:1'] }, later(5));
    const more = amendOrder(ready, change({ add: [chai()] }), later(20));
    expect(more).toMatchObject({ state: 'preparing', readyAt: null, totalPaise: 15_000 });
    expect(more.lines[1].addedAt).toBe(later(20).toISOString());
    expect(applyMove(more, { type: 'done', lineIds: ['o1:x-1'] }, later(23))).toMatchObject({ state: 'ready', readyAt: later(23).toISOString() });
  });

  it('makes a change once, however often it is sent', () => {
    const once = amendOrder(order(), change({ add: [chai()] }), later(1));
    expect(amendOrder(once, change({ add: [chai({ id: 'o1:y-1' })] }), later(2))).toBe(once);
  });

  it('takes off only what nobody has started', () => {
    const both = order({ lines: [line(), chai()] });
    expect(amendOrder(both, change({ remove: ['o1:x-1'], seenTotalPaise: 12_000 }), later(1))).toMatchObject({ totalPaise: 12_000, lines: [{ id: 'o1:1' }] });
    const cooking = applyMove(both, { type: 'start', lineIds: ['o1:x-1'] }, later(1));
    expect(() => amendOrder(cooking, change({ remove: ['o1:x-1'], seenTotalPaise: 12_000 }), later(2))).toThrow('already started Chai');
  });

  it('is Ready at once when what is left is done', () => {
    const cooked = applyMove(order({ lines: [line(), chai()] }), { type: 'done', lineIds: ['o1:1'] }, later(1));
    expect(amendOrder(cooked, change({ remove: ['o1:x-1'], seenTotalPaise: 12_000 }), later(2)).state).toBe('ready');
  });

  it('refuses a finished or paid order, an empty one, and a total staff didn’t see', () => {
    const add = change({ add: [chai()] });
    expect(() => amendOrder(order({ state: 'completed' }), add, later(1))).toThrow('finished');
    expect(() => amendOrder(order({ paidAt: NOW.toISOString() }), add, later(1))).toThrow('already paid');
    expect(() => amendOrder(order(), change({ remove: ['o1:1'], seenTotalPaise: 0 }), later(1))).toThrow('Cancel the order');
    expect(() => amendOrder(order(), change({ add: [chai()], seenTotalPaise: 14_000 }), later(1))).toThrow('Check the new total');
  });

  it('refuses to grow past what one payment can be', () => {
    const add = Array.from({ length: 11 }, (_, index) => chai({ id: `o1:x-${index}`, paise: 10_000_000, quantity: 20 }));
    expect(() => amendOrder(order(), change({ add, seenTotalPaise: 2_200_012_000 }), later(1))).toThrow('can’t come to more than');
  });

  it('puts the rest of a combo back to the menu price when staff take one dish off', () => {
    const lines = [line({ paise: 9_800, deal: { ...combo, menuPaise: 12_000 } }), chai({ paise: 3_200, deal: { ...combo, menuPaise: 4_000 } })];
    expect(withoutLines(lines, ['o1:x-1'])).toMatchObject([{ paise: 12_000, deal: undefined }]);
    expect(withoutLines(lines, [])).toEqual(lines);
  });

  it('puts a dish that was in a happy hour back to that price, as if it had been ordered alone', () => {
    const alone = { id: 'dosas', name: 'Dosa hour', paise: 10_500 };
    const lines = [line({ paise: 9_600, quantity: 2, deal: { ...combo, menuPaise: 12_000, alone } }), chai({ paise: 2_400, deal: { ...combo, menuPaise: 3_000 } }), chai({ id: 'o1:y-1', paise: 2_400, deal: { ...combo, menuPaise: 3_000 } })];
    const once = withoutLines(lines, ['o1:y-1']);
    expect(once).toMatchObject([{ quantity: 1, paise: 9_600, deal: { id: 'combo', alone } }, { quantity: 1, paise: 10_500 }, { paise: 2_400 }]);
    expect(once[1].deal).toEqual({ id: 'dosas', name: 'Dosa hour', menuPaise: 12_000 });
    expect(withoutLines(once, ['o1:x-1']).map(({ paise }) => paise)).toEqual([10_500, 10_500]);
  });

  it('keeps the price of the combos that are still whole', () => {
    const dosa = line({ paise: 7_500, quantity: 3, deal: { ...combo, menuPaise: 10_000 } });
    const first = chai({ paise: 7_500, quantity: 2, deal: { ...combo, menuPaise: 10_000 } });
    const second = chai({ id: 'o1:y-1', paise: 7_500, note: 'No sugar', deal: { ...combo, menuPaise: 10_000 } });
    const once = withoutLines([dosa, first, second], ['o1:y-1']);
    expect(once.map(({ id, quantity, paise }) => [id, quantity, paise])).toEqual([['o1:1', 2, 7_500], ['o1:1+2', 1, 10_000], ['o1:x-1', 2, 7_500]]);
    expect(withoutLines(once, ['o1:x-1']).map(({ id, paise }) => [id, paise])).toEqual([['o1:1', 10_000], ['o1:1+2', 10_000]]);
  });

  it('takes the dish the kitchen ran out of as the one without its match', () => {
    const lines = [line({ state: 'unavailable', paise: 7_500, deal: { ...combo, menuPaise: 10_000 } }), line({ id: 'o1:2', paise: 7_500, deal: { ...combo, menuPaise: 10_000 } }), chai({ paise: 7_500, quantity: 1, deal: { ...combo, menuPaise: 10_000 } }), chai({ id: 'o1:x-2', paise: 7_500, deal: { ...combo, menuPaise: 10_000 } })];
    expect(withoutLines(lines, ['o1:x-2'])).toMatchObject([{ id: 'o1:1', paise: 10_000 }, { id: 'o1:2', paise: 7_500 }, { id: 'o1:x-1', paise: 7_500 }]);
  });

  it('reads orders saved before any of this', () => {
    const { ...old } = order();
    expect(orderSchema.parse(JSON.parse(JSON.stringify(old)))).toEqual(old);
  });
});
