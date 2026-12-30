import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as webPush from 'web-push';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as KIOSK_MENU } from '@/app/api/kiosk/[token]/menu/route';
import { POST as KIOSK_ORDER } from '@/app/api/kiosk/[token]/orders/route';
import { GET as BOARD } from '@/app/api/kitchen/[token]/board/route';
import { GET as KITCHEN_EVENTS } from '@/app/api/kitchen/[token]/events/route';
import { POST as MOVE } from '@/app/api/kitchen/[token]/moves/route';
import { POST as CANCEL } from '@/app/api/o/[secret]/cancel/route';
import { GET as ORDER_EVENTS } from '@/app/api/o/[secret]/events/route';
import { DELETE as STOP_NOTIFY, POST as NOTIFY } from '@/app/api/o/[secret]/notify/route';
import { GET as STATUS } from '@/app/api/o/[secret]/route';
import { GET as MENU } from '@/app/api/t/[link]/menu/route';
import { POST as ORDER } from '@/app/api/t/[link]/orders/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getMenusRepository } from '@/features/menu/repository';
import { generateToken } from '@/features/screens/tokens';
import { RateLimiter } from '@/lib/rate-limit';
import type { GuestMenu, GuestOrder, KitchenBoard, OrderRefusal, PlacedOrder } from './contract';
import { getOrderingRepository, mint } from './ordering-repository';
import type { KitchenMove, PlaceOrderInput } from './schema';
import { turnOn, type Ordering } from './settings';
import { dish, menuOf } from './test-fixtures';

/** The ordering routes, called as a guest's phone, a kiosk and a kitchen display call them. */

vi.mock('server-only', () => ({}));
// Only the network call: the module's real exports stay, so an import that isn't there still fails.
vi.mock('web-push', async (original) => ({ ...(await original<typeof import('web-push')>()), sendNotification: vi.fn() }));
const send = vi.mocked(webPush.sendNotification);

let directory: string;
let address = 0;

const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });
const get = (headers: Record<string, string> = {}, signal?: AbortSignal) => new Request('http://localhost/api', { headers: { 'x-forwarded-for': `203.0.113.${address}`, ...headers }, signal });
const post = (body: unknown) => new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${address}` }, body: JSON.stringify(body) });
const data = async <T,>(response: Response): Promise<T> => ((await response.json()) as { data: T }).data;

interface Cafe {
  readonly id: string;
  readonly table: string;
  readonly reception: string;
  readonly kitchen: string;
  readonly kiosk: string;
}

/** A restaurant with two tables, Mains and Drinks, a kitchen display and a kiosk. */
async function cafe(phone: string, change: (ordering: Ordering) => Ordering = (ordering) => ordering): Promise<Cafe> {
  const accounts = getAccountsRepository();
  const now = new Date();
  const started = await accounts.startSignIn({ channel: 'phone', value: phone }, now);
  if (started.status !== 'sent') throw new Error('expected a code');
  const verified = await accounts.verifySignIn(started.challengeId, started.code, now);
  if (verified.status !== 'signed-in') throw new Error('expected to sign in');
  const { id } = await accounts.createRestaurant(verified.userId, { name: 'Chai Point', city: 'Indiranagar', tagline: '' }, now);
  const mains = { id: 'mains', name: 'Mains', nameHi: '', items: [dish('dosa', { prices: [{ label: '', paise: 12_000 }] }), dish('secret', { hidden: true })] };
  const drinks = { id: 'drinks', name: 'Drinks', nameHi: '', items: [dish('chai', { prices: [{ label: '', paise: 3_000 }] })] };
  await getMenusRepository().update(id, () => menuOf(mains as never, drinks as never), now);
  const ordering = getOrderingRepository();
  const settings = await ordering.update(id, (current) => change(turnOn(current, 2, mint)));
  const kitchen = await ordering.addDevice(id, { kind: 'kitchen', name: 'Pass', stationIds: null }, now);
  const kiosk = await ordering.addDevice(id, { kind: 'kiosk', name: 'Counter', stationIds: null }, now);
  return { id, table: settings.tables[0].link, reception: settings.reception.link, kitchen, kiosk };
}

const cart = (change: Partial<PlaceOrderInput> = {}): PlaceOrderInput => ({
  secret: generateToken(),
  service: 'dine-in',
  tableId: null,
  pickupName: '',
  lines: [
    { itemId: 'dosa', size: '', quantity: 1, note: 'less spicy' },
    { itemId: 'chai', size: '', quantity: 2, note: '' },
  ],
  seenTotalPaise: 18_000,
  ...change,
});

const board = async (token: string): Promise<KitchenBoard> => data(await BOARD(get(), params({ token })));
const move = (token: string, body: KitchenMove) => MOVE(post(body), params({ token }));
const status = async (secret: string): Promise<GuestOrder> => data(await STATUS(get(), params({ secret })));
const refusal = async (response: Response): Promise<OrderRefusal> => ((await response.json()) as { refusal: OrderRefusal }).refusal;

beforeEach(async () => {
  address += 1;
  send.mockReset();
  directory = await mkdtemp(join(tmpdir(), 'menuontv-ordering-api-'));
  for (const name of ['ACCOUNTS', 'MENUS', 'ORDERING', 'ORDERS']) vi.stubEnv(`${name}_DATA_FILE`, join(directory, `${name.toLowerCase()}.json`));
  vi.stubEnv('VAPID_PUBLIC_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

/** For a test that sends a hundred requests or more, on a busy machine. */
const SLOW_MS = 20_000;

describe('the menu', () => {
  it('opens at the table once a kitchen display is on, with an ETag, and hides what guests can’t order', async () => {
    const { table, kitchen } = await cafe('+919876510001');
    const closed = await data<GuestMenu>(await MENU(get(), params({ link: table })));
    expect(closed.ordering).toEqual({ open: false, message: 'Ordering is paused. Please order at the counter.' });
    await board(kitchen);
    const first = await MENU(get(), params({ link: table }));
    const menu = await data<GuestMenu>(first);
    expect(menu).toMatchObject({ table: { name: 'Table 1' }, services: ['dine-in'], ordering: { open: true } });
    expect(JSON.stringify(menu)).not.toContain('secret');
    expect((await MENU(get({ 'if-none-match': first.headers.get('etag') ?? '' }), params({ link: table }))).status).toBe(304);
  });

  it('gives the reception the tables without any link, and a dead link nothing', async () => {
    const { reception, table } = await cafe('+919876510002');
    const menu = await data<GuestMenu>(await MENU(get(), params({ link: reception })));
    expect(menu.services).toEqual(['takeaway', 'dine-in']);
    expect(menu.tables.map((entry) => entry.name)).toEqual(['Table 1', 'Table 2']);
    expect(JSON.stringify(menu)).not.toContain(table);
    expect((await MENU(get(), params({ link: 'x'.repeat(22) }))).status).toBe(404);
  });
});

describe('ordering', () => {
  it('goes from a table to the kitchen, to Ready and back, and to finished', async () => {
    const { table, kitchen } = await cafe('+919876510003');
    await board(kitchen);
    const input = cart();
    const placed = await ORDER(post(input), params({ link: table }));
    expect(placed.status).toBe(201);
    expect(await data<PlacedOrder>(placed)).toEqual({ number: 1 });
    expect(await data<PlacedOrder>(await ORDER(post(input), params({ link: table })))).toEqual({ number: 1 });

    const [ticket] = (await board(kitchen)).tickets;
    expect(ticket).toMatchObject({ number: 1, table: 'Table 1', service: 'dine-in' });
    expect(ticket.lines.map((line) => line.note)).toEqual(['less spicy', '']);
    const lineIds = ticket.lines.map((line) => line.id);
    expect((await data<KitchenBoard>(await move(kitchen, { type: 'start', lineIds }))).tickets[0].cooking).toBe(true);
    expect(await status(input.secret)).toMatchObject({ state: 'preparing', canCancel: false });
    expect((await CANCEL(post({}), params({ secret: input.secret }))).status).toBe(409);
    await move(kitchen, { type: 'done', lineIds });
    expect((await status(input.secret)).state).toBe('ready');
    await move(kitchen, { type: 'undo', lineIds: [lineIds[0]] });
    expect((await status(input.secret)).state).toBe('preparing');
    await move(kitchen, { type: 'done', lineIds });
    const done = await data<KitchenBoard>(await move(kitchen, { type: 'complete', orderId: ticket.orderId }));
    expect(done.recent.map((entry) => entry.number)).toEqual([1]);
    expect((await move(kitchen, { type: 'complete', orderId: ticket.orderId })).status).toBe(409);
  });

  it('refuses a stale total with the new one, and dishes that aren’t on the menu', async () => {
    const { table, kitchen } = await cafe('+919876510004');
    await board(kitchen);
    const stale = await ORDER(post(cart({ seenTotalPaise: 1 })), params({ link: table }));
    expect(stale.status).toBe(409);
    expect(await refusal(stale)).toMatchObject({ kind: 'total', totalPaise: 18_000 });
    const hidden = await ORDER(post(cart({ lines: [{ itemId: 'secret', size: '', quantity: 1, note: '' }] })), params({ link: table }));
    expect(await refusal(hidden)).toMatchObject({ kind: 'dish', itemId: 'secret' });
    expect((await ORDER(post({ ...cart(), secret: 'short' }), params({ link: table }))).status).toBe(422);
  });

  it('takes the reception guest’s table by id, and takes no orders while the kitchen is off', async () => {
    const { reception, kitchen, id } = await cafe('+919876510005');
    expect(await refusal(await ORDER(post(cart({ service: 'takeaway' })), params({ link: reception })))).toMatchObject({ kind: 'closed' });
    await board(kitchen);
    expect(await refusal(await ORDER(post(cart()), params({ link: reception })))).toMatchObject({ kind: 'table' });
    const tableId = (await getOrderingRepository().get(id)).tables[1].id;
    expect((await ORDER(post(cart({ tableId })), params({ link: reception }))).status).toBe(201);
    expect((await board(kitchen)).tickets[0]).toMatchObject({ table: 'Table 2', source: 'reception' });
  });

  it('lets a guest cancel before the kitchen starts, and marks a dish that ran out as sold out', async () => {
    const { table, kitchen } = await cafe('+919876510006');
    await board(kitchen);
    const [first, second] = [cart(), cart()];
    await ORDER(post(first), params({ link: table }));
    await ORDER(post(second), params({ link: table }));
    expect(await data<GuestOrder>(await CANCEL(post({}), params({ secret: first.secret })))).toMatchObject({ state: 'cancelled' });
    const [ticket] = (await board(kitchen)).tickets;
    await move(kitchen, { type: 'unavailable', lineId: ticket.lines[0].id });
    expect(await status(second.secret)).toMatchObject({ totalPaise: 6_000, lines: [{ state: 'unavailable' }, { state: 'waiting' }] });
    const menu = await data<GuestMenu>(await MENU(get(), params({ link: table })));
    expect(menu.categories[0].dishes[0]).toMatchObject({ id: 'dosa', soldOut: true });
  });

  it('is takeaway from a kiosk, which also counts as on', async () => {
    const { kiosk, kitchen } = await cafe('+919876510007');
    await board(kitchen);
    expect(await data<GuestMenu>(await KIOSK_MENU(get(), params({ token: kiosk })))).toMatchObject({ source: 'kiosk', services: ['takeaway'] });
    expect((await KIOSK_ORDER(post(cart({ pickupName: 'Asha' })), params({ token: kiosk }))).status).toBe(201);
    expect((await board(kitchen)).tickets[0]).toMatchObject({ service: 'takeaway', table: null, pickupName: 'Asha' });
  });
});

describe('junk and floods', () => {
  it('bad orders to a table don’t stop the next good one', async () => {
    const { table, kitchen } = await cafe('+919876510015');
    await board(kitchen);
    for (let index = 0; index < 100; index += 1) expect((await ORDER(post({ junk: index }), params({ link: table }))).status).toBe(422);
    for (let index = 0; index < 100; index += 1) expect((await ORDER(post(cart({ seenTotalPaise: 1 })), params({ link: table }))).status).toBe(409);
    expect((await ORDER(post(cart()), params({ link: table }))).status).toBe(201);
  }, SLOW_MS);

  it('answers 404 to a link of the wrong shape, and 429 past the address’s limit, before reading anything', async () => {
    // With no readable store, only a request that never reads it can answer 404 or 429.
    for (const name of ['ORDERING', 'ORDERS']) vi.stubEnv(`${name}_DATA_FILE`, directory);
    const odd = 'x'.repeat(5_000);
    const calls = (key: string) => [
      () => MENU(get(), params({ link: key })),
      () => ORDER(post(cart()), params({ link: key })),
      () => KIOSK_MENU(get(), params({ token: key })),
      () => KIOSK_ORDER(post(cart()), params({ token: key })),
      () => STATUS(get(), params({ secret: key })),
      () => CANCEL(post({}), params({ secret: key })),
      () => NOTIFY(post({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'BPk', auth: 'xyz' } }), params({ secret: key })),
      () => STOP_NOTIFY(get(), params({ secret: key })),
      () => ORDER_EVENTS(get(), params({ secret: key })),
      () => BOARD(get(), params({ token: key })),
      () => move(key, { type: 'paid', orderId: 'x', amountPaise: 12_000, method: 'cash', key: 'k' }),
      () => KITCHEN_EVENTS(get(), params({ token: key })),
    ];
    const take = vi.spyOn(RateLimiter.prototype, 'take');
    for (const call of calls(odd)) expect((await call()).status).toBe(404);
    expect(take).not.toHaveBeenCalled();
    take.mockReturnValue({ allowed: false, remaining: 0, retryAfterSeconds: 9 });
    for (const call of calls(generateToken())) expect((await call()).status).toBe(429);
  });
});

describe('links and tokens', () => {
  it('do nothing for another restaurant, another kind of device or a removed one', async () => {
    const [mine, other] = [await cafe('+919876510008'), await cafe('+919876510009')];
    await board(mine.kitchen);
    const input = cart();
    await ORDER(post(input), params({ link: mine.table }));
    const [ticket] = (await board(mine.kitchen)).tickets;
    for (const body of [{ type: 'done', lineIds: ticket.lines.map((line) => line.id) }, { type: 'cancel', orderId: ticket.orderId, reason: 'x' }, { type: 'unavailable', lineId: ticket.lines[0].id }] as const) {
      expect((await move(other.kitchen, body as unknown as KitchenMove)).status).toBe(409);
    }
    expect((await board(other.kitchen)).tickets).toEqual([]);
    expect((await status(input.secret)).state).toBe('placed');

    expect((await BOARD(get(), params({ token: mine.kiosk }))).status).toBe(404);
    expect((await KIOSK_MENU(get(), params({ token: mine.kitchen }))).status).toBe(404);
    expect((await STATUS(get(), params({ secret: generateToken() }))).status).toBe(404);
    await getOrderingRepository().update(mine.id, (current) => ({ ...current, devices: [] }));
    expect((await move(mine.kitchen, { type: 'cancel', orderId: ticket.orderId, reason: 'x' })).status).toBe(404);
  });

  it('keeps no device token or guest secret on disk', async () => {
    const { kitchen, kiosk, table } = await cafe('+919876510010');
    await board(kitchen);
    const input = cart();
    await ORDER(post(input), params({ link: table }));
    const files = (await Promise.all(['ordering', 'orders'].map((name) => readFile(join(directory, `${name}.json`), 'utf8')))).join('');
    for (const key of [kitchen, kiosk, input.secret]) expect(files).not.toContain(key);
  });
});

describe('live updates', () => {
  /** Reads a stream until `wanted` shows up. */
  async function readUntil(response: Response, wanted: RegExp): Promise<string> {
    const reader = response.body!.getReader();
    let text = '';
    while (!wanted.test(text)) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    reader.releaseLock();
    return text;
  }

  it('streams the version the page would load, keeps the display on, and refuses a dead link', async () => {
    const { table, kitchen } = await cafe('+919876510011');
    const stop = new AbortController();
    const stream = await KITCHEN_EVENTS(get({}, stop.signal), params({ token: kitchen }));
    expect((await data<GuestMenu>(await MENU(get(), params({ link: table })))).ordering).toEqual({ open: true });
    const input = cart();
    await ORDER(post(input), params({ link: table }));
    const guest = await ORDER_EVENTS(get({}, stop.signal), params({ secret: input.secret }));
    expect(await readUntil(guest, /event: version/)).toContain(`data: ${(await status(input.secret)).version}`);
    const version = (await board(kitchen)).version;
    expect(await readUntil(stream, new RegExp(version))).toContain('event: version');
    stop.abort();
    expect((await ORDER_EVENTS(get(), params({ secret: generateToken() }))).status).toBe(404);
  }, 10_000);

  it('answers 503, not 404, when the store can’t be read, so a page keeps trying', async () => {
    const { kitchen } = await cafe('+919876510012');
    vi.stubEnv('ORDERS_DATA_FILE', directory);
    expect((await KITCHEN_EVENTS(get(), params({ token: kitchen }))).status).toBe(503);
  });
});

describe('the ready alert', () => {
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', expirationTime: null, keys: { p256dh: 'BPk', auth: 'xyz' } };

  async function readyOrder(phone: string) {
    const { table, kitchen } = await cafe(phone);
    await board(kitchen);
    const input = cart();
    await ORDER(post(input), params({ link: table }));
    const lineIds = (await board(kitchen)).tickets[0].lines.map((line) => line.id);
    return { secret: input.secret, finish: () => move(kitchen, { type: 'done', lineIds }) };
  }

  it('is sent once to a guest who asked, without their link, and a failure doesn’t stop the kitchen', async () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', 'test-public');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'test-private');
    vi.stubEnv('VAPID_SUBJECT', 'mailto:test@example.com');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    send.mockRejectedValueOnce(new Error(`refused ${subscription.endpoint}`));
    const { secret, finish } = await readyOrder('+919876510013');
    expect((await status(secret)).pushKey).toBe('test-public');
    expect((await NOTIFY(post(subscription), params({ secret }))).status).toBe(200);
    expect((await finish()).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    expect(String(send.mock.calls[0][1])).toContain('Order 1 is ready');
    expect(String(send.mock.calls[0][1])).not.toContain(secret);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('fcm.googleapis.com');
  });

  it('stays silent without keys or after the guest stops it, and only takes real push services', async () => {
    const { secret, finish } = await readyOrder('+919876510014');
    expect((await status(secret)).pushKey).toBeNull();
    for (const endpoint of ['https://example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://fcm.googleapis.com:8443/x', 'https://169.254.169.254/', 'https://a@fcm.googleapis.com/x']) {
      expect((await NOTIFY(post({ ...subscription, endpoint }), params({ secret }))).status).toBe(422);
    }
    expect((await NOTIFY(post(subscription), params({ secret }))).status).toBe(200);
    expect((await STOP_NOTIFY(get(), params({ secret }))).status).toBe(200);
    expect((await finish()).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });
});
