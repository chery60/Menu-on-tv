import { describe, expect, it } from 'vitest';
import { ALREADY_MOVED, cancelByGuest, nextTickAt, refundPaise, tick } from './lifecycle';
import type { Order } from './schema';
import { later, line, NOW, order, play, type AnyMove } from './test-fixtures';

const two = (change: Partial<Order> = {}): Order => order({ lines: [line({ id: 'o1:1' }), line({ id: 'o1:2', itemId: 'chai', paise: 3_000, quantity: 2 })], ...change });
const run = (start: Order, ...moves: readonly AnyMove[]): Order => moves.reduce((current, move, index) => play(current, move, later(index + 1)), start);
const start = (...lineIds: string[]): AnyMove => ({ type: 'start', lineIds });
const done = (...lineIds: string[]): AnyMove => ({ type: 'done', lineIds });
const undo = (...lineIds: string[]): AnyMove => ({ type: 'undo', lineIds });
const orderId = 'o1';

describe('an order follows its dishes', () => {
  it('is placed until the first start, being made until the last done, then ready', () => {
    const placed = two();
    const making = run(placed, start('o1:1'));
    expect(making).toMatchObject({ state: 'preparing', readyAt: null });
    const half = run(making, done('o1:1'));
    expect(half.state).toBe('preparing');
    expect(play(half, done('o1:2'), later(9))).toMatchObject({ state: 'ready', readyAt: later(9).toISOString() });
    expect(placed.state).toBe('placed');
  });

  it('takes Done without Start, whichever station finishes last', () => {
    expect(run(two(), done('o1:2'), done('o1:1')).state).toBe('ready');
    expect(run(two(), done('o1:2')).lines[1].startedAt).toBe(later(1).toISOString());
  });

  it('undoes one step at a time, back to waiting but never to placed, so the guest can no longer cancel', () => {
    const back = run(two(), done('o1:1', 'o1:2'), undo('o1:2'));
    expect(back).toMatchObject({ state: 'preparing', readyAt: null });
    expect(back.lines[1]).toMatchObject({ state: 'cooking', doneAt: null });
    const untouched = run(back, undo('o1:1'), undo('o1:1', 'o1:2'));
    expect(untouched).toMatchObject({ state: 'preparing', lines: [{ state: 'waiting', startedAt: null }, { state: 'waiting', startedAt: null }] });
    expect(() => cancelByGuest(untouched, later(9))).toThrow(/already started/);
  });

  it('leaves lines it doesn’t know, and orders that are over, exactly as they were', () => {
    const placed = two();
    expect(play(placed, start('other:1'), later(1))).toBe(placed);
    const over = run(placed, { type: 'cancel', orderId, reason: 'Guest left' });
    expect(play(over, start('o1:1'), later(2))).toBe(over);
  });
});

describe('a dish that ran out', () => {
  it('takes a dish that ran out off every line it is on, but not one already made', () => {
    const dosas = order({ lines: [line({ id: 'o1:1', note: 'less spicy' }), line({ id: 'o1:2', note: 'extra crisp' }), line({ id: 'o1:3', size: 'Large' }), line({ id: 'o1:4', itemId: 'chai' })] });
    const left = run(dosas, done('o1:3'), { type: 'unavailable', lineId: 'o1:1' });
    expect(left.lines.map((entry) => entry.state)).toEqual(['unavailable', 'unavailable', 'done', 'waiting']);
  });

  it('leaves the order and its total', () => {
    const left = run(two(), { type: 'unavailable', lineId: 'o1:1' });
    expect(left).toMatchObject({ state: 'placed', totalPaise: 6_000 });
    expect(play(left, { type: 'unavailable', lineId: 'o1:1' }, later(5))).toBe(left);
  });

  it('makes the order ready when everything else is done, and cancels it when nothing is left', () => {
    expect(run(two(), done('o1:1'), { type: 'unavailable', lineId: 'o1:2' }).state).toBe('ready');
    expect(run(two(), { type: 'unavailable', lineId: 'o1:1' }, { type: 'unavailable', lineId: 'o1:2' })).toMatchObject({ state: 'cancelled', totalPaise: 0, reason: expect.stringMatching(/run out/) });
  });

  it('can’t be a dish that is already done', () => {
    expect(() => run(two(), done('o1:1'), { type: 'unavailable', lineId: 'o1:1' })).toThrow(ALREADY_MOVED);
  });
});

describe('finishing, payment and refunds', () => {
  it('completes only from ready, and reopens with a fresh 45 minutes', () => {
    expect(() => run(two(), { type: 'complete', orderId })).toThrow(ALREADY_MOVED);
    const finished = run(two(), done('o1:1', 'o1:2'), { type: 'complete', orderId });
    expect(finished).toMatchObject({ state: 'completed', endedAt: later(2).toISOString() });
    const reopened = play(finished, { type: 'reopen', orderId }, later(120));
    expect(reopened).toMatchObject({ state: 'ready', endedAt: null, readyAt: later(120).toISOString() });
    expect(tick(reopened, later(121)).state).toBe('ready');
  });

  it('keeps an unpaid pay-first order out of the kitchen until it is paid', () => {
    const unpaid = two({ payFirst: true, queuedAt: null });
    expect(play(unpaid, start('o1:1'), later(1))).toBe(unpaid);
    const paid = play(unpaid, { type: 'paid', orderId, amountPaise: 18_000 }, later(3));
    expect(paid).toMatchObject({ paidAt: later(3).toISOString(), queuedAt: later(3).toISOString() });
    expect(play(paid, start('o1:1'), later(4)).state).toBe('preparing');
    expect(() => play(paid, { type: 'paid', orderId, amountPaise: 18_000 }, later(5))).toThrow('already paid');
  });

  it('owes nothing for a paid order the clock ended, and all of it once staff bring that back and cancel it', () => {
    const paid = run(two(), { type: 'paid', orderId, amountPaise: 18_000 });
    const ended = tick(paid, later(361));
    expect([ended.state, refundPaise(ended)]).toEqual(['completed', 0]);
    const cancelled = play(play(ended, { type: 'reopen', orderId }, later(362)), { type: 'cancel', orderId, reason: 'Never made' }, later(363));
    expect(refundPaise(cancelled)).toBe(18_000);
    const ranOut = tick(play(paid, { type: 'unavailable', lineId: 'o1:1' }, later(5)), later(361));
    expect([ranOut.state, refundPaise(ranOut)]).toEqual(['completed', 12_000]);
    // Stored by the old rule, which closed it.
    const closed: Order = { ...paid, state: 'closed', endedAt: later(360).toISOString() };
    expect([refundPaise(closed), refundPaise({ ...closed, payment: undefined })]).toEqual([0, 0]);
  });

  it('takes or gives back only the amount staff saw, so a dish that ran out meanwhile can’t hide money', () => {
    const cheaper = run(two(), { type: 'unavailable', lineId: 'o1:1' });
    expect(() => play(cheaper, { type: 'paid', orderId, amountPaise: 18_000 }, later(2))).toThrow('This order is now ₹60. Check it, then tap again.');
    const owing = run(two(), { type: 'paid', orderId, amountPaise: 18_000 }, { type: 'unavailable', lineId: 'o1:1' }, { type: 'cancel', orderId, reason: 'Guest left' });
    expect(() => play(owing, { type: 'refunded', orderId, amountPaise: 12_000 }, later(5))).toThrow('The refund is now ₹180. Check it, then tap again.');
    expect(refundPaise(owing)).toBe(18_000);
  });

  it('still works out the refund of an order marked paid before there were bills', () => {
    const dropped = play(two({ paidAt: later(1).toISOString() }), { type: 'unavailable', lineId: 'o1:1' }, later(2));
    expect(refundPaise(dropped)).toBe(12_000);
    expect(play(dropped, { type: 'refunded', orderId, amountPaise: 12_000 }, later(3))).toMatchObject({ refundedAt: later(3).toISOString() });
  });

  it('owes only what was dropped or cancelled after the guest paid, until refunded', () => {
    const beforePaying = run(two(), { type: 'unavailable', lineId: 'o1:1' }, { type: 'paid', orderId, amountPaise: 6_000 });
    expect(refundPaise(beforePaying)).toBe(0);
    const afterPaying = run(two(), { type: 'paid', orderId, amountPaise: 18_000 }, { type: 'unavailable', lineId: 'o1:1' });
    expect(refundPaise(afterPaying)).toBe(12_000);
    const refunded = play(afterPaying, { type: 'refunded', orderId, amountPaise: 12_000 }, later(5));
    expect(refundPaise(refunded)).toBe(0);
    expect(() => play(refunded, { type: 'refunded', orderId, amountPaise: 12_000 }, later(6))).toThrow(ALREADY_MOVED);
    const cancelled = play(refunded, { type: 'cancel', orderId, reason: 'Guest left' }, later(7));
    expect(refundPaise(cancelled)).toBe(6_000);
    expect(refundPaise(play(afterPaying, { type: 'cancel', orderId, reason: 'Guest left' }, later(7)))).toBe(18_000);
  });

  it('lets the guest cancel until the kitchen starts', () => {
    expect(cancelByGuest(two(), later(1))).toMatchObject({ state: 'cancelled', endedAt: later(1).toISOString() });
    expect(() => cancelByGuest(run(two(), start('o1:1')), later(2))).toThrow(/already started/);
  });
});

describe('the clock', () => {
  it('closes an unpaid pay-first order after 15 minutes, and no other waiting order', () => {
    expect(tick(two({ payFirst: true, queuedAt: null }), later(15))).toMatchObject({ state: 'closed', endedAt: later(15).toISOString() });
    expect(tick(two({ payFirst: true, queuedAt: null }), later(14)).state).toBe('placed');
    expect(tick(two(), later(60)).state).toBe('placed');
  });

  it('completes a ready order after 45 minutes, and after 6 hours ends an unfinished one: completed if paid, else closed', () => {
    const ready = run(two(), done('o1:1', 'o1:2'));
    expect(tick(ready, later(45)).state).toBe('ready');
    expect(tick(ready, later(46))).toMatchObject({ state: 'completed', endedAt: later(46).toISOString() });
    expect(tick(two(), later(6 * 60))).toMatchObject({ state: 'closed' });
    expect(tick(run(two(), start('o1:1')), later(6 * 60))).toMatchObject({ state: 'closed' });
    const paid = run(two(), { type: 'paid', orderId, amountPaise: 18_000 });
    for (const order of [paid, run(paid, start('o1:1'))]) expect(tick(order, later(6 * 60))).toMatchObject({ state: 'completed', reason: null, endedAt: later(6 * 60).toISOString() });
  });

  it('forgets names and notes within a day, even for an order nobody touched again', () => {
    const named = order({ pickupName: 'Asha', lines: [line({ note: 'less spicy' })] });
    expect(tick(named, later(22 * 60)).pickupName).toBe('Asha');
    const forgotten = tick(named, later(23 * 60));
    expect(forgotten).toMatchObject({ state: 'closed', pickupName: '' });
    expect(forgotten.lines[0].note).toBe('');
    expect(nextTickAt(forgotten)).toBeNull();
  });

  it('says when it next has something to do', () => {
    expect(nextTickAt(two())).toBe(later(6 * 60).toISOString());
    expect(nextTickAt(two({ payFirst: true, queuedAt: null }))).toBe(later(15).toISOString());
    expect(nextTickAt(two({ state: 'completed', endedAt: NOW.toISOString() }))).toBeNull();
  });
});
