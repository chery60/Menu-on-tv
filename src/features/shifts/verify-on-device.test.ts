import { describe, expect, it } from 'vitest';
import type { KeptSale, Sales } from '@/features/orders/offline/sales';
import { onDeviceNow } from './on-device';

/** QA's checks of what a device says it holds when a shift is counted (MT-118, check 17): what waits stops the count, what needs a look is told beside it, once for each sale. */

const START = '2026-12-29T07:30:00.000Z';
const at = (minutes: number): string => new Date(Date.parse(START) + minutes * 60_000).toISOString();
const kept = (id: string, sale: object, state: object): KeptSale => ({ id, sale: { at: at(5), told: true, ...sale }, state }) as never;
const LOOK = { kind: 'look', refusal: { kind: 'menu' } };
const WAITING = { kind: 'waiting' };
const order = (id: string, state: object, minutes = 5) => kept(id, { kind: 'order', secret: id, at: at(minutes), totalPaise: 28_000 }, state);
const payment = (id: string, orders: readonly string[], cash: number, state: object, minutes = 6) =>
  kept(id, { kind: 'payment', key: id, at: at(minutes), orders: orders.map((secret) => ({ secret })), payments: [...(cash ? [{ method: 'cash', paise: cash }] : []), { method: 'upi', paise: 1_100 }] }, state);
const holds = (waiting: readonly KeptSale[], needsLook: readonly KeptSale[] = [], more: Partial<Sales> = {}): Sales => ({ all: [...waiting, ...needsLook], waiting, needsLook, paying: [], recorded: [], elsewhere: 0, unreadable: [], ...more });
const now = (sales: Sales) => onDeviceNow(sales, START);

describe('what this device holds when a shift is counted (17)', () => {
  it('nothing, when all of it was sent', () => {
    expect(now(holds([]))).toEqual({ waiting: 0, needsLook: { sales: 0, cashPaise: 0 } });
  });

  it('an order, its payment, and a payment on its way each stop the count', () => {
    expect(now(holds([order('o', WAITING), payment('p', ['o'], 28_000, WAITING)], [], { paying: [{}] as never }))).toEqual({ waiting: 3, needsLook: { sales: 0, cashPaise: 0 } });
  });

  it('one that waits from before the shift still stops it', () => {
    expect(now(holds([order('o', WAITING, -60)])).waiting).toBe(1);
  });

  it('a payment that needs a look is one sale, with only its cash', () => {
    expect(now(holds([], [payment('p', ['sent'], 28_000, LOOK)]))).toEqual({ waiting: 0, needsLook: { sales: 1, cashPaise: 28_000 } });
  });

  it('a payment held up behind an order that needs a look counts with it, as one sale, and doesn’t stop the count', () => {
    expect(now(holds([payment('p', ['o'], 28_000, WAITING)], [order('o', LOOK)]))).toEqual({ waiting: 0, needsLook: { sales: 1, cashPaise: 28_000 } });
  });

  it('beside one that is only waiting, that one still stops it', () => {
    expect(now(holds([payment('p', ['o'], 28_000, WAITING), order('fine', WAITING)], [order('o', LOOK)]))).toEqual({ waiting: 1, needsLook: { sales: 1, cashPaise: 28_000 } });
  });

  it('two orders in one payment, and one with nothing paid, count each order', () => {
    expect(now(holds([payment('p', ['a', 'b'], 56_000, WAITING)], [order('a', LOOK), order('b', LOOK), order('c', LOOK)]))).toEqual({ waiting: 0, needsLook: { sales: 3, cashPaise: 56_000 } });
  });

  it('one made before this shift isn’t mentioned', () => {
    expect(now(holds([payment('p', ['o'], 28_000, WAITING, -30)], [order('o', LOOK, -31), payment('q', ['sent'], 5_000, LOOK, -1)]))).toEqual({ waiting: 0, needsLook: { sales: 0, cashPaise: 0 } });
  });

  it('one this version can’t read is told, and doesn’t stop it', () => {
    expect(now(holds([], [], { unreadable: [{ id: 'x' }] as never }))).toEqual({ waiting: 0, needsLook: { sales: 1, cashPaise: 0 } });
  });
});
