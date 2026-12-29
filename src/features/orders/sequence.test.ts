import { describe, expect, it } from 'vitest';
import { cookingOrder, MAX_CREDIT_MS, type SequenceLine, type SequenceTicket } from './sequence';

const T0 = Date.parse('2026-12-29T07:30:00Z');
const at = (minutes: number): number => T0 + minutes * 60_000;
const dish = (dishKey: string, prepMinutes: number, state: SequenceLine['state'] = 'waiting'): SequenceLine => ({ dishKey, prepMinutes, state });
const ticket = (number: number, queued: number, lines: readonly SequenceLine[], extra: Partial<SequenceTicket> = {}): SequenceTicket => {
  const stationId = extra.stationId ?? 'kitchen';
  return { id: `${number}:${stationId}`, orderId: `o${number}`, number, stationId, queuedAt: at(queued), startedAt: null, lines, ...extra };
};
const order = (tickets: readonly SequenceTicket[], now = at(10), stations = ['kitchen']) => cookingOrder(tickets, new Set(stations), now);
const numbers = (tickets: readonly SequenceTicket[], now?: number, stations?: string[]) => order(tickets, now, stations).map(({ id }) => Number(id.split(':')[0]));

describe('cookingOrder', () => {
  it('is first come, first served when everything takes as long', () => {
    expect(numbers([ticket(3, 2, [dish('dosa', 8)]), ticket(1, 0, [dish('idli', 8)]), ticket(2, 1, [dish('vada', 8)])])).toEqual([1, 2, 3]);
  });

  it('keeps started tickets first, in the order they were started', () => {
    const started = [ticket(5, 4, [dish('dosa', 8, 'cooking')], { startedAt: at(6) }), ticket(4, 3, [dish('vada', 8, 'cooking')], { startedAt: at(7) })];
    expect(numbers([ticket(1, 0, [dish('tea', 2)]), ...started])).toEqual([5, 4, 1]);
  });

  it('holds a quick dish so it finishes with the slow one from the same order', () => {
    const biryani = ticket(1, 0, [dish('biryani', 20)], { stationId: 'grill' });
    const chai = ticket(1, 0, [dish('chai', 3)], { stationId: 'drinks' });
    const juice = ticket(2, 5, [dish('juice', 3)], { stationId: 'drinks' });
    const result = order([biryani, chai, juice], at(6), ['drinks']);
    expect(result.map(({ id }) => id)).toEqual(['2:drinks', '1:drinks']);
    expect(result[1]).toMatchObject({ dueAt: at(20), reason: { kind: 'finish-together', startAt: at(17) } });
  });

  it('counts from when the slow dish was really started', () => {
    const biryani = ticket(1, 0, [dish('biryani', 20, 'cooking')], { stationId: 'grill', startedAt: at(8) });
    const chai = ticket(1, 0, [dish('chai', 3)], { stationId: 'drinks' });
    expect(order([biryani, chai], at(9), ['drinks'])[0].reason).toEqual({ kind: 'finish-together', startAt: at(25) });
  });

  it('does not push a slow dish back because a quick one from its order was started late', () => {
    const chai = ticket(1, 0, [dish('chai', 3, 'cooking')], { stationId: 'drinks', startedAt: at(30) });
    const result = order([chai, ticket(1, 0, [dish('biryani', 20)], { stationId: 'grill' }), ticket(2, 7, [dish('biryani', 20)], { stationId: 'grill' })], at(31), ['grill']);
    expect(result.map(({ id }) => id)).toEqual(['1:grill', '2:grill']);
  });

  it('never calls a slow dish quick when the one behind it is only being held', () => {
    const biryani = ticket(1, 0, [dish('biryani', 60)], { stationId: 'grill' });
    const result = order([biryani, ticket(1, 0, [dish('naan', 20)]), ticket(2, 5, [dish('naan', 20)])], at(6));
    expect(result[0]).toMatchObject({ id: '2:kitchen', reason: null });
  });

  it('moves up the last ticket of an order whose other dishes are done', () => {
    const done = ticket(3, 6, [dish('biryani', 8, 'done')], { stationId: 'grill', startedAt: at(6) });
    const last = ticket(3, 6, [dish('dosa', 8)]);
    const result = order([ticket(1, 0, [dish('idli', 8)]), ticket(2, 3, [dish('vada', 8)]), done, last]);
    expect(result.map(({ id }) => id)).toEqual(['1:kitchen', '3:kitchen', '2:kitchen']);
    expect(result[1].reason).toEqual({ kind: 'rest-ready' });
  });

  it('lets the dish being made now pull up the same dish, and says why', () => {
    const now = ticket(1, 0, [dish('dosa', 8, 'cooking')], { startedAt: at(1) });
    const result = order([now, ticket(2, 2, [dish('idli', 8)]), ticket(3, 5, [dish('dosa', 8)])]);
    expect(result.map(({ id }) => id)).toEqual(['1:kitchen', '3:kitchen', '2:kitchen']);
    expect(result[1].reason).toEqual({ kind: 'same-dish', dishKey: 'dosa' });
  });

  it('never lets a new ticket pass one placed more than the most credit earlier', () => {
    const old = ticket(1, 0, [dish('thali', 30)]);
    const cooking = ticket(9, 0, [dish('tea', 1, 'cooking')], { startedAt: at(0) });
    const after = MAX_CREDIT_MS / 60_000;
    expect(numbers([old, cooking, ticket(2, after - 1, [dish('tea', 1)])])).toEqual([9, 2, 1]);
    expect(numbers([old, cooking, ticket(3, after + 1, [dish('tea', 1)])])).toEqual([9, 1, 3]);
  });

  it('lets a quick ticket pass a slow one placed just before it, and says why', () => {
    const result = order([ticket(1, 0, [dish('thali', 20)]), ticket(2, 2, [dish('chai', 2)])]);
    expect(result.map(({ id }) => id)).toEqual(['2:kitchen', '1:kitchen']);
    expect(result[0].reason).toEqual({ kind: 'quick', minutes: 2 });
  });

  it('shows only the asked stations, and drops finished tickets', () => {
    const tickets = [ticket(1, 0, [dish('dosa', 8, 'done')], { startedAt: at(0) }), ticket(2, 0, [dish('chai', 3)], { stationId: 'drinks' }), ticket(3, 1, [dish('dosa', 8)])];
    expect(numbers(tickets)).toEqual([3]);
  });

  it('gives the same answer whatever order the tickets arrive in', () => {
    const tickets = [ticket(1, 0, [dish('a', 8)]), ticket(2, 0, [dish('b', 8)]), ticket(3, 1, [dish('c', 2)]), ticket(4, 1, [dish('d', 14)])];
    expect(numbers([...tickets].reverse())).toEqual(numbers(tickets));
  });
});
