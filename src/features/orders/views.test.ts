import { describe, expect, it } from 'vitest';
import { localClock } from '@/lib/local-date';
import { kitchenBoard } from './board';
import { closedMessage, guestMenu, guestOrder, readService, type GuestSource } from './guest-view';
import { applyMove } from './lifecycle';
import type { Order } from './schema';
import { removeStation } from './settings';
import { dish, display, kitchenOf, later, line, menuOf, NOW, order } from './test-fixtures';

const table = { id: 't1', name: 'Table 1', link: 'secret-link-of-table-one', paused: false };
const settings = kitchenOf({ tables: [table, { id: 't2', name: 'Table 2', link: 'secret-link-of-table-two', paused: true }] });
const atTable: GuestSource = { kind: 'table', place: table };
const atReception: GuestSource = { kind: 'reception', place: settings.reception };
const atKiosk: GuestSource = { kind: 'kiosk', device: { ...display('kiosk'), kind: 'kiosk' } };
const menu = menuOf(
  { id: 'mains', name: 'Mains', nameHi: '', items: [dish('dosa', { kcal: 320 }), dish('hidden', { hidden: true })] },
  { id: 'night', name: 'Late', nameHi: '', daypart: { from: 22 * 60, to: 60, days: [0, 1, 2, 3, 4, 5, 6] }, items: [dish('maggi')] },
);
const seen = (source: GuestSource, ordering = settings, fssai = false) =>
  guestMenu({ restaurant: { name: 'Chai Point', fssai }, menu, ordering, source, kitchenOn: true, open: [], deals: [], clock: localClock(NOW, 'Asia/Kolkata'), businessDay: '2026-12-29' });

describe('guestMenu', () => {
  it('opens a table’s own QR with its table, and shows only what is served now', () => {
    const result = seen(atTable);
    expect(result).toMatchObject({ table: { id: 't1', name: 'Table 1' }, tables: [], services: ['dine-in'], ordering: { open: true } });
    expect(result.categories.map((category) => category.dishes.map(({ id }) => id))).toEqual([['dosa']]);
    expect(result.categories[0].dishes[0]).toMatchObject({ prices: [{ size: '', paise: 10_000 }], kcal: null });
    expect(seen(atTable, settings, true).categories[0].dishes[0].kcal).toBe(320);
  });

  it('gives reception both services and the tables, never a link', () => {
    const result = seen(atReception);
    expect(result).toMatchObject({ table: null, tables: [{ id: 't1', name: 'Table 1' }], services: ['takeaway', 'dine-in'] });
    expect(JSON.stringify(result)).not.toMatch(/link/);
    expect(seen(atReception, { ...settings, dineIn: false }).services).toEqual(['takeaway']);
    expect(seen(atKiosk).services).toEqual(['takeaway']);
  });

  it('closes when ordering is off or paused, no kitchen display is on, or the place is paused', () => {
    expect(closedMessage(settings, atTable, true)).toBeNull();
    expect(closedMessage(settings, atTable, false)).toMatch(/paused/);
    expect(closedMessage({ ...settings, mode: 'paused' }, atKiosk, true)).toMatch(/paused/);
    expect(closedMessage({ ...settings, mode: 'off' }, atTable, true)).toMatch(/counter/);
    expect(closedMessage(settings, { kind: 'table', place: { ...table, paused: true } }, true)).toMatch(/paused/);
    expect(closedMessage({ ...settings, takeaway: false }, atKiosk, true)).toMatch(/counter/);
  });

  it('settles the service and the table on the server', () => {
    expect(readService(settings, atTable, { service: 'takeaway', tableId: 't2' })).toMatchObject({ service: 'dine-in', table: { id: 't1' } });
    expect(readService(settings, atReception, { service: 'dine-in', tableId: 't1' })).toMatchObject({ table: { name: 'Table 1' } });
    expect(readService(settings, atReception, { service: 'dine-in', tableId: 't2' })).toMatchObject({ refusal: { kind: 'table' } });
    expect(readService(settings, atReception, { service: 'dine-in', tableId: null })).toMatchObject({ refusal: { kind: 'table' } });
    expect(readService(settings, atKiosk, { service: 'dine-in', tableId: 't1' })).toMatchObject({ service: 'takeaway', table: null });
  });
});

describe('guestOrder', () => {
  it('counts the orders ahead until it is started, and changes version only with its content', () => {
    const first = order({ id: 'a', number: 1, state: 'preparing' });
    const mine = order({ id: 'b', number: 2, placedAt: later(1).toISOString(), lines: [line({ id: 'b:1' })] });
    const view = guestOrder('Chai Point', mine, [first, mine], null);
    expect(view).toMatchObject({ ahead: 1, canCancel: true, awaitingPayment: false, table: 'Table 1' });
    expect(guestOrder('Chai Point', mine, [first, mine], null).version).toBe(view.version);
    const started = guestOrder('Chai Point', applyMove(mine, { type: 'start', lineIds: ['b:1'] }, later(2)), [first, mine], null);
    expect(started).toMatchObject({ ahead: null, canCancel: false });
    expect(started.version).not.toBe(view.version);
  });

  it('says nothing about ids, the restaurant’s other orders or where the order came from', () => {
    expect(Object.keys(guestOrder('Chai Point', order(), [], null))).not.toEqual(expect.arrayContaining(['id', 'sourceId', 'restaurantId']));
  });
});

describe('kitchenBoard', () => {
  const mixed = order({ lines: [line({ id: 'o1:1', categoryId: 'tandoor', name: 'Tikka' }), line({ id: 'o1:2', itemId: 'chai', categoryId: 'drinks', name: 'Chai', quantity: 2, note: 'no sugar' })] });
  const grill = display('grill-display', ['grill']);
  const drinks = display('drinks-display', ['drinks']);
  const kitchen = kitchenOf({ devices: [grill, drinks, display('main', ['kitchen'])] });
  const on = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, NOW.toISOString()]));
  const board = (device = grill, orders: readonly Order[] = [mixed], checkIns = on('grill-display', 'drinks-display', 'main'), now = NOW.getTime(), ordering = kitchen) =>
    kitchenBoard({ restaurant: 'Chai Point', ordering, device, checkIns, orders, now });

  it('shows a station only its own dishes, and what the others still have to do', () => {
    const result = board();
    expect(result.tickets).toHaveLength(1);
    expect(result.tickets[0]).toMatchObject({ id: 'o1:grill', station: 'Grill', covering: false, waitingOn: ['Drinks'], cooking: false, table: 'Table 1' });
    expect(result.tickets[0].lines.map((entry) => entry.name)).toEqual(['Tikka']);
    expect(board(drinks).tickets[0].lines[0]).toMatchObject({ name: 'Chai', note: 'no sugar', quantity: 2 });
  });

  it('covers a station whose display has been off for over two minutes', () => {
    const at = NOW.getTime() + 120_000;
    const seenThen = { ...on('drinks-display'), 'grill-display': new Date(at).toISOString(), main: new Date(at).toISOString() };
    expect(board(grill, [mixed], seenThen, at).tickets).toHaveLength(1);
    const covering = board(grill, [mixed], seenThen, at + 1_000).tickets;
    expect(covering.map((ticket) => [ticket.station, ticket.covering])).toEqual(expect.arrayContaining([['Grill', false], ['Drinks', true]]));
    expect(covering).toHaveLength(2);
  });

  it('keeps every dish on a board when its station is removed', () => {
    const without = removeStation(kitchen, 'grill');
    expect(board(display('main', ['kitchen']), [mixed], on('main', 'drinks-display'), NOW.getTime(), without).tickets[0]).toMatchObject({ station: 'Kitchen', lines: [{ name: 'Tikka' }] });
  });

  it('totals each dish still to make, with the waiting lines to start together', () => {
    const again = order({ id: 'o2', number: 2, lines: [line({ id: 'o2:1', itemId: 'chai', categoryId: 'drinks', name: 'Chai', quantity: 3, state: 'cooking', startedAt: NOW.toISOString() })] });
    expect(board(drinks, [mixed, again]).totals).toEqual([{ key: 'chai:', name: 'Chai', size: '', quantity: 5, waitingLineIds: ['o1:2'] }]);
  });

  it('moves orders from waiting for payment, to tickets, to ready, to recent', () => {
    const unpaid = order({ id: 'o3', number: 3, payFirst: true, queuedAt: null });
    expect(board(display('all'), [unpaid])).toMatchObject({ tickets: [], awaitingPayment: [{ orderId: 'o3', paid: false }] });
    const ready = applyMove(mixed, { type: 'done', lineIds: ['o1:1', 'o1:2'] }, later(1));
    expect(board(grill, [ready], undefined, later(1).getTime())).toMatchObject({ tickets: [], ready: [{ orderId: 'o1', lineIds: ['o1:1'], since: later(1).toISOString() }] });
    const finished = applyMove(ready, { type: 'complete', orderId: 'o1' }, later(2));
    expect(board(grill, [finished])).toMatchObject({ ready: [], recent: [{ orderId: 'o1' }] });
  });

  it('keeps its version while only time passes', () => {
    expect(board(grill, [mixed], undefined, NOW.getTime() + 5_000).version).toBe(board().version);
  });
});
