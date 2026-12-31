import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as COLLECT } from '@/app/api/pairing/[code]/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getScreensRepository } from '@/features/screens/repository';
import { getOrderingRepository } from './ordering-repository';
import type { KitchenMove } from './schema';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import type { OrderingActions, OrderingSetup } from './setup-contract';
import { newOrdering } from './settings';
import { loadOrderingSetup, loadOrdersToday } from './studio';
import { mintIds } from './test-fixtures';
import { boardOf, cart, dishes, kioskMenu, linesOf, menuAt, openCafe, orderAt, placed, post, START, statusOf, tap, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/** QA's checks of the owner's setup and who may touch it (MT-107 "Setting it up", 1 and 11, with MT-89's rules for tables), through the real Server Actions, on both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));

const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const keyIn = (url = ''): string => url.split('/').pop() ?? '';

describe.each(STORES)('the setup, on %s', (store) => {
  let cafe: Cafe;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    await signIn(cafe.phone);
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function signIn(phone: string): Promise<void> {
    // A code can be asked for again after a minute.
    vi.setSystemTime(Date.now() + 61_000);
    const accounts = getAccountsRepository();
    const started = await accounts.startSignIn({ channel: 'phone', value: phone }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    await boardOf(cafe.kitchen);
  }
  const asStaff = async (): Promise<void> => {
    await getAccountsRepository().addPerson(cafe.id, { channel: 'phone', value: '+919811111111' }, 'staff', new Date());
    await signIn('+919811111111');
  };
  const setup = (of: Cafe = cafe): Promise<OrderingSetup> => loadOrderingSetup(of.restaurant, new Date());
  const saved = (of: Cafe = cafe) => getOrderingRepository().get(of.id);
  /** As a restaurant is before its owner ever opens the Orders page. */
  const startOver = () => getOrderingRepository().update(cafe.id, () => newOrdering(mintIds()));

  it('goes from off to a first test order on a kitchen display in three calls (1)', async () => {
    await startOver();
    expect(await setup()).toMatchObject({ mode: 'off', tables: [], hasMenu: true, kitchenOn: false, payFirst: false, testOrderDone: false, stations: [{ name: 'Kitchen' }] });
    expect(await actions.turnOnOrderingAction(8)).toMatchObject({ status: 'ok' });
    const { url } = await actions.useThisDeviceAction({ kind: 'kitchen', name: 'Kitchen tablet', stationIds: null });
    await boardOf(keyIn(url));
    expect(await actions.sendTestOrderAction()).toMatchObject({ status: 'ok' });
    const { tickets } = (await boardOf(keyIn(url))).data;
    expect(tickets).toMatchObject([{ test: true, number: 1 }]);

    const ready = await setup();
    expect(ready).toMatchObject({ mode: 'on', kitchenOn: true, testOrderDone: false });
    expect(ready.tables.map((table) => table.name)).toEqual(Array.from({ length: 8 }, (_, index) => `Table ${index + 1}`));
    for (const place of [ready.reception, ...ready.tables]) {
      expect(place.qrSvg).toContain('<svg');
      expect((await menuAt(keyIn(place.url))).data.ordering).toEqual({ open: true });
    }
    await tap(keyIn(url), { type: 'done', lineIds: linesOf(tickets[0]) });
    await tap(keyIn(url), { type: 'complete', orderId: tickets[0].orderId });
    expect((await setup()).testOrderDone).toBe(true);
    expect(await loadOrdersToday(cafe.restaurant, new Date())).toMatchObject({ completedCount: 0, completedPaise: 0 });
  });

  it('a test order reaches the kitchen with Pay first on', async () => {
    await actions.updateOrderingAction({ payFirst: true });
    await actions.sendTestOrderAction();
    expect((await boardOf(cafe.kitchen)).data).toMatchObject({ tickets: [{ test: true }], awaitingPayment: [] });
  });

  describe('tables and their cards (MT-89)', () => {
    it('a duplicate name and a 101st table each get their own message, and change nothing', async () => {
      const before = await saved();
      const duplicate = await actions.addTablesAction('table 4');
      const tooMany = await actions.addTablesAction('Tables 20 to 119');
      const long = await actions.addTablesAction('x'.repeat(41));
      expect([duplicate, tooMany, long].map((answer) => answer.status)).toEqual(['error', 'error', 'error']);
      expect(duplicate).toMatchObject({ message: expect.stringMatching(/already have/i) });
      expect(tooMany).toMatchObject({ message: expect.stringContaining('100') });
      expect(long).toMatchObject({ message: expect.stringContaining('40') });
      expect(await saved()).toEqual(before);
      expect(await actions.addTablesAction('Tables 13 to 100')).toMatchObject({ status: 'ok' });
      expect((await saved()).tables).toHaveLength(100);
      expect((await actions.addTablesAction('Roof')).status).toBe('error');
    });

    it('a new QR code stops the old card at once and opens the same table; a removed table’s card is dead', async () => {
      const [first, second] = cafe.tables;
      await actions.replaceLinkAction(first.id);
      await actions.removeTableAction(second.id);
      for (const link of [first.link, second.link]) {
        expect((await menuAt(link)).status).toBe(404);
        expect((await orderAt(link, cart(dishes('dosa')))).status).toBe(404);
      }
      const fresh = keyIn((await setup()).tables[0].url);
      expect((await menuAt(fresh)).data.table).toEqual({ id: first.id, name: 'Table 1' });
      await actions.replaceLinkAction((await setup()).reception.id);
      expect((await menuAt(cafe.reception)).status).toBe(404);
    });

    it('removing a table keeps the name on an order already placed there', async () => {
      const { secret } = await placed(cafe.tables[2].link, cart(dishes('dosa')));
      await actions.removeTableAction(cafe.tables[2].id);
      expect((await statusOf(secret)).data.table).toBe('Table 3');
      expect((await boardOf(cafe.kitchen)).data.tickets[0].table).toBe('Table 3');
    });
  });

  describe('stations and devices', () => {
    it('a category belongs to one station, unclaimed ones to the first, and go back when a station is removed, even mid-order', async () => {
      await actions.saveStationAction({ id: null, name: 'Grill', categoryIds: ['tandoor', 'drinks'] });
      await actions.saveStationAction({ id: null, name: 'Drinks', categoryIds: ['drinks'] });
      const { stations, categories } = await setup();
      const at = (id: string) => stations.find((station) => station.id === categories.find((category) => category.id === id)?.stationId)?.name;
      expect(['mains', 'rice', 'tandoor', 'drinks'].map(at)).toEqual(['Kitchen', 'Kitchen', 'Grill', 'Drinks']);
      await placed(cafe.tables[0].link, cart(dishes('naan', 'chai')));
      expect((await actions.removeStationAction(stations[0].id)).status).toBe('error');
      await actions.removeStationAction(stations[1].id);
      expect((await boardOf(cafe.kitchen)).data.tickets.map((ticket) => ticket.station).sort()).toEqual(['Drinks', 'Kitchen']);
    });

    it('a cooking time is 8 minutes until the owner sets one', async () => {
      expect(await setup()).toMatchObject({ defaultPrepMinutes: 8 });
      await actions.setPrepMinutesAction('rice', 25);
      await placed(cafe.tables[0].link, cart(dishes('biryani')));
      await placed(cafe.tables[0].link, cart(dishes('dosa')));
      const { tickets } = (await boardOf(cafe.kitchen)).data;
      expect(tickets.map((ticket) => (Date.parse(ticket.dueAt) - Date.parse(ticket.queuedAt)) / 60_000)).toEqual([25, 8]);
    });

    it('pairs a kitchen display and a kiosk by the code a TV shows at /pair, and a removed one stops at once', async () => {
      const opened: string[] = [];
      for (const kind of ['kitchen', 'kiosk'] as const) {
        const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
        expect(await actions.pairDeviceAction({ code, kind, name: `New ${kind}`, stationIds: null })).toMatchObject({ status: 'ok' });
        const { data } = (await (await COLLECT(post({ deviceSecret }), { params: Promise.resolve({ code }) })).json()) as { data: { token: string } };
        opened.push(data.token);
      }
      expect((await boardOf(opened[0])).status).toBe(200);
      expect((await kioskMenu(opened[1])).status).toBe(200);
      for (const device of (await setup()).devices) await actions.removeDeviceAction(device.id);
      expect((await boardOf(opened[0])).status).toBe(404);
      expect((await kioskMenu(opened[1])).status).toBe(404);
    });
  });

  it.each(['kitchen', 'kiosk'] as const)('a %s paired by code signs the owner out of that browser once it is paired, and nobody else', async (kind) => {
    const signedIn = async (): Promise<boolean> => (await actions.setOrderingModeAction('on')).status === 'ok';
    const phone = session.token;
    await signIn(cafe.phone);
    const shared = session.token;
    const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
    const collect = (secret: string) => COLLECT(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie: `mt_session=${shared}` }, body: JSON.stringify({ deviceSecret: secret }) }), { params: Promise.resolve({ code }) });
    await collect(deviceSecret);
    expect(await signedIn()).toBe(true);
    session.token = phone;
    expect(await actions.pairDeviceAction({ code, kind, name: 'Counter', stationIds: null })).toMatchObject({ status: 'ok' });
    const { data } = (await (await collect(deviceSecret)).json()) as { data: { token: string } };
    expect((await (kind === 'kiosk' ? kioskMenu : boardOf)(data.token)).status).toBe(200);
    expect(await signedIn()).toBe(true);
    session.token = shared;
    expect(await signedIn()).toBe(false);
  });

  describe('a flood of fake orders', () => {
    it('staff clear everything from one table that nobody has started or paid for, and nothing else', async () => {
      const [flooded, next] = cafe.tables;
      const from = async (link: string) => (await placed(link, cart(dishes('dosa')))).secret;
      const [started, fake] = [await from(flooded.link), await from(flooded.link)];
      await actions.updateOrderingAction({ payFirst: true });
      const [paid, unpaid, elsewhere] = [await from(flooded.link), await from(flooded.link), await from(next.link)];
      const { tickets, awaitingPayment } = (await boardOf(cafe.kitchen)).data;
      await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(tickets[0]) });
      await tap(cafe.kitchen, { type: 'paid', orderId: awaitingPayment[0].orderId, amountPaise: 12_000 });
      await asStaff();
      await actions.pausePlaceAction(flooded.id, true);
      expect((await setup()).tables.slice(0, 2).map((table) => table.waiting)).toEqual([2, 1]);
      expect(await actions.cancelWaitingAction(flooded.id)).toMatchObject({ status: 'ok' });
      const states = await Promise.all([started, fake, paid, unpaid, elsewhere].map(async (secret) => (await statusOf(secret)).data.state));
      expect(states).toEqual(['preparing', 'cancelled', 'placed', 'cancelled', 'placed']);
      expect((await statusOf(fake)).data.reason).toBeTruthy();
      expect((await setup()).tables[0].waiting).toBe(0);
    });

    it('clears the reception’s orders, eat in and takeaway, and leaves a table’s own', async () => {
      const own = await placed(cafe.tables[0].link, cart(dishes('dosa')));
      const eatIn = await placed(cafe.reception, cart(dishes('dosa'), { tableId: cafe.tables[0].id }));
      const takeaway = await placed(cafe.reception, cart(dishes('dosa'), { service: 'takeaway' }));
      await actions.cancelWaitingAction((await setup()).reception.id);
      const states = await Promise.all([own, eatIn, takeaway].map(async ({ secret }) => (await statusOf(secret)).data.state));
      expect(states).toEqual(['placed', 'cancelled', 'cancelled']);
    });
  });

  it('making this device a kiosk signs the owner out there unless they chose to stay; a kitchen display does when asked', async () => {
    const signedIn = async (): Promise<boolean> => (await actions.setOrderingModeAction('on')).status === 'ok';
    const kitchen = { kind: 'kitchen', name: 'Mine', stationIds: null } as const;
    expect((await actions.useThisDeviceAction(kitchen)).url).toContain('/k/');
    expect(await signedIn()).toBe(true);
    const shared = await actions.useThisDeviceAction({ ...kitchen, signOut: true });
    expect((await boardOf(keyIn(shared.url))).status).toBe(200);
    expect(await signedIn()).toBe(false);
    await signIn(cafe.phone);
    const kiosk = { kind: 'kiosk', name: 'Counter', stationIds: null } as const;
    expect((await kioskMenu(keyIn((await actions.useThisDeviceAction({ ...kiosk, signOut: false })).url))).status).toBe(200);
    expect(await signedIn()).toBe(true);
    const { url } = await actions.useThisDeviceAction(kiosk);
    expect((await kioskMenu(keyIn(url))).status).toBe(200);
    expect(await signedIn()).toBe(false);
  });

  describe('who may do what (11)', () => {
    /** Every action the page has, aimed at a restaurant's real ids. A new action fails the check until it is listed. */
    const calls = (of: Cafe, deviceId: string, stationId: string, orderId: string): Record<keyof OrderingActions | keyof CounterActions | keyof BillingActions, () => Promise<{ status: string }>> => ({
      turnOnOrderingAction: () => actions.turnOnOrderingAction(20),
      setOrderingModeAction: () => actions.setOrderingModeAction('off'),
      updateOrderingAction: () => actions.updateOrderingAction({ payFirst: true, dineIn: false, startNumber: 700 }),
      addTablesAction: () => actions.addTablesAction('Roof'),
      renameTableAction: () => actions.renameTableAction(of.tables[0].id, 'Mine'),
      removeTableAction: () => actions.removeTableAction(of.tables[0].id),
      replaceLinkAction: () => actions.replaceLinkAction(of.tables[0].id),
      pausePlaceAction: () => actions.pausePlaceAction(of.tables[0].id, true),
      cancelWaitingAction: () => actions.cancelWaitingAction(of.tables[1].id),
      saveStationAction: () => actions.saveStationAction({ id: stationId, name: 'Mine', categoryIds: [] }),
      removeStationAction: () => actions.removeStationAction(stationId),
      setPrepMinutesAction: () => actions.setPrepMinutesAction('mains', 60),
      useThisDeviceAction: () => actions.useThisDeviceAction({ kind: 'kitchen', name: 'Mine', stationIds: null }),
      pairDeviceAction: () => actions.pairDeviceAction({ code: 'ABC234', kind: 'kitchen', name: 'Mine', stationIds: null }),
      updateDeviceAction: () => actions.updateDeviceAction(deviceId, { name: 'Mine', stationIds: null }),
      removeDeviceAction: () => actions.removeDeviceAction(deviceId),
      sendTestOrderAction: () => actions.sendTestOrderAction(),
      moveOrderAction: () => actions.moveOrderAction({ type: 'cancel', orderId, reason: 'x' }),
      moveToTableAction: () => actions.moveToTableAction({ orderIds: [orderId], fromTableId: of.tables[1].id, toTableId: of.tables[2].id }),
      placeCounterOrderAction: () => actions.placeCounterOrderAction(cart(dishes('dosa'), { service: 'dine-in', tableId: of.tables[0].id })),
      changeOrderAction: () => actions.changeOrderAction({ orderId, key: 'k', add: dishes('chai'), remove: [], seenTotalPaise: 15_000 }),
      takePaymentAction: () => actions.takePaymentAction({ key: 'p', orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] }),
      billSlipAction: () => actions.billSlipAction(orderId),
      saveBillDetailsAction: () => actions.saveBillDetailsAction({ address: 'x', phone: '', footer: '' }),
      setStaffDiscountsAction: () => actions.setStaffDiscountsAction(true),
      saveUpiAction: () => actions.saveUpiAction({ id: 'mine@bank', name: 'Mine' }),
    });
    const STAFF_TOO = ['pausePlaceAction', 'cancelWaitingAction', 'moveOrderAction', 'moveToTableAction', 'placeCounterOrderAction', 'changeOrderAction', 'takePaymentAction', 'billSlipAction'];
    async function targets() {
      await actions.saveStationAction({ id: null, name: 'Grill', categoryIds: ['tandoor'] });
      const { secret } = await placed(cafe.tables[1].link, cart(dishes('dosa')));
      const { devices, stations } = await saved();
      const { orderId } = (await boardOf(cafe.kitchen)).data.tickets[0];
      return { secret, all: calls(cafe, devices[0].id, stations[1].id, orderId) };
    }

    it('the list covers every action there is', async () => {
      const { all } = await targets();
      expect(Object.keys(all).sort()).toEqual(Object.keys(actions).sort());
    });

    it('staff calling an owner’s action are refused and change nothing', async () => {
      const { all } = await targets();
      await asStaff();
      const before = await saved();
      for (const [name, call] of Object.entries(all)) {
        if (STAFF_TOO.includes(name)) continue;
        expect(await call(), name).toMatchObject({ status: 'error', message: expect.stringMatching(/only an owner/i) });
      }
      expect(await saved()).toEqual(before);
      expect((await boardOf(cafe.kitchen)).data.tickets).toHaveLength(1);
    });

    it('staff pause and resume, but can’t turn on what the owner turned off', async () => {
      await asStaff();
      expect(await actions.setOrderingModeAction('paused')).toMatchObject({ status: 'ok' });
      expect(await actions.setOrderingModeAction('on')).toMatchObject({ status: 'ok' });
      await getOrderingRepository().update(cafe.id, (ordering) => ({ ...ordering, mode: 'off' }));
      for (const mode of ['on', 'paused'] as const) expect((await actions.setOrderingModeAction(mode)).status).toBe('error');
      expect((await saved()).mode).toBe('off');
    });

    it('staff move orders from the Orders page', async () => {
      const { secret } = await placed(cafe.tables[1].link, cart(dishes('dosa')));
      const [ticket] = (await boardOf(cafe.kitchen)).data.tickets;
      await asStaff();
      expect(await actions.moveOrderAction({ type: 'start', lineIds: linesOf(ticket) })).toEqual({ status: 'ok' });
      expect((await statusOf(secret)).data.state).toBe('preparing');
      expect((await actions.moveOrderAction({ type: 'explode', orderId: ticket.orderId } as unknown as KitchenMove)).status).toBe('error');
    });

    it('someone signed out does nothing at all', async () => {
      const { all } = await targets();
      const before = await saved();
      session.token = null;
      for (const [name, call] of Object.entries(all)) expect((await call()).status, name).toBe('error');
      expect(await saved()).toEqual(before);
      session.token = 'x'.repeat(43);
      expect((await all.removeTableAction()).status).toBe('error');
    });

    it('another restaurant’s owner, with this one’s real ids, changes nothing here and never sees its links (D3)', async () => {
      const { all, secret } = await targets();
      const before = await saved();
      const other = await openCafe();
      await signIn(other.phone);
      const answers = [];
      for (const call of Object.values(all)) answers.push(await call());
      expect(await saved()).toEqual(before);
      expect((await statusOf(secret)).data.state).toBe('placed');
      const seen = JSON.stringify([answers, await setup(other), await loadOrdersToday(other.restaurant, new Date())]);
      for (const link of [cafe.reception, ...cafe.tables.map((table) => table.link), cafe.kitchen, cafe.kiosk]) expect(seen).not.toContain(link);
    });

    it('the owner’s own page never shows a device’s link again', async () => {
      const text = JSON.stringify(await setup());
      for (const token of [cafe.kitchen, cafe.kiosk]) expect(text).not.toContain(token);
      for (const { tokenHash } of (await saved()).devices) expect(text).not.toContain(tokenHash);
    });
  });
});
