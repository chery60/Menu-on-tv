import { describe, expect, it } from 'vitest';
import type { KitchenBoard } from '../../contract';
import type { KitchenMove } from '../../schema';
import { agoText, applyMove, arrivals, lineIdsOn, EMPTY_LAYOUT, heldUntil, minutesLate, reasonText, reverse, settle } from './board-view';
import { boardOrder, makeBoard, NOW } from './fixtures';

const board = makeBoard([
  { number: 1, minutesAgo: 9, startedMinutesAgo: 5, table: 'Table 4', dishes: [{ name: 'Masala dosa', quantity: 2 }] },
  { number: 2, minutesAgo: 6, dishes: [{ name: 'Idli' }, { name: 'Vada', note: 'No chutney' }] },
  { number: 3, minutesAgo: 4, dishes: [{ name: 'Masala dosa' }] },
  { number: 4, minutesAgo: 2, dishes: [{ name: 'Upma' }] },
]);
const lines = (current: KitchenBoard, orderId: string) => current.tickets.find((ticket) => ticket.orderId === orderId)?.lines.map((line) => line.state);
const run = (start: KitchenBoard, moves: readonly KitchenMove[]) => moves.reduce(applyMove, start);

it('says how long ago in the words people use', () => {
  const ago = (minutes: number): string => agoText(new Date(NOW - minutes * 60_000).toISOString(), NOW);
  expect([0, 4, 60, 80, 1439, 1494, 2900].map(ago)).toEqual(['just now', '4 min ago', '1 h ago', '1 h 20 min ago', '23 h 59 min ago', '1 day ago', '2 days ago']);
});

describe('a tap shows at once', () => {
  it('starts a ticket, and takes its dishes out of what can start together', () => {
    const after = applyMove(board, { type: 'start', lineIds: ['o3-Kitchen-0'] });
    expect(after.tickets.find((ticket) => ticket.orderId === 'o3')?.cooking).toBe(true);
    expect(after.totals.find((total) => total.name === 'Masala dosa')).toMatchObject({ quantity: 3, waitingLineIds: [] });
  });

  it('keeps a ticket until its last dish is done, and lowers the totals', () => {
    const one = applyMove(board, { type: 'done', lineIds: ['o2-Kitchen-0'] });
    expect(lines(one, 'o2')).toEqual(['done', 'waiting']);
    expect(one.totals.some((total) => total.name === 'Idli')).toBe(false);
    expect(lines(applyMove(one, { type: 'done', lineIds: ['o2-Kitchen-1'] }), 'o2')).toBeUndefined();
  });

  it('moves an order between ready and finished, and drops a cancelled one everywhere', () => {
    const ready = { ...board, ready: [boardOrder(9)] };
    const closed = applyMove(ready, { type: 'complete', orderId: 'o9' });
    expect([closed.ready.length, closed.recent.length]).toEqual([0, 1]);
    expect(applyMove(closed, { type: 'reopen', orderId: 'o9' }).ready).toHaveLength(1);
    expect(applyMove(board, { type: 'cancel', orderId: 'o2', reason: 'x' }).tickets).toHaveLength(3);
  });
});

describe('undo', () => {
  it('takes back only what the tap changed', () => {
    const partly = applyMove(board, { type: 'done', lineIds: ['o2-Kitchen-0'] });
    const move: KitchenMove = { type: 'start', lineIds: ['o2-Kitchen-0', 'o2-Kitchen-1'] };
    expect(reverse(partly, move)).toEqual([{ type: 'undo', lineIds: ['o2-Kitchen-1'] }]);
  });

  it('puts a dish finished without a Start all the way back to waiting', () => {
    const both = applyMove(board, { type: 'start', lineIds: ['o2-Kitchen-0'] });
    const move: KitchenMove = { type: 'done', lineIds: ['o2-Kitchen-1'] };
    expect(lines(run(applyMove(both, move), reverse(both, move)), 'o2')).toEqual(['cooking', 'waiting']);
  });

  it('has nothing to offer for a payment or a cancelled order', () => {
    expect(reverse(board, { type: 'paid', orderId: 'o1', amountPaise: 12_000, method: 'cash', key: 'k' })).toEqual([]);
    expect(reverse(board, { type: 'cancel', orderId: 'o1', reason: 'x' })).toEqual([]);
  });
});

describe('places', () => {
  const start = settle(EMPTY_LAYOUT, board, 2, []);

  it('never moves a ticket being cooked when another starts or one finishes', () => {
    const second = settle(start, applyMove(board, { type: 'start', lineIds: ['o2-Kitchen-0', 'o2-Kitchen-1'] }), 2, []);
    expect(second.columns).toEqual([['o1:Kitchen'], ['o2:Kitchen']]);
    const third = settle(second, run(board, [{ type: 'start', lineIds: ['o2-Kitchen-0', 'o2-Kitchen-1'] }, { type: 'done', lineIds: ['o1-Kitchen-0'] }]), 2, []);
    expect(third.columns).toEqual([[], ['o2:Kitchen']]);
  });

  it('holds a finished ticket’s slot while it is leaving', () => {
    const finished = applyMove(board, { type: 'done', lineIds: ['o1-Kitchen-0'] });
    const ticket = board.tickets[0];
    expect(settle(start, finished, 2, [ticket]).columns[0]).toEqual(['o1:Kitchen']);
    expect(settle(start, finished, 2, []).columns[0]).toEqual([]);
  });

  it('names the tickets already on screen that moved, and no others', () => {
    const late = makeBoard([{ number: 8, minutesAgo: 1, dishes: [{ name: 'Upma' }] }]);
    const first = settle(EMPTY_LAYOUT, late, 2, []);
    const added = settle(first, { ...late, tickets: [...late.tickets, { ...late.tickets[0], id: 'new' }] }, 2, []);
    expect(added.moved).toEqual([]);
    const jumped = settle(first, { ...late, tickets: [{ ...late.tickets[0], id: 'new' }, ...late.tickets] }, 2, []);
    expect(jumped.moved).toEqual(['o8:Kitchen']);
  });
});

describe('words', () => {
  it('names the dish a ticket shares, and says when to start one that waits', () => {
    const same = board.tickets.find((ticket) => ticket.reason?.kind === 'same-dish');
    expect(same && reasonText(same, board, NOW)).toBe('Same as the Masala dosa on now');
    const pair = makeBoard([{ number: 5, minutesAgo: 0, dishes: [{ name: 'Biryani', prep: 20 }, { name: 'Chai', prep: 4, station: 'Drinks' }] }], { stations: ['Drinks'] });
    expect(reasonText(pair.tickets[0], pair, NOW)).toMatch(/^Start at \d+:\d\d to finish together$/);
    expect(heldUntil(pair.tickets[0], NOW)).toBe(NOW + 16 * 60_000);
    expect(reasonText(pair.tickets[0], pair, NOW + 16 * 60_000)).toBeNull();
  });

  it('knows a late ticket and a new one', () => {
    expect(minutesLate(board.tickets[0], NOW)).toBe(-3);
    expect(minutesLate(board.tickets[0], NOW + 4 * 60_000)).toBe(1);
    const [known, ...fresh] = lineIdsOn(board);
    expect(arrivals(new Set([known]), board)).toEqual(fresh);
  });
});
