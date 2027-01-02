import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as COLLECT } from '@/app/api/pairing/[code]/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { getMenusRepository } from '@/features/menu/repository';
import { sampleMenu } from '@/features/menu/sample';
import { loadCounter } from '@/features/orders/counter';
import type { CounterActions } from '@/features/orders/counter-contract';
import { businessDay } from '@/features/orders/day';
import { findKitchen, loadBoard } from '@/features/orders/kitchen';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { FileOrdersRepository } from '@/features/orders/orders-file';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { Order, PlaceOrderInput } from '@/features/orders/schema';
import type { OrderingActions, OrderingSetup } from '@/features/orders/setup-contract';
import { loadOrderingSetup, loadOrdersToday } from '@/features/orders/studio';
import { line, order } from '@/features/orders/test-fixtures';
import { getScreensRepository } from '@/features/screens/repository';
import { generateToken } from '@/features/screens/tokens';

/** The Orders page's Server Actions and loaders, called as a browser would: as the owner, as staff, signed out, and as another restaurant's owner. */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));

const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.7', host: 'localhost:3000' }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const actions: OrderingActions & CounterActions = await import('./actions');
const OWNERS_ONLY = { status: 'error', message: 'Only an owner can do that. Ask the restaurant’s owner.' };

let directory: string;

async function person(value: string): Promise<{ token: string; userId: string }> {
  const accounts = getAccountsRepository();
  const started = await accounts.startSignIn({ channel: 'phone', value }, new Date());
  if (started.status !== 'sent') throw new Error('expected a code');
  const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
  if (verified.status !== 'signed-in') throw new Error('expected to sign in');
  return verified;
}

const signInAs = (token: string | null) => (token ? jar.set('mt_session', token) : jar.delete('mt_session'));

async function cafe(phone = '+919876500001', staffPhone = '+919876500002') {
  const owner = await person(phone);
  const restaurant = await getAccountsRepository().createRestaurant(owner.userId, { name: 'Chai Point', city: 'Indiranagar', tagline: '' }, new Date());
  await getAccountsRepository().addPerson(restaurant.id, { channel: 'phone', value: staffPhone }, 'staff', new Date());
  const staff = await person(staffPhone);
  await getMenusRepository().update(restaurant.id, () => sampleMenu(new Date(), randomUUID), new Date());
  signInAs(owner.token);
  return { owner, staff, restaurant };
}

const setupOf = (restaurant: Restaurant): Promise<OrderingSetup> => loadOrderingSetup(restaurant, new Date());
const tokenIn = (url = ''): string => url.split('/').pop() ?? '';
const kitchen = { kind: 'kitchen', name: 'Pass', stationIds: null } as const;

/** Marks a display as on and reads its board, as its page does. */
async function openBoard(url: string | undefined) {
  const found = await findKitchen(tokenIn(url));
  if (!found) throw new Error('expected a display');
  await getOrdersRepository().checkIn(found.restaurantId, found.device.id, new Date());
  return loadBoard(found, new Date());
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'menuontv-orders-actions-'));
  for (const name of ['ACCOUNTS', 'MENUS', 'PROMOS', 'SCREENS', 'ORDERING', 'ORDERS']) vi.stubEnv(`${name}_DATA_FILE`, join(directory, `${name.toLowerCase()}.json`));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  jar.clear();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

/** For a test that sends a hundred requests or more, on a busy machine. */
const SLOW_MS = 20_000;

describe('the owner', () => {
  it('goes from ordering off to a finished test order', async () => {
    const { restaurant } = await cafe();
    expect(await setupOf(restaurant)).toMatchObject({ mode: 'off', tables: [], hasMenu: true, kitchenOn: false, testOrderDone: false });
    expect(await actions.turnOnOrderingAction(3)).toMatchObject({ status: 'ok' });
    expect(await actions.turnOnOrderingAction(3)).toMatchObject({ status: 'ok' });
    const setup = await setupOf(restaurant);
    expect(setup.tables.map((table) => table.name)).toEqual(['Table 1', 'Table 2', 'Table 3']);
    expect(setup.tables[0].url).toMatch(/^http:\/\/localhost:3000\/t\/[\w-]{22}$/);
    expect(setup.tables[0].qrSvg).toContain('<svg');

    const { url } = await actions.useThisDeviceAction(kitchen);
    expect(url).toMatch(/^http:\/\/localhost:3000\/k\/[\w-]{43}$/);
    expect(await readFile(join(directory, 'ordering.json'), 'utf8')).not.toContain(tokenIn(url));
    await openBoard(url);
    expect(await setupOf(restaurant)).toMatchObject({ kitchenOn: true, devices: [{ name: 'Pass', online: true, status: 'Online' }], stations: [{ covered: true }] });

    expect(await actions.sendTestOrderAction()).toMatchObject({ status: 'ok' });
    const [ticket] = (await openBoard(url)).tickets;
    expect(ticket.test).toBe(true);
    expect(await actions.moveOrderAction({ type: 'done', lineIds: ticket.lines.map((line) => line.id) })).toEqual({ status: 'ok' });
    expect((await setupOf(restaurant)).testOrderDone).toBe(true);
    await actions.moveOrderAction({ type: 'complete', orderId: ticket.orderId });
    expect(await loadOrdersToday(restaurant, new Date())).toMatchObject({ open: [], done: [{ test: true, state: 'completed' }], completedCount: 0, completedPaise: 0 });
  });

  it('changes tables, links, stations, times and options, and hears what’s wrong', async () => {
    const { restaurant } = await cafe();
    await actions.turnOnOrderingAction(1);
    await actions.addTablesAction('Tables 2 to 3');
    const before = await setupOf(restaurant);
    const [first, second] = before.tables;
    expect(await actions.renameTableAction(first.id, 'Window')).toMatchObject({ status: 'ok' });
    expect(await actions.renameTableAction(first.id, 'Table 2')).toMatchObject({ status: 'error', message: expect.stringContaining('already have') });
    await actions.replaceLinkAction(second.id);
    await actions.pausePlaceAction(before.reception.id, true);
    const category = before.categories[0].id;
    await actions.saveStationAction({ id: null, name: 'Grill', categoryIds: [category] });
    await actions.setPrepMinutesAction(category, 12);
    expect(await actions.setPrepMinutesAction(category, 0)).toEqual({ status: 'error', message: 'Use 1 to 120 minutes.' });
    expect(await actions.setPrepMinutesAction('made-up', 5)).toMatchObject({ status: 'error' });
    await actions.updateOrderingAction({ payFirst: true, startNumber: 501 });
    for (const maxWaiting of [4, 201, 10.5]) expect((await actions.updateOrderingAction({ maxWaiting })).status).toBe('error');
    expect(await actions.updateOrderingAction({ maxWaiting: 10 })).toEqual({ status: 'ok', message: 'Saved.' });
    expect(await actions.updateOrderingAction({ startNumber: 0 })).toEqual({ status: 'error', message: 'Start from 1 or more.' });
    const after = await setupOf(restaurant);
    expect(after.tables.map((table) => table.name)).toEqual(['Window', 'Table 2', 'Table 3']);
    expect(after.tables[1].url).not.toBe(second.url);
    expect(after).toMatchObject({ payFirst: true, startNumber: 501, dineIn: true, reception: { paused: true } });
    expect(after.categories[0]).toMatchObject({ prepMinutes: 12, stationId: after.stations[1].id });
    await actions.removeStationAction(after.stations[1].id);
    expect((await setupOf(restaurant)).categories[0].stationId).toBe(after.stations[0].id);
  });

  it('stays signed in on a kiosk or a kitchen display when the owner chose to', async () => {
    const { owner } = await cafe();
    const signedIn = async () => (await getAccountsRepository().access(owner.token, new Date())) !== null;
    expect((await actions.useThisDeviceAction({ ...kitchen, signOut: false })).url).toContain('/k/');
    expect((await actions.useThisDeviceAction({ kind: 'kiosk', name: 'Counter', stationIds: null, signOut: false })).url).toContain('/kiosk/');
    expect(await signedIn()).toBe(true);
  });

  it('is signed out of a kiosk unless they chose to stay, and still gets its link', async () => {
    const { owner } = await cafe();
    const signedIn = async () => (await getAccountsRepository().access(owner.token, new Date())) !== null;
    expect(await actions.useThisDeviceAction({ kind: 'kiosk', name: '', stationIds: null })).toMatchObject({ status: 'error' });
    expect(await signedIn()).toBe(true);
    expect((await actions.useThisDeviceAction({ kind: 'kiosk', name: 'Counter', stationIds: null })).url).toContain('/kiosk/');
    expect(await signedIn()).toBe(false);
    expect(await actions.useThisDeviceAction(kitchen)).toMatchObject({ status: 'error', message: expect.stringContaining('signed out') });
  });

  it('is signed out of a shared kitchen display', async () => {
    const { owner } = await cafe();
    expect((await actions.useThisDeviceAction({ ...kitchen, signOut: true })).url).toContain('/k/');
    expect(await getAccountsRepository().access(owner.token, new Date())).toBeNull();
  });

  it('gets the display this browser already has, instead of another one, when it shows it holds its key', async () => {
    const { restaurant } = await cafe();
    const first = await actions.useThisDeviceAction(kitchen);
    const held = first.url?.split('/').pop();
    expect(await actions.useThisDeviceAction({ ...kitchen, held })).toEqual(first);
    expect((await setupOf(restaurant)).devices).toHaveLength(1);
    // A key for another kind of device, or for nothing, gets a new one.
    expect((await actions.useThisDeviceAction({ ...kitchen, held: 'x'.repeat(43) })).url).not.toBe(first.url);
    expect((await actions.useThisDeviceAction({ ...kitchen, held, signOut: true })).url).toBe(first.url);
    expect(await actions.useThisDeviceAction(kitchen)).toMatchObject({ status: 'error' });

    // Another restaurant's key opens nothing here.
    const other = await cafe('+919876500005', '+919876500006');
    expect((await actions.useThisDeviceAction({ ...kitchen, held })).url).not.toBe(first.url);
    expect((await setupOf(other.restaurant)).devices).toHaveLength(1);
    expect((await setupOf(restaurant)).devices).toHaveLength(2);
  });

  it('has each QR code drawn once, however often the page refreshes', async () => {
    const { restaurant } = await cafe();
    await actions.turnOnOrderingAction(3);
    const draw = vi.spyOn(QRCode, 'toString');
    const before = await setupOf(restaurant);
    expect(await setupOf(restaurant)).toEqual(before);
    expect(draw).toHaveBeenCalledTimes(4);
    await actions.replaceLinkAction(before.tables[0].id);
    expect((await setupOf(restaurant)).tables[0].qrSvg).not.toBe(before.tables[0].qrSvg);
    expect(draw).toHaveBeenCalledTimes(5);
    draw.mockRestore();
  });

  it('never saves settings that couldn’t be read back', async () => {
    const { restaurant } = await cafe();
    await actions.turnOnOrderingAction(1);
    expect(await actions.updateOrderingAction({ payFirst: undefined })).toMatchObject({ status: 'error' });
    expect(await setupOf(restaurant)).toMatchObject({ payFirst: false, tables: [{ name: 'Table 1' }] });
  });

  it('hears when an earlier try with the same key is what went through, for a new order and a change', async () => {
    const { restaurant } = await cafe();
    await actions.turnOnOrderingAction(1);
    const [dish] = ((await loadCounter(restaurant, new Date()))?.categories ?? []).flatMap((category) => category.dishes).filter((entry) => !entry.soldOut);
    const [price] = dish.prices;
    const some = (quantity: number) => ({ itemId: dish.id, size: price.size, quantity, note: '' });
    const order = { secret: generateToken(), service: 'takeaway' as const, tableId: null, pickupName: '', lines: [some(1)], seenTotalPaise: price.paise } satisfies PlaceOrderInput;
    const first = await actions.placeCounterOrderAction(order);
    expect(first).toMatchObject({ status: 'ok', sent: { totalPaise: price.paise, again: false } });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5_000 });
    try {
      expect(await actions.placeCounterOrderAction(order)).toMatchObject({ status: 'ok', sent: { totalPaise: price.paise, again: true } });
      const other = await actions.placeCounterOrderAction({ ...order, lines: [some(2)], seenTotalPaise: 2 * price.paise });
      expect(other).toEqual({ status: 'error', message: `Order ${first.sent?.number} was already sent with other dishes. Change it in Orders.`, exists: { orderId: first.sent?.orderId, number: first.sent?.number } });
      expect((await actions.placeCounterOrderAction({ ...order, lines: [some(999)] })).notPlaced).toBeUndefined();
      const isNew = { ...order, secret: generateToken() };
      for (const refused of [{ ...isNew, seenTotalPaise: 1 }, { ...isNew, lines: [some(999)] }]) expect(await actions.placeCounterOrderAction(refused)).toMatchObject({ status: 'error', notPlaced: true });
      const change = { orderId: first.sent?.orderId ?? '', key: generateToken(), add: [some(1)], remove: [], seenTotalPaise: 2 * price.paise };
      expect(await actions.changeOrderAction(change)).toMatchObject({ sent: { totalPaise: 2 * price.paise, again: false } });
      vi.setSystemTime(Date.now() + 5_000);
      expect(await actions.changeOrderAction({ ...change, add: [some(3)], seenTotalPaise: 4 * price.paise })).toMatchObject({ sent: { totalPaise: 2 * price.paise, again: true } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sees every completed order and the right takings however many were cancelled', async () => {
    const { restaurant } = await cafe();
    await actions.turnOnOrderingAction(1);
    const { url } = await actions.useThisDeviceAction(kitchen);
    const now = new Date();
    const finished = (index: number, state: 'completed' | 'cancelled') => {
      const at = new Date(now.getTime() - (state === 'completed' ? 60_000 : index)).toISOString();
      const entry = order({ id: `${state}-${index}`, restaurantId: restaurant.id, businessDay: businessDay(now, 'Asia/Kolkata'), number: index + 1, state, placedAt: at, endedAt: at, lines: [line({ id: `${state}-${index}:1` })] });
      return { secretHash: `${state}-${index}`, push: null, order: entry };
    };
    const orders = [finished(5000, 'completed'), ...Array.from({ length: 2100 }, (_, index) => finished(index, 'cancelled'))];
    await writeFile(join(directory, 'orders.json'), JSON.stringify({ version: 1, orders, checkIns: {} }));
    const today = await loadOrdersToday(restaurant, now);
    expect(today).toMatchObject({ completedCount: 1, completedPaise: 12_000 });
    expect(today.done.some((row) => row.orderId === 'completed-5000')).toBe(true);
    expect((await openBoard(url)).recent.map((entry) => entry.number)).toEqual([5001]);
  }, SLOW_MS);

  it('counts an order in the day it ends, not the day it was placed', async () => {
    const { restaurant } = await cafe();
    // 04:10 in India, on orders placed at 03:50.
    const now = new Date('2026-12-29T22:40:00.000Z');
    const ended = (id: string, minutesAgo: number) => {
      const entry = order({ id, restaurantId: restaurant.id, businessDay: '2026-12-29', number: minutesAgo, state: 'completed', placedAt: '2026-12-29T22:20:00.000Z', endedAt: new Date(now.getTime() - minutesAgo * 60_000).toISOString() });
      return { secretHash: id, push: null, order: entry };
    };
    await actions.turnOnOrderingAction(1);
    const { url } = await actions.useThisDeviceAction(kitchen);
    await writeFile(join(directory, 'orders.json'), JSON.stringify({ version: 1, orders: [ended('before', 11), ended('after', 9)], checkIns: {} }));
    expect(await loadOrdersToday(restaurant, now)).toMatchObject({ completedCount: 1, completedPaise: 12_000, done: [{ orderId: 'after', canReopen: true }, { orderId: 'before', paid: false, canReopen: false }] });
    const display = await findKitchen(url?.split('/').pop() ?? '');
    expect(display && (await loadBoard(display, now)).recent.map((entry) => entry.orderId)).toEqual(['after']);
  });

  it('still sees a refund owed from an earlier day, without counting it in today’s takings', async () => {
    const { restaurant } = await cafe();
    const now = new Date();
    const at = new Date(now.getTime() - 26 * 60 * 60_000).toISOString();
    const lines = [line({ id: 'old:1', state: 'done', doneAt: at }), line({ id: 'old:2', state: 'unavailable', doneAt: now.toISOString() })];
    const old = order({ id: 'old', restaurantId: restaurant.id, businessDay: businessDay(new Date(at), 'Asia/Kolkata'), number: 7, state: 'completed', paidAt: at, placedAt: at, endedAt: at, lines });
    await writeFile(join(directory, 'orders.json'), JSON.stringify({ version: 1, orders: [{ secretHash: 'old', push: null, order: old }], checkIns: {} }));
    expect(await loadOrdersToday(restaurant, now)).toMatchObject({ completedCount: 0, completedPaise: 0, done: [{ orderId: 'old', refundDue: true, refundPaise: 12_000, canReopen: false }] });
  });

  it('counts an order once when the sweep saves it between two reads', async () => {
    const { restaurant } = await cafe();
    await actions.turnOnOrderingAction(1);
    const { url } = await actions.useThisDeviceAction(kitchen);
    const now = new Date();
    const ended = order({ id: 'both', restaurantId: restaurant.id, businessDay: businessDay(now, 'Asia/Kolkata'), state: 'completed', endedAt: now.toISOString() });
    vi.spyOn(FileOrdersRepository.prototype, 'open').mockResolvedValue([ended]);
    vi.spyOn(FileOrdersRepository.prototype, 'finished').mockImplementation(async (_id, _since, states) => (states.includes('completed') ? [ended] : []));
    try {
      expect(await loadOrdersToday(restaurant, now)).toMatchObject({ completedCount: 1, completedPaise: 12_000, done: [{ orderId: 'both' }] });
      expect((await loadOrdersToday(restaurant, now)).done).toHaveLength(1);
      const display = await findKitchen(url?.split('/').pop() ?? '');
      expect(display && (await loadBoard(display, now)).recent).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('pairing another device', () => {
  const collect = async (code: string, deviceSecret: string, session = '') => {
    const request = new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie: `mt_session=${session}` }, body: JSON.stringify({ deviceSecret }) });
    return ((await (await COLLECT(request, { params: Promise.resolve({ code }) })).json()) as { data: { status: string; token?: string; path?: string } }).data;
  };

  it('opens a kitchen display or a kiosk on the screen that showed the code, once', async () => {
    const { restaurant } = await cafe();
    for (const [kind, path] of [['kitchen', '/k/'], ['kiosk', '/kiosk/']] as const) {
      const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
      const typed = ` ${code.slice(0, 3)}-${code.slice(3).toLowerCase()}`;
      expect(await actions.pairDeviceAction({ code: typed, kind, name: 'Tablet', stationIds: null })).toMatchObject({ status: 'ok' });
      expect(await actions.pairDeviceAction({ code, kind, name: 'Again', stationIds: null })).toMatchObject({ status: 'error', message: 'That screen is already connected.' });
      expect(await collect(code, 'n'.repeat(43))).toEqual({ status: 'unknown' });
      const paired = await collect(code, deviceSecret);
      expect(paired).toMatchObject({ status: 'paired', path: `${path}${paired.token}` });
      expect(await getOrderingRepository().findDevice(kind, paired.token ?? '')).toMatchObject({ restaurantId: restaurant.id });
      expect(await collect(code, deviceSecret)).toEqual({ status: 'unknown' });
    }
  });

  it('keeps the owner signed in when the browser that typed the code is the one that shows it', async () => {
    for (const [index, kind] of (['kitchen', 'kiosk'] as const).entries()) {
      const { owner } = await cafe(`+91987650001${index}`, `+91987650002${index}`);
      const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
      await actions.pairDeviceAction({ code, kind, name: 'Tablet', stationIds: null });
      expect(await collect(code, deviceSecret, owner.token)).toMatchObject({ status: 'paired' });
      expect(await getAccountsRepository().access(owner.token, new Date())).not.toBeNull();
    }
  });

  it('signs out whoever is signed in on another screen that becomes a kiosk or a kitchen display by code', async () => {
    for (const [index, kind] of (['kitchen', 'kiosk'] as const).entries()) {
      const { owner, staff } = await cafe(`+91987650003${index}`, `+91987650004${index}`);
      const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
      await actions.pairDeviceAction({ code, kind, name: 'Tablet', stationIds: null });
      expect(await collect(code, deviceSecret, staff.token)).toMatchObject({ status: 'paired' });
      expect(await getAccountsRepository().access(staff.token, new Date())).toBeNull();
      expect(await getAccountsRepository().access(owner.token, new Date())).not.toBeNull();
    }
  });

  it('keeps no session token with the code, and nothing of it once the screen has its link', async () => {
    const { owner } = await cafe();
    const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
    await actions.pairDeviceAction({ code, kind: 'kitchen', name: 'Tablet', stationIds: null });
    expect(JSON.stringify(await getScreensRepository().read())).not.toContain(owner.token);
    await collect(code, deviceSecret);
    expect((await getScreensRepository().read()).pairings).toEqual([]);
  });

  it('starts over when the display’s only station is removed before it collects', async () => {
    const { restaurant } = await cafe();
    await actions.saveStationAction({ id: null, name: 'Grill', categoryIds: [] });
    const grill = (await setupOf(restaurant)).stations[1].id;
    const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
    expect(await actions.pairDeviceAction({ code, kind: 'kitchen', name: 'Grill', stationIds: ['made-up'] })).toMatchObject({ status: 'error' });
    await actions.pairDeviceAction({ code, kind: 'kitchen', name: 'Grill', stationIds: [grill] });
    await actions.removeStationAction(grill);
    expect(await collect(code, deviceSecret)).toEqual({ status: 'expired' });
    expect((await setupOf(restaurant)).devices).toEqual([]);
  });
});

describe('cancelling a flood of fake orders', () => {
  it('cancels what nobody has started from that place, for staff too, and leaves the rest', async () => {
    const { staff, restaurant } = await cafe();
    await actions.turnOnOrderingAction(2);
    const [one, two] = (await setupOf(restaurant)).tables;
    const repository = getOrdersRepository();
    const now = new Date();
    const add = (id: string, change: Partial<Order> = {}) =>
      repository.place({ order: order({ id, restaurantId: restaurant.id, sourceId: one.id, businessDay: businessDay(now, 'Asia/Kolkata'), placedAt: now.toISOString(), lines: [line({ id: `${id}:1` })], ...change }), secretHash: id, startNumber: 1, maxWaiting: 60 }, now);
    await add('fake-1');
    await add('fake-2', { payFirst: true, queuedAt: null });
    await add('started');
    await add('paid', { payFirst: true, queuedAt: null });
    await add('elsewhere', { sourceId: two.id });
    await actions.moveOrderAction({ type: 'start', lineIds: ['started:1'] });
    await actions.moveOrderAction({ type: 'paid', orderId: 'paid', amountPaise: 12_000, method: 'cash', key: 'k' });
    expect((await setupOf(restaurant)).tables.map((table) => table.waiting)).toEqual([2, 1]);

    signInAs(staff.token);
    expect(await actions.cancelWaitingAction(one.id)).toEqual({ status: 'ok', message: 'Cancelled 2 orders.' });
    const today = await loadOrdersToday(restaurant, new Date());
    expect(today.open.map((row) => row.orderId).sort()).toEqual(['elsewhere', 'paid', 'started']);
    expect(today.done.map((row) => row.reason)).toEqual(['The restaurant couldn’t take this order.', 'The restaurant couldn’t take this order.']);
    expect(await actions.cancelWaitingAction(one.id)).toEqual({ status: 'ok', message: 'No orders were waiting.' });

    await cafe('+919876500005', '+919876500006');
    await actions.cancelWaitingAction(two.id);
    signInAs(null);
    expect(await actions.cancelWaitingAction(two.id)).toMatchObject({ status: 'error' });
    expect((await setupOf(restaurant)).tables[1].waiting).toBe(1);
  });
});

describe('who else', () => {
  const ownerOnly = (id: string): readonly (() => Promise<unknown>)[] => [
    () => actions.turnOnOrderingAction(5),
    () => actions.setOrderingModeAction('off'),
    () => actions.updateOrderingAction({ payFirst: true }),
    () => actions.addTablesAction('Roof'),
    () => actions.renameTableAction(id, 'Mine'),
    () => actions.removeTableAction(id),
    () => actions.replaceLinkAction(id),
    () => actions.saveStationAction({ id: null, name: 'Mine', categoryIds: [] }),
    () => actions.removeStationAction(id),
    () => actions.setPrepMinutesAction(id, 5),
    () => actions.useThisDeviceAction(kitchen),
    () => actions.pairDeviceAction({ ...kitchen, code: 'ABCD23' }),
    () => actions.updateDeviceAction(id, { name: 'Mine', stationIds: null }),
    () => actions.removeDeviceAction(id),
    () => actions.sendTestOrderAction(),
  ];

  it('staff pause, resume and move orders, and can’t change the setup', async () => {
    const { staff, restaurant } = await cafe();
    signInAs(staff.token);
    expect(await actions.setOrderingModeAction('on')).toEqual(OWNERS_ONLY);
    await getOrderingRepository().update(restaurant.id, (ordering) => ({ ...ordering, mode: 'on' }));
    const { reception } = await getOrderingRepository().get(restaurant.id);
    for (const run of ownerOnly(reception.id)) expect(await run()).toEqual(OWNERS_ONLY);
    expect(await actions.setOrderingModeAction('paused')).toMatchObject({ status: 'ok' });
    expect(await actions.setOrderingModeAction('on')).toMatchObject({ status: 'ok' });
    expect(await actions.pausePlaceAction(reception.id, true)).toMatchObject({ status: 'ok' });
    expect(await actions.moveOrderAction({ type: 'paid', orderId: 'nothing', amountPaise: 12_000, method: 'cash', key: 'k' })).toMatchObject({ status: 'error' });
    expect(await getOrderingRepository().get(restaurant.id)).toMatchObject({ mode: 'on', tables: [], devices: [], payFirst: false, reception: { paused: true } });
  });

  it('someone signed out does nothing', async () => {
    const { restaurant } = await cafe();
    const before = await getOrderingRepository().get(restaurant.id);
    signInAs(null);
    const everyone = [() => actions.setOrderingModeAction('on'), () => actions.pausePlaceAction(before.reception.id, true), () => actions.moveOrderAction({ type: 'paid', orderId: 'x', amountPaise: 12_000, method: 'cash', key: 'k' })];
    for (const run of [...ownerOnly(before.reception.id), ...everyone]) expect(await run()).toMatchObject({ status: 'error', message: expect.stringContaining('signed out') });
    expect(await getOrderingRepository().get(restaurant.id)).toEqual(before);
  });

  it('another restaurant’s owner can’t touch these tables, devices or orders', async () => {
    const mine = await cafe();
    await actions.turnOnOrderingAction(1);
    const { url } = await actions.useThisDeviceAction(kitchen);
    await actions.sendTestOrderAction();
    const { orderId } = (await openBoard(url)).tickets[0];
    const setup = await setupOf(mine.restaurant);

    const other = await cafe('+919876500003', '+919876500004');
    const answers = [
      await actions.removeTableAction(setup.tables[0].id),
      await actions.replaceLinkAction(setup.reception.id),
      await actions.pausePlaceAction(setup.reception.id, true),
      await actions.removeDeviceAction(setup.devices[0].id),
      await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'x' }),
    ];
    for (const answer of answers) expect(answer).toMatchObject({ status: 'error' });
    // D3: nothing they can call or load carries this restaurant's links.
    const seen = JSON.stringify([answers, await setupOf(other.restaurant), await loadOrdersToday(other.restaurant, new Date())]);
    for (const place of [setup.reception, ...setup.tables]) expect(seen).not.toContain(tokenIn(place.url));
    expect((await setupOf(mine.restaurant)).tables).toEqual(setup.tables);
    expect((await openBoard(url)).tickets).toHaveLength(1);
  });
});
