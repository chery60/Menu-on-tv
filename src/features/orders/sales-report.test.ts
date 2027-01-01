import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { BillLine, PayMethod } from './bill';
import { loadBills, takePayment } from './billing';
import { placeCounterOrder } from './counter';
import { offlineSaleSchema } from './offline-contract';
import { recordSale } from './offline-sales';
import type { MovedPayment, SalesRead, SoldBill } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { salesFile } from './sales-file';
import { addUp, loadSales, readAsked } from './sales-report';
import type { SalesPeriod, SalesReport } from './sales-report-contract';
import { generateToken } from '@/features/screens/tokens';
import { cart, dishes, editMenu, openCafe, placed, setClock, START, tap, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined) }),
}));
const { GET } = await import('@/app/studio/sales/file/route');

const ZONE = 'Asia/Kolkata';
/** A time in Bengaluru. */
const ist = (at: string): Date => new Date(`${at}:00+05:30`);
const sum = (rows: readonly { readonly paise?: number; readonly billedPaise?: number }[]): number => rows.reduce((total, row) => total + (row.paise ?? row.billedPaise ?? 0), 0);

/** What must hold for every report (PRD checks 1 and 2). */
function addsUp(report: SalesReport): void {
  const { byMethod, refundedPaise, keptPaise } = report.takings;
  expect(report.dishesPaise - report.discountPaise).toBe(report.billedPaise);
  expect(report.billedPaise - refundedPaise).toBe(keptPaise);
  expect(byMethod.cash + byMethod.upi + byMethod.card).toBe(keptPaise);
  expect([sum(report.dishes), sum(report.categories)]).toEqual([report.dishesPaise, report.dishesPaise]);
  expect([sum(report.hours), sum(report.days), sum(report.places)]).toEqual([report.billedPaise, report.billedPaise, report.billedPaise]);
  expect(report.days.reduce((total, day) => total + day.refundedPaise, 0)).toBe(refundedPaise);
}

describe('the period asked for', () => {
  const now = ist('2026-12-30T15:00'); // a Wednesday
  const asked = (by: unknown, on: unknown) => readAsked({ by, on }, now, ZONE);

  it('is a day, a week from Monday or a calendar month, with the days before and after it', () => {
    expect(asked('day', '2026-12-29')).toEqual({ by: 'day', on: '2026-12-29', today: '2026-12-30', from: '2026-12-29', to: '2026-12-29', isUnfinished: false, previous: '2026-12-28', next: '2026-12-30' });
    expect(asked('week', '2026-12-27')).toMatchObject({ from: '2026-12-21', to: '2026-12-27', isUnfinished: false, previous: '2026-12-20', next: '2026-12-28' });
    expect(asked('week', '2026-12-28')).toMatchObject({ from: '2026-12-28', to: '2027-01-03', isUnfinished: true, next: null });
    expect(asked('month', '2024-02-10')).toMatchObject({ from: '2024-02-01', to: '2024-02-29', previous: '2024-01-31', next: '2024-03-01' });
    expect(asked('month', '2026-12-01')).toMatchObject({ from: '2026-12-01', to: '2026-12-31', isUnfinished: true, next: null });
  });

  it('is today when the address makes no sense, and yesterday’s day until 4 am', () => {
    for (const on of [null, undefined, '', '2026-02-31', '2027-01-01', '0000-01-01', ['2026-12-01'], 'x']) expect(asked(undefined, on)).toMatchObject({ by: 'day', on: '2026-12-30' });
    expect(asked('year', '2026-12-29')).toMatchObject({ by: 'day', on: '2026-12-29' });
    expect(readAsked({ by: 'day', on: null }, ist('2026-12-30T03:59'), ZONE).on).toBe('2026-12-29');
  });
});

describe('sales added up', () => {
  let ids = 0;
  const line = (itemId: string, paise: number, change: Partial<BillLine> = {}): BillLine => ({ itemId, categoryId: 'mains', categoryName: 'Mains', name: itemId, size: '', quantity: 1, paise, ...change });
  const bill = (at: string, lines: readonly BillLine[], change: Partial<SoldBill> = {}): SoldBill => {
    const subtotalPaise = lines.reduce((total, entry) => total + entry.paise * entry.quantity, 0);
    const createdAt = ist(at).toISOString();
    return { id: `bill-${(ids += 1)}`, number: ids, businessDay: readAsked({ by: 'day', on: null }, ist(at), ZONE).today, createdAt, table: null, orderNumbers: [ids], lines: [...lines], subtotalPaise, discount: null, totalPaise: subtotalPaise, ...change } as SoldBill;
  };
  const paid = (of: SoldBill, change: Partial<MovedPayment> = {}): MovedPayment => ({ billId: of.id, kind: 'payment', method: 'cash', paise: of.totalPaise, businessDay: of.businessDay, at: of.createdAt, ...change });
  const read = (bills: readonly SoldBill[], change: Partial<SalesRead> = {}): SalesRead => ({ bills, payments: bills.map((entry) => paid(entry)), firstDay: '2020-01-01', ...change });
  const report = (of: SalesRead, by: SalesPeriod, now: string, on: string | null = null): SalesReport => {
    const period = readAsked({ by, on }, ist(now), ZONE);
    const result = addUp({ ...of, bills: of.bills.filter((entry) => entry.businessDay >= period.from && entry.businessDay <= period.to) }, period, ist(now), ZONE);
    addsUp(result);
    return result;
  };

  it('takes discounts off dishes sold', () => {
    const discounted = bill('2026-12-30T13:00', [line('dosa', 25_000, { quantity: 2 })], { discount: { percent: 10, paise: 5_000, reason: '' } as SoldBill['discount'], totalPaise: 45_000 });
    const free = bill('2026-12-30T14:00', [line('chai', 3_000)], { discount: { percent: 100, paise: 3_000, reason: '' } as SoldBill['discount'], totalPaise: 0 });
    expect(report(read([discounted], {}), 'day', '2026-12-30T15:00')).toMatchObject({ dishesPaise: 50_000, discountPaise: 5_000, billedPaise: 45_000, averageBillPaise: 45_000 });
    expect(report(read([discounted, free], { payments: [paid(discounted)] }), 'day', '2026-12-30T15:00')).toMatchObject({ billCount: 2, billedPaise: 45_000, averageBillPaise: 22_500 });
  });

  it('compares an unfinished period up to the same point of the one before', () => {
    const early = bill('2026-12-23T14:00', [line('dosa', 40_000)]);
    const evening = bill('2026-12-23T18:00', [line('dosa', 90_000)]);
    const today = bill('2026-12-30T13:00', [line('dosa', 50_000)]);
    const all = read([early, evening, today]);
    expect(report(all, 'week', '2026-12-30T15:00').comparison).toEqual({ kind: 'more', byPaise: 10_000, percent: 25, keptThenPaise: 40_000, from: '2026-12-21', to: '2026-12-27', isSoFar: true });
    expect(report(all, 'day', '2026-12-30T15:00').comparison).toMatchObject({ kind: 'more', keptThenPaise: 40_000, from: '2026-12-23', to: '2026-12-23', isSoFar: true });
    // The day after, both are over.
    expect(report(all, 'day', '2026-12-31T15:00', '2026-12-30').comparison).toMatchObject({ kind: 'less', byPaise: 80_000, percent: 62, keptThenPaise: 130_000, isSoFar: false });
    // After midnight it is still the same ordering day.
    expect(report(all, 'day', '2026-12-31T01:00').comparison).toMatchObject({ keptThenPaise: 130_000, isSoFar: true });
  });

  it('compares a month up to the same date, or with all of one that is too short to have it', () => {
    const february = [bill('2027-02-10T13:00', [line('dosa', 10_000)]), bill('2027-02-28T20:00', [line('dosa', 20_000)])];
    const march = bill('2027-03-02T13:00', [line('dosa', 30_000)]);
    expect(report(read([...february, march]), 'month', '2027-03-31T10:00').comparison).toMatchObject({ kind: 'same', byPaise: 0, percent: 0, keptThenPaise: 30_000, from: '2027-02-01', to: '2027-02-28', isSoFar: false });
    expect(report(read([...february, march]), 'month', '2027-03-28T10:00').comparison).toMatchObject({ keptThenPaise: 10_000, isSoFar: true });
  });

  it('compares nothing before the restaurant’s first bill, and gives no percentage of nothing or less', () => {
    const today = bill('2026-12-30T13:00', [line('dosa', 50_000)]);
    const comparison = (change: Partial<SalesRead>, by: SalesPeriod = 'week') => report(read([today], change), by, '2026-12-30T15:00').comparison;
    expect(comparison({ firstDay: null })).toEqual({ kind: 'none' });
    expect(comparison({ firstDay: '2026-12-22' })).toEqual({ kind: 'none' });
    expect(comparison({ firstDay: '2026-12-21' })).toMatchObject({ kind: 'more', byPaise: 50_000, percent: null });
    const givenBack = paid(today, { kind: 'refund', paise: 1_000, businessDay: '2026-12-22', at: ist('2026-12-22T13:00').toISOString() });
    expect(comparison({ payments: [givenBack, paid(today)] })).toMatchObject({ byPaise: 51_000, percent: null, keptThenPaise: -1_000 });
    const lastWeek = paid(today, { businessDay: '2026-12-22', at: ist('2026-12-22T13:00').toISOString() });
    const allBack = paid(today, { kind: 'refund' });
    const givenBackToday = paid(today, { kind: 'refund', paise: 1_000 });
    expect(comparison({ payments: [lastWeek, paid(today), allBack] })).toMatchObject({ kind: 'less', byPaise: 50_000, percent: null, keptThenPaise: 50_000 });
    expect(comparison({ payments: [lastWeek, paid(today), allBack, givenBackToday] })).toMatchObject({ kind: 'less', byPaise: 51_000, percent: null });
  });

  it('gives a renamed dish one row, under its latest name, with its sizes', () => {
    const bills = [bill('2026-12-30T14:00', [line('thali', 15_000, { name: 'Royal thali', size: 'Full' })]), bill('2026-12-29T13:00', [line('thali', 9_000, { name: 'Thali', size: 'Half', quantity: 2 }), line('chai', 3_000)])];
    expect(report(read(bills), 'week', '2026-12-30T15:00').dishes).toMatchObject([
      { name: 'Royal thali', quantity: 3, paise: 33_000, sizes: [{ size: 'Half', quantity: 2, paise: 18_000 }, { size: 'Full', quantity: 1, paise: 15_000 }] },
      { name: 'chai', quantity: 1, paise: 3_000, sizes: [] },
    ]);
  });

  it('counts a bill from before slice 1 in every total, with no category or place', () => {
    const old = (name: string, paise: number): BillLine => ({ name, size: '', quantity: 1, paise });
    const bills = [
      bill('2026-12-29T13:00', [old('Chai', 3_000), old('Vada', 4_000), old('Lassi', 7_000)]),
      bill('2026-12-30T13:00', [line('chai', 3_000, { name: 'Chai' }), line('lassi-1', 7_000, { name: 'Lassi' }), line('lassi-2', 6_000, { name: 'Lassi' }), line('gone', 1_000, { categoryName: undefined, categoryId: 'gone' })], { orders: [{ number: 1, source: 'counter', placedAt: ist('2026-12-30T13:00').toISOString(), paidPaise: 17_000 }] }),
    ];
    const week = report(read(bills), 'week', '2026-12-30T15:00');
    // An old Lassi could be either of two dishes, so it is in neither.
    expect(week.dishes.map(({ name, quantity }) => `${quantity} ${name}`).sort()).toEqual(['1 Lassi', '1 Lassi', '1 Lassi', '1 Vada', '1 gone', '2 Chai']);
    expect(week.dishes.every((dish, index, all) => all.findIndex((other) => other.key === dish.key) === index)).toBe(true);
    expect(week.categories).toMatchObject([{ name: 'Mains', paise: 16_000 }, { name: null, quantity: 4, paise: 15_000 }]);
    expect(week.places).toEqual([{ source: 'counter', billedPaise: 17_000 }, { source: null, billedPaise: 14_000 }]);
  });

  it('puts the hours after midnight last, with the quiet ones between', () => {
    const bills = [bill('2026-12-31T01:10', [line('dosa', 1_000)]), bill('2026-12-30T22:59', [line('dosa', 2_000)])];
    expect(report(read(bills), 'day', '2026-12-31T02:00').hours).toEqual([
      { hour: 22, billedPaise: 2_000, billCount: 1 },
      { hour: 23, billedPaise: 0, billCount: 0 },
      { hour: 0, billedPaise: 0, billCount: 0 },
      { hour: 1, billedPaise: 1_000, billCount: 1 },
    ]);
  });

  it('says nothing was sold, with every day there', () => {
    const empty = report(read([]), 'week', '2026-12-30T15:00');
    expect(empty).toMatchObject({ billCount: 0, averageBillPaise: null, dishes: [], categories: [], hours: [], places: [], comparison: { kind: 'same', percent: null } });
    expect(empty.days.map((day) => day.day)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
  });
});

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('sales, on %s', (store) => {
  let cafe: Cafe;
  const now = (): Date => new Date();
  const access = (change: object = {}) => ({ restaurant: cafe.restaurant, role: 'owner', ...change }) as Parameters<typeof loadSales>[0];
  const sales = async (by: SalesPeriod, on: string | null = null): Promise<SalesReport> => {
    const report = await loadSales(access(), { by, on }, now());
    if (!report) throw new Error('Expected a report.');
    addsUp(report);
    return report;
  };
  const order = (lines: string, change: object = { service: 'takeaway' }) => placeCounterOrder(cafe.restaurant, cart(dishes(...lines.split(', ')), change), now());
  const pay = (orders: readonly { readonly id: string; readonly totalPaise: number }[], ways?: Partial<Record<PayMethod, number>>, change: object = {}) => {
    const seenTotalPaise = orders.reduce((total, entry) => total + entry.totalPaise, 0);
    const payments = Object.entries(ways ?? { cash: seenTotalPaise }).map(([method, paise]) => ({ method: method as PayMethod, paise }));
    return takePayment(cafe.restaurant, { key: generateToken(), orderIds: orders.map((entry) => entry.id), leftOutIds: [], seenTotalPaise, discount: null, payments, ...change }, true, now());
  };
  const cancel = ({ id }: { readonly id: string }) => tap(cafe.kitchen, { type: 'cancel', orderId: id, reason: 'Never made' });
  const file = async (search: string): Promise<Response> => GET(new Request(`http://localhost:3000/studio/sales/file${search}`));
  /** Its rows, without a quoted cell's commas or line ends: the tests' dishes have neither. */
  const rows = async (search: string): Promise<readonly (readonly string[])[]> => (await (await file(search)).text()).trim().split('\r\n').map((row) => row.split(',').map((cell) => cell.replace(/^"|"$/g, '').replaceAll('""', '"')));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
    session.token = cafe.token;
  });
  afterEach(async () => {
    session.token = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('agree with Bills, day by day and over the week, with money given back on a later day', async () => {
    setClock('2026-12-28T08:00:00Z');
    const monday = await order('biryani, 2 chai');
    await pay([monday], { cash: 11_000, upi: 20_000 });
    await cancel(monday);
    setClock('2026-12-29T08:00:00Z');
    expect((await tap(cafe.kitchen, { type: 'refunded', orderId: monday.id, amountPaise: monday.totalPaise, method: 'upi' })).status).toBe(200);
    setClock('2026-12-30T08:00:00Z');
    const wednesday = await order('dosa');
    await pay([wednesday], { card: 12_000 });

    const week = await sales('week');
    expect(week).toMatchObject({ billedPaise: 43_000, takings: { refundedPaise: 31_000, keptPaise: 12_000 }, billCount: 2 });
    expect(week.days).toMatchObject([{ day: '2026-12-28', billedPaise: 31_000, refundedPaise: 0 }, { day: '2026-12-29', billedPaise: 0, refundedPaise: 31_000, billCount: 0 }, { day: '2026-12-30', billedPaise: 12_000 }]);
    const days = await Promise.all(week.days.map(async ({ day }) => [(await sales('day', day)).takings, (await loadBills(cafe.restaurant, day, now())).takings] as const));
    for (const [ours, bills] of days) expect(ours).toEqual(bills);
    expect(days.reduce((total, [ours]) => total + ours.keptPaise, 0)).toBe(week.takings.keptPaise);

    // The refund's bill is from before the day it is asked for, and its row still says which bill it was.
    const [, refund, ...more] = await rows('?by=day&on=2026-12-29');
    expect(more).toEqual([]);
    expect(refund).toEqual(['2026-12-29', '2026-12-29 13:30', '1', 'Refund', '', String(monday.number), '', '', '', '', '0', '-310', '0', '']);
  });

  it('share a table’s bill between the places its orders came from', async () => {
    const guest = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    const [scanned] = await getOrdersRepository().open(cafe.id, now());
    expect(scanned.number).toBe(guest.number);
    const counter = await order('2 chai', { service: 'dine-in', tableId: cafe.tables[0].id });
    await pay([scanned, counter]);
    expect((await sales('day')).places).toEqual([{ source: 'table', billedPaise: 12_000 }, { source: 'counter', billedPaise: 6_000 }]);
  });

  it('count one taken without internet on the day it was taken, and say it came late', async () => {
    const at = '2026-12-28T12:00:00.000Z';
    const line = { itemId: 'chai', categoryId: 'drinks', categoryName: 'Drinks', name: 'Chai', nameHi: '', diet: 'veg', size: '', paise: 3_000, quantity: 1, note: '' };
    const secret = generateToken();
    const send = (sale: object) => recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(sale), sentAt: now().toISOString() }, true, now());
    await send({ kind: 'order', secret, ref: 'KTP-1', at, service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: 3_000, told: true });
    await send({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at, orders: [{ secret }], seenTotalPaise: 3_000, discount: null, payments: [{ method: 'upi', paise: 3_000 }], told: true });
    expect(await sales('day')).toMatchObject({ billCount: 0, lateBills: 0 });
    const week = await sales('week');
    expect(week).toMatchObject({ billedPaise: 3_000, lateBills: 1, days: [{ day: '2026-12-28', lateBills: 1, billedPaise: 3_000 }, { lateBills: 0 }] });
    expect((await rows('?by=day&on=2026-12-28'))[1]).toEqual(['2026-12-28', '2026-12-28 17:30', '1', 'Bill', '', expect.any(String), '1 × Chai', '30', '0', '30', '0', '30', '0', 'KTP-2']);
  });

  it('are the owner’s own: not staff’s, and not another restaurant’s', async () => {
    await pay([await order('dosa')]);
    expect(await loadSales(access({ role: 'staff' }), { by: 'day', on: null }, now())).toBeNull();
    const other = await openCafe();
    expect(await loadSales(access({ restaurant: other.restaurant }), { by: 'day', on: null }, now())).toMatchObject({ billCount: 0, takings: { keptPaise: 0 }, comparison: { kind: 'none' } });
    session.token = other.token;
    expect(await rows('')).toHaveLength(1);
    session.token = null;
    expect((await file('')).status).toBe(401);
  });

  it('download as a CSV that adds up to the page, runs nothing and names no guest', async () => {
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'chai' ? { ...item, name: 'मसाला "चाय"' } : item)) })) }));
    const taken = await order('chai: no sugar', { service: 'takeaway', pickupName: 'Asha' });
    await pay([taken], { upi: 2_700 }, { discount: { kind: 'percent', value: 10, reason: 'Friend of the owner' } });
    const paid = await order('dosa');
    await pay([paid], { cash: 2_050, card: 9_950 });

    const response = await file('?by=month');
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="sales-month-2026-12-01.csv"');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    for (const hidden of ['Asha', 'no sugar', 'Friend']) expect(text).not.toContain(hidden);

    const { takings, billCount } = await sales('month');
    const [, ...data] = await rows('?by=month');
    const column = (index: number): number => data.reduce((total, row) => total + Math.round(Number(row[index]) * 100), 0);
    expect([column(10), column(11), column(12)]).toEqual([takings.byMethod.cash, takings.byMethod.upi, takings.byMethod.card]);
    expect(data.filter((row) => row[3] === 'Bill')).toHaveLength(billCount);
  });

  it('stay whole once the month’s orders are deleted, with the slip a bill’s order alone kept until then', async () => {
    const paid = await order('dosa');
    await pay([paid]);
    await getOrdersRepository().change(cafe.id, [paid.id], (current) => ({ ...current, payment: current.payment && { ...current.payment, slip: 'KTP-9' } }), now());
    await cancel(paid);
    setClock('2027-01-20T08:00:00Z');
    await tap(cafe.kitchen, { type: 'refunded', orderId: paid.id, amountPaise: paid.totalPaise, method: 'cash' });
    // The bill is older than the range and the 8 days before it.
    expect((await rows('?by=day&on=2027-01-20'))[1].at(-1)).toBe('KTP-9');
    const december = await sales('month', '2026-12-29');
    setClock('2027-02-20T08:00:00Z');
    await getOrdersRepository().sweep(now());
    expect(await getOrdersRepository().finished(cafe.id, new Date(0), ['completed', 'closed'], null, now())).toEqual([]);
    expect(await sales('month', '2026-12-29')).toEqual({ ...december, today: '2027-02-20' });
    // Straight from the reader: the owner's session is over by then.
    expect((await salesFile(cafe.restaurant, { by: 'month', on: '2026-12-29' }, now())).content).toContain('"1 × Masala dosa",120,0,120,120,0,0,');
  });

  it('download with the day a bill counts on beside when it was really paid', async () => {
    setClock('2026-12-31T19:40:00Z'); // 1:10 am on 1 January in Bengaluru
    await pay([await order('dosa')]);
    const [head, row] = await rows('');
    expect([head.slice(0, 2), row.slice(0, 2)]).toEqual([['Day', 'Paid at'], ['2026-12-31', '2027-01-01 01:10']]);
  });

  it('keep a name that looks like a formula as text', async () => {
    const at = now().toISOString();
    const line = { itemId: 'x', categoryId: 'mains', name: '=1+1', nameHi: '', diet: 'veg', size: '', paise: 3_000, quantity: 1, note: '' };
    const secret = generateToken();
    const send = (sale: object) => recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(sale), sentAt: at }, true, now());
    await send({ kind: 'order', secret, ref: 'KTP-1', at, service: 'dine-in', table: { id: cafe.tables[0].id, name: '@Home' }, pickupName: '', lines: [line], totalPaise: 3_000, told: true });
    await send({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at, orders: [{ secret }], seenTotalPaise: 3_000, discount: null, payments: [{ method: 'cash', paise: 3_000 }], told: true });
    const [, row] = await rows('');
    expect(row[4]).toBe("'@Home");
    expect(row[6]).toBe('1 × =1+1');
  });

  it.each(['=1+1', '+1', '-1', '@Home', '\t1', '  =1+1', ' \u00A0+1', '＝1+1', '＋1', '－1', ' ＠Home'])('write a table called %j as text a spreadsheet doesn’t run', async (name) => {
    const taken = await order('chai', { service: 'dine-in', tableId: cafe.tables[0].id });
    await getOrdersRepository().change(cafe.id, [taken.id], (current) => ({ ...current, table: current.table && { ...current.table, name } }), now());
    await pay([taken]);
    expect((await rows(''))[1][4]).toBe(`'${name}`);
  });

  it('refuse staff the file', async () => {
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+9197${cafe.phone.slice(-8)}` } as const;
    await accounts.addPerson(cafe.id, phone, 'staff', now());
    const started = await accounts.startSignIn(phone, now());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, now());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    const response = await file('');
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ success: false, error: 'Only an owner can do that. Ask the restaurant’s owner.' });
  });
});
