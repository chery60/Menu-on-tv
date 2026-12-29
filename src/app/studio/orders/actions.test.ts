import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as COLLECT } from '@/app/api/pairing/[code]/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { getMenusRepository } from '@/features/menu/repository';
import { sampleMenu } from '@/features/menu/sample';
import { findKitchen, loadBoard } from '@/features/orders/kitchen';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { OrderingActions, OrderingSetup } from '@/features/orders/setup-contract';
import { loadOrderingSetup, loadOrdersToday } from '@/features/orders/studio';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { getScreensRepository } from '@/features/screens/repository';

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

const actions: OrderingActions = await import('./actions');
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

describe('the owner', () => {
  it('goes from ordering off to a finished test order', async () => {
    const { restaurant } = await cafe();
    expect(await setupOf(restaurant)).toMatchObject({ mode: 'off', tables: [], hasMenu: true, kitchenOn: false, testOrderDone: false, dealOnTv: null });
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
    expect(await actions.updateOrderingAction({ startNumber: 0 })).toEqual({ status: 'error', message: 'Start from 1 or more.' });
    const after = await setupOf(restaurant);
    expect(after.tables.map((table) => table.name)).toEqual(['Window', 'Table 2', 'Table 3']);
    expect(after.tables[1].url).not.toBe(second.url);
    expect(after).toMatchObject({ payFirst: true, startNumber: 501, dineIn: true, reception: { paused: true } });
    expect(after.categories[0]).toMatchObject({ prepMinutes: 12, stationId: after.stations[1].id });
    await actions.removeStationAction(after.stations[1].id);
    expect((await setupOf(restaurant)).categories[0].stationId).toBe(after.stations[0].id);
  });

  it('is told while a TV shows a deal the cart doesn’t charge', async () => {
    const { restaurant } = await cafe();
    const items = (await getMenusRepository().get(restaurant.id, new Date())).categories.flatMap((category) => category.items);
    const dishes = items.slice(0, 2).map((item) => ({ itemId: item.id, size: item.prices[0].label }));
    const promo = await getPromosRepository().create(restaurant.id, promoInputSchema.parse({ template: 'combo', dishes, dealPaise: 100, headline: 'Two for one rupee' }), new Date());
    expect((await setupOf(restaurant)).dealOnTv).toBe('Two for one rupee');
    await getPromosRepository().setPaused(restaurant.id, promo.id, true, new Date());
    expect((await setupOf(restaurant)).dealOnTv).toBeNull();
  });
});

describe('pairing another device', () => {
  const collect = async (code: string, deviceSecret: string) => {
    const request = new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceSecret }) });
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
    expect(await actions.moveOrderAction({ type: 'paid', orderId: 'nothing' })).toMatchObject({ status: 'error' });
    expect(await getOrderingRepository().get(restaurant.id)).toMatchObject({ mode: 'on', tables: [], devices: [], payFirst: false, reception: { paused: true } });
  });

  it('someone signed out does nothing', async () => {
    const { restaurant } = await cafe();
    const before = await getOrderingRepository().get(restaurant.id);
    signInAs(null);
    const everyone = [() => actions.setOrderingModeAction('on'), () => actions.pausePlaceAction(before.reception.id, true), () => actions.moveOrderAction({ type: 'paid', orderId: 'x' })];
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
