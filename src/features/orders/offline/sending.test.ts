// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSecret } from '@/features/screens/tokens';
import type { OfflineSend } from '../offline-contract';
import { fakeLocks, keepSnapshot, newTab, order, payment, secret, snapshot } from './fixtures';

type Tab = Awaited<ReturnType<typeof newTab>>;
type Reply = { readonly status: number; readonly body?: unknown; readonly headers?: Record<string, string> } | 'lost';

const NOW = '2026-12-30T06:40:00.000Z';
const sentOrder = (number: number, servedUntold = false): Reply => ({ status: 200, body: { success: true, data: { orderId: `o${number}`, number, servedUntold } } });
const sentBill = (number: number, servedUntold: number[] = []): Reply => ({ status: 200, body: { success: true, data: { billId: `b${number}`, number, servedUntold } } });
const refused = (status: number, error: string, refusal?: object): Reply => ({ status, body: { success: false, error, refusal } });

const listed = (letter: string, changes: object = {}) => ({ orderId: 'o47', secretHash: hashSecret(secret(letter)), number: 47, service: 'takeaway' as const, table: null, placedAt: NOW, totalPaise: 12_000, awaitingPayment: false, lines: [], ...changes });

let tab: Tab;
let posts: OfflineSend[];
let reply: (send: OfflineSend) => Reply | Promise<Reply>;
let menu: () => Reply;
let hasLine: boolean;
let maySortOut: Reply;

const respond = (answer: Reply): Response => {
  if (answer === 'lost') throw new TypeError('Failed to fetch');
  return new Response(answer.status === 304 ? null : typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? null), { status: answer.status, headers: answer.headers });
};
const whole = (unpaid = snapshot().unpaid, version = 'v2'): Reply => ({ status: 200, body: { success: true, data: snapshot({ version, unpaid, savedAt: new Date().toISOString() }) }, headers: { 'x-server-time': new Date().toISOString(), etag: `"${version}"` } });
const keep = async (...sales: Parameters<Tab['saveSale']>[0][]): Promise<void> => {
  for (const sale of sales) expect(await tab.saveSale(sale)).toMatchObject({ ok: true });
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: new Date(NOW) });
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot();
  posts = [];
  hasLine = true;
  maySortOut = { status: 200, body: { success: true, data: null } };
  menu = () => ({ status: 304, headers: { 'x-server-time': new Date().toISOString() } });
  let number = 46;
  reply = ({ sale }) => (sale.kind === 'order' ? sentOrder((number += 1)) : sentBill(1));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (!hasLine) throw new TypeError('Failed to fetch');
    if (url === '/order-sw.js') return new Response('');
    if (init.method === 'DELETE') return respond(maySortOut);
    if (init.method !== 'POST') return respond(menu());
    const send = JSON.parse(String(init.body)) as OfflineSend;
    posts.push(send);
    return respond(await reply(send));
  });
  tab = await newTab();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const later = (ms: number): void => void vi.advanceTimersByTime(ms);
const waiting = (): readonly string[] => tab.readSales().waiting.map(({ id }) => id);

describe('sending', () => {
  it('sends orders before the payments that name them, each once, with the time it goes', async () => {
    await keep(payment('k', [{ secret: secret('b') }]), order('b'), order('a'));
    await tab.catchUp();
    expect(posts.map(({ sale }) => (sale.kind === 'order' ? sale.secret[0] : sale.key))).toEqual(['a', 'b', 'k']);
    expect(posts.every(({ sentAt, version, restaurantId }) => sentAt === NOW && version === 1 && restaurantId === 'r1')).toBe(true);
    expect(tab.readSending()).toMatchObject({ isSending: false, total: 3, isSignedOut: false, arrived: [{ number: 47 }, { number: 48 }, { number: 1, kind: 'payment' }] });
    await tab.catchUp();
    expect(posts).toHaveLength(3);
    expect(tab.readSales().all).toEqual([]);
  });

  it('sends each once from two tabs at the same moment', async () => {
    const other = await newTab();
    await keep(order('a'), order('b'));
    await Promise.all([tab.catchUp(), other.catchUp()]);
    expect(posts).toHaveLength(2);
  });

  it('sends the same order with the same secret after a lost reply, and it can’t be cancelled in between', async () => {
    await keep(order('a'));
    reply = () => 'lost';
    await tab.catchUp();
    expect(waiting()).toEqual([secret('a')]);
    expect(await tab.cancelSale(secret('a'))).toBe(false);
    reply = () => sentOrder(47);
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    later(10_000);
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale)).toEqual([posts[0].sale, posts[0].sale]);
    expect(posts[1].sentAt).not.toBe(posts[0].sentAt);
    expect(waiting()).toEqual([]);
  });

  it('forgets nothing for a 200 that isn’t ours to read', async () => {
    await keep(order('a'));
    for (const body of ['<html>Sign in to the Wi-Fi</html>', { success: true, data: { number: 47 } }, { success: false }, { success: true, data: { billId: 'b1', number: 1, servedUntold: [] } }]) {
      reply = () => ({ status: 200, body });
      later(10 * 60_000);
      await tab.catchUp();
      expect(waiting()).toEqual([secret('a')]);
    }
    expect(posts).toHaveLength(4);
  });

  it('puts a 409 and a 422 under what needs a look, with why, and never sends them again by itself', async () => {
    await keep(payment('k', [{ orderId: 'o12' }]), order('a'));
    reply = ({ sale }) => (sale.kind === 'order' ? refused(422, 'We can’t read this sale.') : refused(409, 'Order 12 is already paid, bill 31.', { kind: 'paid', orderNumber: 12, billId: 'b31', billNumber: 31 }));
    await tab.catchUp();
    later(10 * 60_000);
    await tab.catchUp();
    expect(posts).toHaveLength(2);
    const states = tab.readSales().needsLook.map(({ state }) => state);
    expect(states).toContainEqual({ kind: 'look', message: 'Order 12 is already paid, bill 31.', refusal: { kind: 'paid', orderNumber: 12, billId: 'b31', billNumber: 31 } });
    expect(states).toContainEqual({ kind: 'look', message: 'We can’t read this sale.', refusal: null });
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(posts).toHaveLength(3);
  });

  it('holds a payment while its order needs a look, and lets it go once that is sorted out', async () => {
    await keep(order('a'), payment('k', [{ secret: secret('a') }]));
    reply = ({ sale }) => (sale.kind === 'order' ? refused(422, 'No.') : sentBill(1));
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale.kind)).toEqual(['order']);
    expect(waiting()).toEqual(['k']);
    await tab.sortOutSale(secret('a'));
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale.kind)).toEqual(['order', 'payment']);
  });

  it('sends a payment behind an order we have with other dishes, so what is wrong with it shows', async () => {
    await keep(order('a'), payment('k', [{ secret: secret('a') }]));
    const other = { kind: 'other-dishes', orderId: 'o47', orderNumber: 47 };
    reply = ({ sale }) => (sale.kind === 'order' ? refused(409, 'Order 47 was already sent with other dishes.', other) : refused(409, 'Order 47 is now ₹80.', { kind: 'amount', orderNumbers: [47], totalPaise: 8_000 }));
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale.kind)).toEqual(['order', 'payment']);
    expect(tab.readSales().needsLook.map(({ id }) => id).toSorted()).toEqual([secret('a'), 'k']);
    expect(tab.paymentsBehind(secret('a'), tab.readSales())).toEqual([]);
  });

  it('says which payments wait behind an order, and shows them once an owner has sorted the order out', async () => {
    await keep(order('a'), order('b'), payment('k', [{ secret: secret('a') }]), payment('l', [{ secret: secret('b') }]));
    const behind = (letter: string): readonly string[] => tab.paymentsBehind(secret(letter), tab.readSales()).map(({ id }) => id);
    expect(behind('a')).toEqual([]);
    reply = ({ sale }) => (sale.kind === 'order' ? refused(422, 'No.') : refused(409, 'Send the order first.', { kind: 'order-first' }));
    await tab.catchUp();
    // This version can't read the other one.
    localStorage.setItem(`menuontv.sale.${secret('b')}`, '{"half');
    expect([behind('a'), behind('b')]).toEqual([['k'], ['l']]);
    await tab.sortOutSale(secret('a'));
    await tab.sortOutSale(secret('b'));
    await tab.catchUp();
    expect(tab.readSales()).toMatchObject({ waiting: [], needsLook: [{ id: 'k' }, { id: 'l' }] });
  });

  it('keeps everything while nobody is signed in, says so, and goes on after sign-in', async () => {
    await keep(order('a'), order('b'));
    reply = () => refused(401, 'Sign in.');
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    expect(tab.readSending().isSignedOut).toBe(true);
    menu = () => refused(401, 'Sign in.');
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    expect(tab.nextIn(20_000)).toBe(20_000);
    menu = () => whole();
    reply = () => sentOrder(47);
    await tab.catchUp();
    expect(waiting()).toEqual([]);
    expect(tab.readSending().isSignedOut).toBe(false);
  });

  it('keeps everything while the person signed in may not sell, says so, and never as signed out', async () => {
    keepSnapshot({ unpaid: [listed('z')] });
    await keep(order('a'), payment('k', [{ orderId: 'o47' }]));
    menu = () => refused(403, 'You can’t do that.');
    await tab.catchUp();
    expect(posts).toEqual([]);
    expect(waiting()).toHaveLength(2);
    expect(tab.readSending()).toMatchObject({ isNotAllowed: true, isSignedOut: false });
    // Nothing the server listed goes, but this person has none of the last one's rights: a sale can't be sorted out by them.
    expect(tab.readSnapshot()).toMatchObject({ unpaid: [{ orderId: 'o47' }], isOwner: false, canDiscount: false });
    expect(tab.nextIn(20_000)).toBe(20_000);
    menu = () => whole([listed('z')]);
    await tab.catchUp();
    expect(posts).toHaveLength(2);
    expect(tab.readSending().isNotAllowed).toBe(false);
    expect(tab.readSnapshot()).toMatchObject({ isOwner: true });
  });

  const notAllowed: Reply = { status: 403, body: { success: false, error: 'You can’t do that.', code: 'not-allowed' } };

  it('goes on with cash when the person may not send an order, and the other way round', async () => {
    for (const kind of ['order', 'payment'] as const) {
      keepSnapshot({ unpaid: [listed('z')], personId: 'asha' });
      await keep(order('a'), order('b'), payment('k', [{ orderId: 'o47' }]), payment('l', [{ orderId: 'o48' }]));
      reply = ({ sale }) => (sale.kind === kind ? notAllowed : sale.kind === 'order' ? sentOrder(48) : sentBill(1));
      await tab.catchUp();
      // One of the kind asks for all of it, then the rest goes. What this person may do is for the menu's answer to say.
      expect(posts.filter(({ sale }) => sale.kind === kind)).toHaveLength(1);
      expect(posts.filter(({ sale }) => sale.kind !== kind)).toHaveLength(2);
      expect(tab.readSales().waiting.map(({ sale }) => sale.kind)).toEqual([kind, kind]);
      expect(tab.readSales().needsLook).toEqual([]);
      expect(tab.readSending()).toMatchObject({ notAllowed: [kind], isNotAllowed: false, isSignedOut: false });
      expect(tab.readSnapshot()).toMatchObject({ unpaid: [{ orderId: 'o47' }], isOwner: true });
      // Not each second: with the menu, like anything else.
      expect(tab.nextIn(20_000)).toBe(20_000);
      reply = ({ sale }) => (sale.kind === 'order' ? sentOrder(48) : sentBill(1));
      await tab.catchUp();
      expect(waiting()).toEqual([]);
      expect(tab.readSending().notAllowed).toEqual([]);
      posts = [];
    }
  });

  it('sends cash past a discount this person may not give', async () => {
    await keep(payment('k', [{ orderId: 'o12' }], { discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] }), payment('l', [{ orderId: 'o13' }]));
    reply = ({ sale }) => (sale.kind === 'payment' && sale.discount ? refused(409, 'Only an owner or a manager can give a discount here.', { kind: 'discount' }) : sentBill(1));
    await tab.catchUp();
    expect(posts).toHaveLength(2);
    expect(tab.readSales()).toMatchObject({ waiting: [], needsLook: [{ id: 'k' }] });
  });

  it('keeps an order that needs a look until the server says this person may put it away', async () => {
    await keep(order('a'));
    reply = () => refused(422, 'No.');
    await tab.catchUp();
    for (const answer of [notAllowed, refused(401, 'Sign in.'), { status: 500 }, { status: 304 }, { status: 200 }, { status: 200, body: '<html>Sign in to the Wi-Fi</html>' }, { status: 200, body: { success: false } }, 'lost'] as const) {
      maySortOut = answer;
      expect(await tab.sortOutSale(secret('a'))).toBe(false);
      expect(tab.readSales().needsLook).toHaveLength(1);
    }
    maySortOut = { status: 200, body: { success: true, data: null } };
    expect(await tab.sortOutSale(secret('a'))).toBe(true);
    expect(tab.readSales().all).toEqual([]);
  });

  it('doesn’t put away a sale another tab tried again while the server was asked', async () => {
    await keep(order('a'));
    reply = () => refused(422, 'No.');
    await tab.catchUp();
    const other = await newTab();
    const plain = fetch;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (init.method === 'DELETE') await other.trySaleAgain(secret('a'));
      return plain(url, init);
    });
    expect(await tab.sortOutSale(secret('a'))).toBe(false);
    expect(waiting()).toEqual([secret('a')]);
  });

  it('keeps a sale of another restaurant, and never sends it from here', async () => {
    await keep(order('a'), order('b'));
    reply = () => refused(403, 'This was sold at another restaurant.');
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    expect(waiting()).toHaveLength(2);
    keepSnapshot({ restaurantId: 'r2' });
    later(10 * 60_000);
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    expect(tab.readSales().elsewhere).toBe(2);
  });

  it.each([429, 503])('waits as long as a %i says', async (status) => {
    await keep(order('a'), order('b'));
    reply = () => ({ status, body: { success: false, error: 'Busy.' }, headers: { 'Retry-After': '60' } });
    await tab.catchUp();
    later(59_000);
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    expect(tab.nextIn(20_000)).toBeGreaterThanOrEqual(1_000);
    later(32_000);
    await tab.catchUp();
    expect(posts).toHaveLength(2);
  });

  it('tries a fault again, later each time, and lets the others go meanwhile', async () => {
    await keep(order('a'), order('b'));
    reply = ({ sale }) => (sale.kind === 'order' && sale.secret === secret('a') ? { status: 500, body: { success: false, error: 'Something went wrong.' } } : sentOrder(48));
    await tab.catchUp();
    expect(waiting()).toEqual([secret('a')]);
    const waits: number[] = [];
    for (let round = 0; round < 4; round += 1) {
      const from = Date.now();
      const before = posts.length;
      while (posts.length === before) {
        later(1_000);
        await tab.catchUp();
      }
      waits.push(Date.now() - from);
    }
    expect(waits[0]).toBeGreaterThanOrEqual(3_000);
    expect(waits[3]).toBeGreaterThan(waits[0] * 3);
    expect(tab.readSales().needsLook).toEqual([]);
  });

  it('waits as long as it should, also when the device puts its clock back 3 hours meanwhile', async () => {
    await keep(order('a'));
    reply = () => 'lost';
    await tab.catchUp();
    vi.setSystemTime(new Date(Date.parse(NOW) - 3 * 60 * 60_000));
    later(10_000);
    reply = () => sentOrder(47);
    await tab.catchUp();
    expect(waiting()).toEqual([]);
  });

  it('doesn’t send again and again when there is no room to note why it was refused', async () => {
    await keep(order('a'));
    reply = () => refused(422, 'No.');
    const set = Storage.prototype.setItem;
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (value.includes('"look"')) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    });
    await tab.catchUp();
    later(1_000);
    await tab.catchUp();
    expect(posts).toHaveLength(1);
    expect(waiting()).toEqual([secret('a')]);
    full.mockRestore();
  });

  it('sends an order again when staff told the kitchen while it was on its way', async () => {
    await keep(order('a'));
    reply = async () => {
      await tab.markTold(secret('a'));
      return sentOrder(47);
    };
    await tab.catchUp();
    expect(waiting()).toEqual([secret('a')]);
    reply = () => sentOrder(47);
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale.told)).toEqual([false, true]);
    expect(waiting()).toEqual([]);
  });

  it('sends a payment again when staff told the kitchen while it was on its way', async () => {
    await keep(payment('k', [{ orderId: 'o12' }], { told: false }));
    let told: boolean | undefined;
    reply = async () => {
      told = await tab.markTold('k');
      return sentBill(1);
    };
    await tab.catchUp();
    expect([told, waiting()]).toEqual([true, ['k']]);
    reply = () => sentBill(1);
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale.told)).toEqual([false, true]);
    expect(waiting()).toEqual([]);
  });

  it('notes when a sale left by the server’s clock, whatever becomes of this device’s own meanwhile', async () => {
    await keep(payment('k', [{ orderId: 'o12' }]));
    reply = () => {
      vi.setSystemTime(new Date('2026-12-30T03:00:00.000Z'));
      return { ...(sentBill(1) as Exclude<Reply, string>), headers: { 'x-server-time': '2026-12-30T06:40:01.000Z' } };
    };
    // The snapshot after it is lost, so the sale is still here.
    let asked = 0;
    menu = () => ((asked += 1) === 1 ? { status: 304, headers: { 'x-server-time': NOW } } : 'lost');
    await tab.catchUp();
    expect(tab.readSales().all).toMatchObject([{ id: 'k', state: { kind: 'sent', sentAt: '2026-12-30T06:40:01.000Z' } }]);
  });

  it('keeps which orders arrived served without a word to the kitchen, until staff have seen them', async () => {
    await keep(order('a'));
    reply = () => sentOrder(47, true);
    menu = () => whole();
    await tab.catchUp();
    expect(tab.readSales().all.map(({ state }) => state.kind === 'sent' && state.untold)).toEqual([[47]]);
    await tab.seenUntold(secret('a'));
    later(20_000);
    await tab.catchUp();
    expect(tab.readSales().all).toEqual([]);
  });

  it('takes a new snapshot along at once while an order we have is still waiting here, and lists it once', async () => {
    await tab.saveSale(order('a'), { tried: true });
    menu = () => whole([listed('a')]);
    reply = () => ({ status: 500 });
    await tab.catchUp();
    const shown = (): unknown => tab.tabsHere(tab.readSnapshot() ?? snapshot(), tab.readSales().all).map(({ title }) => title);
    expect(waiting()).toHaveLength(1);
    expect(shown()).toEqual(['Order 47']);
    later(10 * 60_000);
    reply = () => sentOrder(47);
    await tab.catchUp();
    expect(waiting()).toEqual([]);
    expect(shown()).toEqual(['Order 47']);
  });

  it('takes a sale another tab saves meanwhile along in the same round', async () => {
    const other = await newTab();
    await keep(order('a'));
    let number = 46;
    reply = async () => {
      if (number === 46) await other.saveSale(order('b'));
      return sentOrder((number += 1));
    };
    await tab.catchUp();
    expect(posts.map(({ sale }) => sale.kind === 'order' && sale.secret[0])).toEqual(['a', 'b']);
  });

  it('sends a sale saved as another tab’s round ends within 5 seconds', async () => {
    const other = await newTab();
    let end = (): void => undefined;
    const round = navigator.locks.request('menuontv.counter.send', () => new Promise<void>((done) => (end = done)));
    await other.saveSale(order('b'));
    await other.catchUp();
    expect(posts).toEqual([]);
    expect(other.nextIn(20_000)).toBeLessThanOrEqual(5_000);
    end();
    await round;
    later(other.nextIn(20_000));
    await other.catchUp();
    expect(posts).toHaveLength(1);
  });
});

describe('who made it (MT-118)', () => {
  const beside = (): unknown => posts.map(({ madeById, cancelledById }) => [madeById, cancelledById]);

  it('goes beside each sale, also when someone else is signed in by the time it is sent', async () => {
    keepSnapshot({ personId: 'asha', isOwner: false });
    await keep(order('a'), order('b'), payment('k', [{ secret: secret('a') }]));
    keepSnapshot({ personId: 'ravi' });
    expect(await tab.cancelSale(secret('b'))).toBe(true);
    await keep(order('c'));
    reply = ({ sale }) => (sale.kind === 'order' ? sentOrder(47) : sentBill(1));
    await tab.catchUp();
    expect(beside()).toEqual([['asha', undefined], ['asha', 'ravi'], ['ravi', undefined], ['asha', undefined]]);
  });

  it('stays with a payment that was on its way when its page closed, and goes with it when it is kept', async () => {
    keepSnapshot({ personId: 'asha' });
    void tab.whileNoted(payment('k', [{ orderId: 'o1' }]), () => new Promise(() => undefined), () => true);
    await vi.waitFor(() => expect(localStorage.getItem('menuontv.paying.k')).toContain('asha'));
    keepSnapshot({ personId: 'ravi' });
    expect(tab.saleFromNote('k')).toMatchObject({ madeById: 'asha' });
    // The page is gone, and its lock with it.
    fakeLocks();
    await tab.keepLostPayments();
    expect(tab.readSales().waiting).toMatchObject([{ id: 'k', madeById: 'asha' }]);
  });

  it.each([
    ['nobody is signed in', 401],
    ['whoever is signed in may not sell', 403],
  ])('is nobody once %s, so the next sale isn’t put under the last person', async (_who, status) => {
    keepSnapshot({ personId: 'asha' });
    menu = () => refused(status, 'No.');
    await tab.catchUp();
    expect(tab.readSnapshot()?.personId).toBeUndefined();
    await keep(order('a'));
    expect(tab.readSales().waiting.map(({ madeById }) => madeById)).toEqual([undefined]);
  });

  it('is left out of a sale kept before we noted it, and one that can’t be read costs nobody the sale', async () => {
    await keep(order('a'));
    const [kept] = tab.readSales().waiting;
    localStorage.setItem(`menuontv.sale.${secret('a')}`, JSON.stringify({ ...kept, madeById: { name: 'Asha' } }));
    reply = () => sentOrder(47);
    await tab.catchUp();
    expect(beside()).toEqual([[undefined, undefined]]);
    expect(waiting()).toEqual([]);
  });
});

describe('a discount', () => {
  const discounted = payment('k', [{ orderId: 'o1' }], { discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] });
  const asStaff = (): unknown => posts.map(({ discountByStaff }) => discountByStaff === true);

  it('staff gave waits under what needs a look when an owner signs in, and goes once the owner taps Try again', async () => {
    keepSnapshot({ isOwner: false });
    await keep(discounted);
    reply = ({ discountByStaff }) => (discountByStaff ? refused(409, 'Only an owner can give a discount here.', { kind: 'discount' }) : sentBill(1));
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(tab.readSales().needsLook).toMatchObject([{ id: 'k', takenBy: 'staff' }]);
    // Staff tapping it allows nothing, also when an owner signs in before it goes.
    await tab.trySaleAgain('k');
    menu = () => whole();
    await tab.catchUp();
    expect(tab.readSales().needsLook).toHaveLength(1);
    expect(tab.readSnapshot()?.isOwner).toBe(true);
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(asStaff()).toEqual([true, true, false]);
    expect(waiting()).toEqual([]);
  });

  it('is allowed by someone who isn’t an owner, under their name, and by nobody once it is refused again', async () => {
    keepSnapshot({ isOwner: false, canSortOut: false, personId: 'asha' });
    await keep(discounted);
    reply = () => refused(409, 'No.', { kind: 'discount' });
    await tab.catchUp();
    keepSnapshot({ isOwner: false, canSortOut: true, personId: 'ravi' });
    await tab.trySaleAgain('k');
    await tab.catchUp();
    keepSnapshot({ isOwner: false, canSortOut: false, personId: 'meena' });
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(posts.map(({ madeById, allowedById, discountByStaff }) => [madeById, allowedById, discountByStaff])).toEqual([['asha', undefined, true], ['asha', 'ravi', false], ['asha', undefined, true]]);
  });

  it('isn’t allowed by trying a sale again that was refused for something else', async () => {
    await keep(discounted);
    keepSnapshot({ personId: 'ravi' });
    reply = () => refused(409, 'Order 12 is already paid, bill 31.', { kind: 'paid', orderNumber: 12, billId: 'b31', billNumber: 31 });
    await tab.catchUp();
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(posts.map(({ allowedById }) => allowedById)).toEqual([undefined, undefined]);
  });

  /** Refused once, so it needs a look. */
  const refusedOnce = async (): Promise<void> => {
    keepSnapshot({ isOwner: false, canSortOut: false, personId: 'asha' });
    await keep(discounted);
    reply = () => refused(409, 'No.', { kind: 'discount' });
    await tab.catchUp();
    posts = [];
  };
  const yes = (): unknown => posts.map(({ allowedById, discountByStaff }) => [allowedById, discountByStaff]);

  it('can’t bring its own yes: one written into storage is none', async () => {
    await refusedOnce();
    const key = 'menuontv.sale.k';
    const planted = { ...(JSON.parse(localStorage.getItem(key) ?? '') as object), state: { kind: 'waiting' }, isAllowed: true, allowedById: 'ravi' };
    localStorage.setItem(key, JSON.stringify(planted));
    keepSnapshot({ isOwner: false, canSortOut: true, personId: 'ravi' });
    await tab.catchUp();
    expect(yes()).toEqual([[undefined, true]]);
    expect(tab.readSales().needsLook).toHaveLength(1);
  });

  it('counts a yes only for the sale as it was on screen', async () => {
    await refusedOnce();
    keepSnapshot({ isOwner: false, canSortOut: true, personId: 'ravi' });
    await tab.trySaleAgain('k');
    const key = 'menuontv.sale.k';
    const kept = JSON.parse(localStorage.getItem(key) ?? '') as { sale: object };
    localStorage.setItem(key, JSON.stringify({ ...kept, sale: { ...kept.sale, discount: { kind: 'percent', value: 100, reason: 'Friend' }, payments: [] } }));
    await tab.catchUp();
    expect(yes()).toEqual([[undefined, true]]);
  });

  it('keeps a yes on this page only, so a reload asks again', async () => {
    await refusedOnce();
    keepSnapshot({ isOwner: false, canSortOut: true, personId: 'ravi' });
    await tab.trySaleAgain('k');
    expect(localStorage.getItem('menuontv.sale.k')).not.toMatch(/ravi|llowed/);
    await (await newTab()).catchUp();
    expect(yes()).toEqual([[undefined, true]]);
  });

  it('ends a yes when whoever gave it goes out, also when they come back', async () => {
    await refusedOnce();
    keepSnapshot({ isOwner: false, canSortOut: true, personId: 'ravi' });
    await tab.trySaleAgain('k');
    tab.forgetPerson();
    keepSnapshot({ isOwner: false, canSortOut: true, personId: 'ravi' });
    await tab.catchUp();
    expect(yes()).toEqual([[undefined, true]]);
  });

  it('an owner allowed, but that wasn’t taken then, has to be allowed again', async () => {
    keepSnapshot({ isOwner: false });
    await keep(discounted);
    reply = () => refused(409, 'Only an owner can give a discount here.', { kind: 'discount' });
    await tab.catchUp();
    keepSnapshot();
    await tab.trySaleAgain('k');
    await tab.catchUp();
    keepSnapshot({ isOwner: false });
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(asStaff()).toEqual([true, false, true]);
  });

  it('an owner gave goes by itself, and so does one kept before we noted who took it', async () => {
    await keep(discounted);
    expect(tab.readSales().waiting[0].takenBy).toBe('owner');
    const [kept] = tab.readSales().waiting;
    localStorage.setItem('menuontv.sale.old', JSON.stringify({ ...kept, takenBy: undefined, sale: { ...kept.sale, key: 'old' } }));
    await tab.catchUp();
    expect(asStaff()).toEqual([false, false]);
    expect(waiting()).toEqual([]);
  });
});

describe('signing out', () => {
  const kept = (): string | null => localStorage.getItem('menuontv.counter.snapshot');
  const drafted = { cart: [], service: 'takeaway' as const, tableId: '', pickupName: 'Asha', secret: secret('d') };

  it.each(['the menu', 'a sale'])('keeps the menu but not the unpaid orders or what an owner may do when %s is answered with a 401, until someone signs in', async (which) => {
    keepSnapshot({ unpaid: [listed('a')] });
    await keep(order('b'));
    const signedOut = (): Reply => refused(401, 'Sign in.');
    if (which === 'the menu') menu = signedOut;
    else reply = signedOut;
    await tab.catchUp();
    expect(tab.readSnapshot()).toMatchObject({ restaurantId: 'r1', menu: { categories: [{ id: 'chai' }, { id: 'snacks' }] }, unpaid: [], isOwner: false, canDiscount: false });
    expect(waiting()).toHaveLength(1);
    // The same person again: unchanged for us, but this device has to get all of it.
    const plain = fetch;
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      menu = () => (new Headers(init.headers).get('if-none-match') ? { status: 304, headers: { 'x-server-time': new Date().toISOString() } } : whole([listed('a')], 'v1'));
      return plain(url, init);
    });
    reply = () => sentOrder(48);
    await tab.catchUp();
    expect(tab.readSnapshot()).toMatchObject({ unpaid: [{ orderId: 'o47' }], isOwner: true });
  });

  it.each([
    ['a session that ended', async () => { menu = () => refused(401, 'Sign in.'); await tab.catchUp(); }],
    ['a session that ended while a sale was on its way', async () => { reply = () => refused(401, 'Sign in.'); await tab.catchUp(); }],
    ['signing out by hand', async () => { tab.forgetSnapshot(); later(11_000); menu = () => refused(401, 'Sign in.'); await tab.catchUp(); }],
  ])('%s costs no unsent sale: every kind goes, once, after the next sign-in', async (_how, end) => {
    keepSnapshot({ unpaid: [listed('z')] });
    await keep(order('a'), payment('of-a', [{ secret: secret('a') }]), payment('of-47', [{ orderId: 'o47' }]), order('l'));
    await tab.changeSale(secret('l'), (sale) => ({ ...sale, state: { kind: 'look', message: 'Say why.', refusal: null } }));
    // A page that was closed while its payment was on its way, and a sale only a newer version can read.
    localStorage.setItem('menuontv.paying.noted', JSON.stringify({ restaurantId: 'r1', takenBy: 'owner', sale: payment('noted', [{ orderId: 'o48' }]) }));
    localStorage.setItem('menuontv.sale.newer', '{"restaurantId":"r1","sale":{"kind":"later"}}');
    await end();
    await tab.catchUp();
    const here = Object.keys(localStorage).filter((key) => /^menuontv\.(sale|paying)\./.test(key)).map((key) => key.split('.')[2]).sort();
    expect(here).toEqual([secret('a'), secret('l'), 'newer', 'noted', 'of-47', 'of-a'].sort());

    posts = [];
    menu = () => whole([listed('z')]);
    let number = 46;
    reply = ({ sale }) => (sale.kind === 'order' ? sentOrder((number += 1)) : sentBill(1));
    later(10 * 60_000);
    await tab.catchUp();
    expect(posts.map(({ sale }) => (sale.kind === 'order' ? sale.secret : sale.key)).sort()).toEqual([secret('a'), 'noted', 'of-47', 'of-a'].sort());
    expect(tab.readSales()).toMatchObject({ waiting: [], paying: [], needsLook: [{ id: secret('l') }], unreadable: [{ id: 'newer' }] });
  });

  it('isn’t undone by another tab, whether that asked before or just after', async () => {
    const other = await newTab();
    menu = () => whole();
    const plain = fetch;
    let asked = 0;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const answer = await plain(url, init);
      asked += 1;
      if (asked === 1) tab.forgetSnapshot();
      return answer;
    });
    await other.catchUp();
    expect(kept()).toBeNull();
    await other.catchUp();
    expect([kept(), asked]).toEqual([null, 1]);
    // A device that had no menu yet, too.
    later(11_000);
    asked = 0;
    await other.catchUp();
    expect(kept()).toBeNull();
    later(11_000);
    await other.catchUp();
    expect(kept()).not.toBeNull();
  });

  it('isn’t undone by another tab that keeps the menu at the very same moment', async () => {
    const other = await newTab();
    menu = () => whole();
    const set = Storage.prototype.setItem;
    let isOut = false;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'menuontv.counter.snapshot' && !isOut) {
        isOut = true;
        tab.forgetSnapshot();
      }
      set.call(this, key, value);
    });
    await other.catchUp();
    vi.restoreAllMocks();
    expect(isOut).toBe(true);
    expect(kept()).toBeNull();
  });

  it('takes the half-taken order along, in every tab, and leaves the sales', async () => {
    await keep(order('a'));
    tab.saveDraft(drafted);
    const inOtherTab = sessionStorage.getItem('menuontv.counter.draft') ?? '';
    later(1_000);
    tab.forgetSnapshot();
    expect(sessionStorage.length).toBe(0);
    sessionStorage.setItem('menuontv.counter.draft', inOtherTab);
    expect(tab.readDraft()).toBeNull();
    later(1_000);
    tab.saveDraft(drafted);
    expect(tab.readDraft()).toEqual({ ...drafted, maybeSent: false });
    keepSnapshot();
    expect(waiting()).toEqual([secret('a')]);
  });
});

describe('the clock and the snapshot', () => {
  it('learns the time before it sends, so a clock put right by itself doesn’t move a sale', async () => {
    keepSnapshot({}, -3 * 60 * 60_000);
    vi.setSystemTime(new Date('2026-12-30T09:40:00.000Z'));
    expect(tab.counterNow().toISOString()).toBe(NOW);
    await keep(order('a', { at: tab.counterNow().toISOString() }));
    vi.setSystemTime(new Date('2026-12-30T06:50:00.000Z'));
    await tab.catchUp();
    expect(Date.parse(posts[0].sentAt) - Date.parse(posts[0].sale.at)).toBe(10 * 60_000);
  });

  it('asks for a copy it can’t read as a whole, and doesn’t bring the menu back after signing out', async () => {
    const tags: (string | null)[] = [];
    const plain = fetch;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (url !== '/order-sw.js') tags.push(new Headers(init.headers).get('if-none-match'));
      const answer = await plain(url, init);
      if (tags.length === 3) tab.forgetSnapshot();
      return answer;
    });
    menu = () => whole();
    await tab.catchUp();
    localStorage.setItem('menuontv.counter.snapshot', '{"etag":"\\"v1\\"","snapshot":{"menu":"old"}}');
    await tab.catchUp();
    expect(tags).toEqual(['"v1"', null]);
    await tab.catchUp();
    await tab.catchUp();
    expect(localStorage.getItem('menuontv.counter.snapshot')).toBeNull();
    expect(tags).toHaveLength(3);
  });

  it('forgets a guest’s note 23 hours after the order was placed, also from the storage and in a cut', async () => {
    const note = { awaitingPayment: true, lines: [{ name: 'Samosa', size: '', quantity: 1, paise: 12_000, note: 'No nuts' }] };
    // The device’s clock is 3 hours behind ours.
    keepSnapshot({ unpaid: [listed('a', { ...note, placedAt: '2026-12-29T10:41:00.000Z' }), listed('b', { ...note, orderId: 'o48', placedAt: '2026-12-29T10:45:00.000Z' })] }, 3 * 60 * 60_000);
    hasLine = false;
    const notes = (): unknown => tab.readSnapshot()?.unpaid.map(({ lines }) => lines[0].note);
    expect(notes()).toEqual(['No nuts', 'No nuts']);
    later(2 * 60_000);
    expect(notes()).toEqual([undefined, 'No nuts']);
    await tab.catchUp();
    expect(localStorage.getItem('menuontv.counter.snapshot')?.split('No nuts')).toHaveLength(2);
    later(10 * 60_000);
    await tab.catchUp();
    expect(localStorage.getItem('menuontv.counter.snapshot')).not.toContain('No nuts');
    expect(tab.readSnapshot()?.unpaid).toHaveLength(2);
  });

  it('asks for nothing while there is no internet, and waits a moment when it is back', async () => {
    hasLine = false;
    await keep(order('a'));
    await tab.catchUp();
    expect(tab.hasInternet()).toBe(false);
    hasLine = true;
    vi.spyOn(Math, 'random').mockReturnValue(0.01);
    later(60_000);
    await tab.catchUp();
    expect(tab.hasInternet()).toBe(true);
    expect(waiting()).toEqual([]);
  });
});
