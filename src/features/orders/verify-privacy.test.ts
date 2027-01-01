import * as webPush from 'web-push';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../../next.config';
import { GET as KITCHEN_EVENTS } from '@/app/api/kitchen/[token]/events/route';
import { GET as ORDER_EVENTS } from '@/app/api/o/[secret]/events/route';
import { POST as NOTIFY } from '@/app/api/o/[secret]/notify/route';
import { hashSecret } from '@/features/screens/tokens';
import { mint } from './ordering-repository';
import { boardOf, cancelOf, cart, changeOrdering, dishes, get, kioskMenu, kioskOrder, linesOf, menuAt, openCafe, orderAt, pass, placed, post, START, statusOf, tap, ticketOf, type Cafe, type Reply } from './verify-harness';
import { breakStorage, closeStorage, openStorage, startPostgres, stopPostgres, storedOrders, storedText, STORES } from './verify-storage';

/** QA's checks of what a guest's reply, the logs and storage must never hold (MT-107 2 and 11, D3's conditions, and the privacy and log rules of MT-89 to MT-92). */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('web-push', async (original) => ({ ...(await original<typeof import('web-push')>()), sendNotification: vi.fn() }));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/guest-phone-address', keys: { p256dh: 'BPkGuestKey', auth: 'guestAuth' } };

describe.each(STORES)('privacy, on %s', (store) => {
  let cafe: Cafe;
  let table: string;
  const logs: string[] = [];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    logs.length = 0;
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...parts) => void logs.push(parts.map(String).join(' ')));
    vi.stubEnv('VAPID_PUBLIC_KEY', 'test-public');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'test-private');
    vi.stubEnv('VAPID_SUBJECT', 'mailto:test@example.com');
    vi.mocked(webPush.sendNotification).mockRejectedValue(new Error(`push refused for ${subscription.endpoint}`));
    cafe = await openCafe();
    table = cafe.tables[0].link;
  });
  afterEach(async () => {
    await closeStorage();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Two guests at the restaurant, through every guest door, happy and refused. Gives back each guest's replies. */
  async function twoGuests() {
    const mine = cart(dishes('dosa: my own note', 'chai'), { pickupName: 'Asha Rao' });
    const theirs = cart(dishes('idli: their private note'), { service: 'takeaway', pickupName: 'Vikram Shah' });
    await placed(cafe.reception, theirs);
    const replies: Reply<unknown>[] = [await menuAt(table), await menuAt(cafe.reception), await kioskMenu(cafe.kiosk), await orderAt(table, mine), await orderAt(table, mine), await statusOf(mine.secret)];
    const asked = await NOTIFY(post(subscription), { params: Promise.resolve({ secret: mine.secret }) });
    const askedText = `${await asked.text()}\n${JSON.stringify([...asked.headers])}`;
    replies.push(
      await orderAt(table, cart(dishes('chefs-secret'))),
      await orderAt(table, cart(dishes('dosa'), { seenTotalPaise: 1 })),
      await orderAt(table, { ...cart(dishes('dosa')), pickupName: 'x'.repeat(99) }),
      await orderAt(cafe.reception, cart(dishes('dosa'), { tableId: 'made-up' })),
      await orderAt('no-such-link', cart(dishes('dosa'))),
      await statusOf('no-such-secret'),
    );
    const ticket = ticketOf((await boardOf(cafe.kitchen)).data, 2);
    pass(0.1);
    await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticket) });
    replies.push(await statusOf(mine.secret), await cancelOf(mine.secret));
    pass(0.1);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticket) });
    replies.push(await statusOf(mine.secret));
    return { mine, theirs, ticket, texts: [...replies.map((reply) => reply.text), askedText] };
  }

  it('a guest’s reply holds their own order and the public menu, and nothing of anyone else’s', async () => {
    const { mine, theirs, ticket, texts } = await twoGuests();
    const [stored] = await storedOrders();
    const never: Record<string, string> = {
      'the owner’s phone': cafe.phone.slice(3),
      'the restaurant’s id': cafe.id,
      'the kitchen display’s token': cafe.kitchen,
      'the kiosk’s token': cafe.kiosk,
      'another guest’s name': 'Vikram',
      'another guest’s note': 'private note',
      'another guest’s link': theirs.secret,
      'their own link': mine.secret,
      'a link’s hash': hashSecret(mine.secret),
      'an order’s id': ticket.orderId,
      'a hidden dish': 'Chefs secret',
      'a push address': 'guest-phone-address',
      'the reception’s link': cafe.reception,
      ...Object.fromEntries(cafe.tables.map((entry) => [`${entry.name}’s link`, entry.link])),
    };
    expect(stored).toBeDefined();
    for (const text of texts) for (const [what, secret] of Object.entries(never)) expect(text.includes(secret), `${what} is in ${text.slice(0, 300)}`).toBe(false);
    for (const text of texts) expect(text.toLowerCase()).not.toContain('set-cookie');
    // The check can see what it looks for: the guest's own words are there.
    expect(texts.some((text) => text.includes('Asha Rao') && text.includes('my own note'))).toBe(true);
  });

  it('a guest’s order has exactly the fields a guest may see', async () => {
    const { secret } = await placed(table, cart(dishes('dosa')));
    const { data } = await statusOf(secret);
    expect(Object.keys(data).sort()).toEqual(['ahead', 'awaitingPayment', 'canCancel', 'lines', 'number', 'paid', 'pickupName', 'placedAt', 'pushKey', 'readyAround', 'readyAt', 'reason', 'refundDue', 'restaurant', 'service', 'state', 'table', 'totalPaise', 'version']);
    expect(Object.keys(data.lines[0]).sort()).toEqual(['name', 'nameHi', 'note', 'paise', 'quantity', 'size', 'state']);
    expect(Object.keys((await orderAt(table, cart(dishes('chai')))).data)).toEqual(['number']);
  });

  it('the logs carry ids only, when things work, are refused, or break', async () => {
    const { mine, theirs, ticket } = await twoGuests();
    const quiet = cart(dishes('chai: whisper'), { pickupName: 'Meera Iyer' });
    await kioskOrder(cafe.kiosk, quiet);
    await cancelOf(quiet.secret);
    await tap(cafe.kitchen, { type: 'cancel', orderId: ticket.orderId, reason: 'Told Asha at table' });
    await tap(cafe.kitchen, { type: 'cancel', orderId: ticket.orderId, reason: 'Told Asha at table' });
    await changeOrdering(cafe, { mode: 'paused' });
    await orderAt(table, cart(dishes('dosa: whisper'), { pickupName: 'Meera Iyer' }));
    await changeOrdering(cafe, { mode: 'on' });
    const flood = cart(dishes('dosa: whisper'), { pickupName: 'Meera Iyer', seenTotalPaise: 1 });
    await Promise.all(Array.from({ length: 65 }, () => orderAt(table, flood)));
    const working = logs.length;
    expect(working).toBeGreaterThan(3);
    expect(logs.join('\n')).toContain(ticket.orderId);

    breakStorage();
    const broken = [
      await menuAt(cafe.tables[1].link),
      await orderAt(cafe.tables[1].link, flood),
      await kioskMenu(cafe.kiosk),
      await kioskOrder(cafe.kiosk, flood),
      await statusOf(mine.secret),
      await cancelOf(mine.secret),
      await boardOf(cafe.kitchen),
      await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticket) }),
    ];
    const streams = [await KITCHEN_EVENTS(get(), { params: Promise.resolve({ token: cafe.kitchen }) }), await ORDER_EVENTS(get(), { params: Promise.resolve({ secret: mine.secret }) })];
    expect(broken.map((reply) => reply.status)).toEqual(broken.map(() => 500));
    // Not 404: a page gives up for good on that.
    expect(streams.map((reply) => reply.status)).toEqual([503, 503]);
    for (const reply of broken) expect(reply.text).not.toMatch(/refused|EISDIR|Error:|\.json|SELECT/);
    expect(logs.length).toBeGreaterThan(working);

    const all = logs.join('\n');
    const never = [cafe.reception, ...cafe.tables.map((entry) => entry.link), cafe.kitchen, cafe.kiosk, mine.secret, theirs.secret, quiet.secret, flood.secret, 'Asha', 'Vikram', 'Meera', 'whisper', 'my own note', 'private note', 'guest-phone-address', 'BPkGuestKey', cafe.phone.slice(3)];
    for (const word of never) expect(all.includes(word), `the logs hold ${word}: ${logs.find((entry) => entry.includes(word))}`).toBe(false);
  });

  it('storage keeps a guest’s link and a device’s token only as hashes, and a table’s link as it is (D3)', async () => {
    const { mine, theirs } = await twoGuests();
    const text = await storedText();
    for (const secret of [mine.secret, theirs.secret, cafe.kitchen, cafe.kiosk]) expect(text).not.toContain(secret);
    expect(text).toContain(hashSecret(mine.secret));
    expect(text).toContain(table);
  });

  it('the ready alert says only the number and where to go', async () => {
    const { mine } = await twoGuests();
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    const payload = String(vi.mocked(webPush.sendNotification).mock.calls[0][1]);
    expect(payload).toContain('Order 2');
    for (const word of [mine.secret, 'Asha', 'my own note', table, 'dosa']) expect(payload).not.toContain(word);
  });
});

it('1,000 place links are all different, with at least 128 random bits each', () => {
  const links = Array.from({ length: 1000 }, () => mint.link());
  expect(new Set(links).size).toBe(1000);
  for (const link of links) expect(link).toMatch(/^[A-Za-z0-9_-]{22,}$/);
});

it('the pages behind a link are never indexed and never send it as a referrer', async () => {
  const rules = await nextConfig.headers!();
  for (const page of ['/t', '/o', '/k', '/kiosk']) {
    const headers = Object.fromEntries(rules.filter((rule) => rule.source === '/:path*' || rule.source === `${page}/:path*`).flatMap((rule) => rule.headers.map(({ key, value }) => [key, value])));
    expect(headers).toMatchObject({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': expect.stringContaining('noindex') });
  }
});
