import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateToken } from '@/features/screens/tokens';
import { loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { getOrdersRepository } from './orders-store';
import type { SalesReport } from './sales-report-contract';
import { loadSales } from './sales-report';
import type { OrderingActions } from './setup-contract';
import { accessOf, at, Books, DISHES } from './verify-books';
import { cart, dishes, openCafe, PRICES, setClock, START, type Cafe } from './verify-harness';
import { breakStorage, closeStorage, openStorage, startPostgres, stopPostgres, storedBills, storedOrders, STORES } from './verify-storage';

/**
 * QA's checks of the sums on Sales (MT-117, slice 2), from the PRD's "How we'll know it works": the numbers in brackets are
 * its lines. Every figure is worked out by hand from the bills written here, never with the app's own sums. ADR-015: bills
 * are the one source, so the orders behind them needn't be there.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const { POST } = await import('@/app/api/studio/offline/route');
const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const { dosa, half, full, biryani, chai, lassi } = DISHES;
/** Rupees, as the PRD writes them. */
const rs = (paise: number): number => paise / 100;
const sum = (amounts: readonly number[]): number => amounts.reduce((total, amount) => total + amount, 0);

describe.each(STORES)('Sales, on %s', (store) => {
  let cafe: Cafe;
  let books: Books;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    books = new Books(cafe.restaurant);
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const sales = async (by: unknown, on: unknown, now: string): Promise<SalesReport> => {
    const report = await loadSales(accessOf(cafe.restaurant), { by, on } as Parameters<typeof loadSales>[1], new Date(at(now)));
    if (!report) throw new Error('An owner was refused.');
    return report;
  };
  /** What must hold for any report, whatever is in it. */
  const addsUp = (report: SalesReport): void => {
    const { takings } = report;
    expect(report.dishesPaise - report.discountPaise).toBe(report.billedPaise);
    expect(report.billedPaise - takings.refundedPaise).toBe(takings.keptPaise);
    expect(takings.byMethod.cash + takings.byMethod.upi + takings.byMethod.card).toBe(takings.keptPaise);
    expect(sum(report.dishes.map(({ paise }) => paise))).toBe(report.dishesPaise);
    expect(sum(report.categories.map(({ paise }) => paise))).toBe(report.dishesPaise);
    for (const { sizes, paise, quantity } of report.dishes) if (sizes.length > 0) expect([sum(sizes.map((size) => size.paise)), sum(sizes.map((size) => size.quantity))]).toEqual([paise, quantity]);
    for (const parts of [report.hours, report.days, report.places]) expect(sum(parts.map(({ billedPaise }) => billedPaise))).toBe(report.billedPaise);
    expect(sum(report.hours.map(({ billCount }) => billCount))).toBe(report.billCount);
    expect(sum(report.days.map(({ billCount }) => billCount))).toBe(report.billCount);
    expect(sum(report.days.map(({ refundedPaise }) => refundedPaise))).toBe(takings.refundedPaise);
  };
  const figures = (report: SalesReport): readonly number[] => [report.dishesPaise, report.discountPaise, report.billedPaise, report.takings.refundedPaise, report.takings.keptPaise].map(rs);

  /** The week of Monday 28 December, with a bit of everything. */
  const aWeek = async (): Promise<void> => {
    const first = await books.sell({ when: '2026-12-28 13:10', sold: [{ ...dosa, quantity: 2 }, half], paid: { cash: 330 }, from: 'table', table: 'Table 1' });
    const second = await books.sell({ when: '2026-12-28 20:30', sold: [biryani, { ...chai, quantity: 2 }], off: 31, paid: { upi: 279 }, from: 'reception' });
    await books.giveBack(first, '2026-12-29 12:00', 'cash', 100);
    await books.sell({ when: '2026-12-30 13:50', sold: [{ ...chai, quantity: 3 }], paid: { card: 90 }, from: 'kiosk' });
    await books.sell({ when: '2026-12-30 14:05', sold: [full, half], paid: { cash: 100, upi: 140 } });
    await books.sell({ when: '2027-01-01 01:00', sold: [dosa], paid: { cash: 120 } });
    await books.sell({ when: '2027-01-01 19:00', sold: [{ ...lassi, quantity: 2 }], paid: { upi: 100 }, from: 'table', table: 'Table 2' });
    await books.sell({ when: '2027-01-02 16:00', sold: [chai], off: 30, paid: {} });
    await books.sell({ when: '2027-01-03 12:00', sold: [biryani], paid: { cash: 250 }, from: 'table', table: 'Table 1' });
    await books.giveBack(second, '2027-01-03 21:00', 'upi', 50);
  };

  describe('what adds up (1, 2)', () => {
    it('the week: ₹1,470 of dishes less ₹61 is ₹1,409 billed, less ₹150 given back is ₹1,259 kept', async () => {
      await aWeek();
      const report = await sales('week', '2026-12-30', '2027-01-04 10:00');
      addsUp(report);
      expect(report).toMatchObject({ by: 'week', on: '2026-12-30', from: '2026-12-28', to: '2027-01-03', isUnfinished: false, billCount: 8, lateBills: 0 });
      expect(figures(report)).toEqual([1470, 61, 1409, 150, 1259]);
      expect(report.takings.byMethod).toEqual({ cash: 70_000, upi: 46_900, card: 9_000 });
      // ₹1,409 over 8 bills is ₹176.125.
      expect(Math.abs((report.averageBillPaise ?? 0) - 17_612.5)).toBeLessThanOrEqual(0.5);
      expect(report.dishes.map(({ name, quantity, paise }) => [name, quantity, rs(paise)])).toEqual([['Biryani', 2, 500], ['Masala dosa', 3, 360], ['Thali', 3, 330], ['Chai', 6, 180], ['Lassi', 2, 100]]);
      expect(report.dishes.map(({ sizes }) => sizes.map(({ size, quantity, paise }) => [size, quantity, rs(paise)]))).toEqual([[], [], [['Half', 2, 180], ['Full', 1, 150]], [], []]);
      expect(report.categories.map(({ name, quantity, paise }) => [name, quantity, rs(paise)])).toEqual([['Mains', 6, 690], ['Rice', 2, 500], ['Drinks', 8, 280]]);
      expect(report.places.map(({ source, billedPaise }) => [source, rs(billedPaise)])).toEqual([['table', 680], ['counter', 360], ['reception', 279], ['kiosk', 90]]);
    });

    it('the week’s days: a refund on a day without sales, ₹0 for one with a free bill, and 1 am on Friday in Thursday (4, 10, 11)', async () => {
      await aWeek();
      const { days } = await sales('week', '2027-01-03', '2027-01-04 10:00');
      expect(days.map(({ day, billedPaise, refundedPaise, billCount }) => [day, rs(billedPaise), rs(refundedPaise), billCount])).toEqual([
        ['2026-12-28', 609, 0, 2],
        ['2026-12-29', 0, 100, 0],
        ['2026-12-30', 330, 0, 2],
        ['2026-12-31', 120, 0, 1],
        ['2027-01-01', 100, 0, 1],
        ['2027-01-02', 0, 0, 1],
        ['2027-01-03', 250, 50, 1],
      ]);
    });

    it('the week’s hours run from the first with a bill to the last in the ordering day, with quiet ones between', async () => {
      await aWeek();
      const { hours } = await sales('week', '2026-12-28', '2027-01-04 10:00');
      expect(hours.map(({ hour, billedPaise, billCount }) => [hour, rs(billedPaise), billCount])).toEqual([
        [12, 250, 1], [13, 420, 2], [14, 240, 1], [15, 0, 0], [16, 0, 1], [17, 0, 0], [18, 0, 0], [19, 100, 1], [20, 279, 1], [21, 0, 0], [22, 0, 0], [23, 0, 0], [0, 0, 0], [1, 120, 1],
      ]);
    });

    it('the week’s kept equals its seven days on Bills, and each day’s page equals Bills for that day', async () => {
      await aWeek();
      const now = new Date(at('2027-01-04 10:00'));
      const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'];
      const onBills = await Promise.all(days.map(async (day) => (await loadBills(cafe.restaurant, day, now)).takings));
      expect(onBills.map(({ keptPaise }) => rs(keptPaise))).toEqual([609, -100, 330, 120, 100, 0, 200]);
      expect((await sales('week', days[2], '2027-01-04 10:00')).takings.keptPaise).toBe(sum(onBills.map(({ keptPaise }) => keptPaise)));
      for (const [index, day] of days.entries()) {
        const report = await sales('day', day, '2027-01-04 10:00');
        addsUp(report);
        expect(report.takings).toEqual(onBills[index]);
      }
    });

    it('a day: ₹640 of dishes less ₹31 is ₹609', async () => {
      await aWeek();
      const report = await sales('day', '2026-12-28', '2027-01-04 10:00');
      expect(figures(report)).toEqual([640, 31, 609, 0, 609]);
      expect(report).toMatchObject({ from: '2026-12-28', to: '2026-12-28', previous: '2026-12-27', next: '2026-12-29', billCount: 2, averageBillPaise: 30_450 });
    });

    it('a month: December has ₹1,090 of dishes and keeps ₹959, with 31 days, and January only its days so far', async () => {
      await aWeek();
      const december = await sales('month', '2026-12-15', '2027-01-04 10:00');
      addsUp(december);
      expect(figures(december)).toEqual([1090, 31, 1059, 100, 959]);
      expect(december.days).toHaveLength(31);
      expect(december).toMatchObject({ from: '2026-12-01', to: '2026-12-31', isUnfinished: false });
      const january = await sales('month', '2027-01-04', '2027-01-04 10:00');
      addsUp(january);
      expect(figures(january)).toEqual([380, 30, 350, 50, 300]);
      expect(january.days.map(({ day }) => day)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']);
      expect(january).toMatchObject({ from: '2027-01-01', to: '2027-01-31', isUnfinished: true, next: null });
    });

    it('₹500 with 10% off is ₹500 of dishes, ₹50 of discounts and ₹450 billed (3)', async () => {
      await books.sell({ when: '2026-12-29 12:00', sold: [{ ...biryani, quantity: 2 }], off: 50, paid: { cash: 450 } });
      const report = await sales('day', '2026-12-29', '2026-12-29 13:00');
      expect(figures(report)).toEqual([500, 50, 450, 0, 450]);
      expect(report.dishes.map(({ paise }) => rs(paise))).toEqual([500]);
      expect(report.hours.map(({ hour, billedPaise }) => [hour, rs(billedPaise)])).toEqual([[12, 450]]);
    });

    it('a happy-hour price is what the guest was charged, not a discount', async () => {
      await books.sell({ when: '2026-12-29 12:00', sold: [{ ...lassi, quantity: 2 }], paid: { cash: 100 } });
      expect(figures(await sales('day', null, '2026-12-29 13:00'))).toEqual([100, 0, 100, 0, 100]);
    });

    it('₹300 on Monday and ₹100 back on Tuesday: Monday ₹300, Tuesday −₹100, the week ₹200, and Tuesday isn’t sales (4)', async () => {
      const bill = await books.sell({ when: '2026-12-28 12:00', sold: [{ dish: 'Special', id: 's', category: 'Mains', each: 300 }], paid: { upi: 300 } });
      await books.giveBack(bill, '2026-12-29 12:00', 'cash', 100);
      const kept = async (by: string, on: string) => rs((await sales(by, on, '2026-12-30 09:00')).takings.keptPaise);
      expect([await kept('day', '2026-12-28'), await kept('day', '2026-12-29'), await kept('week', '2026-12-29')]).toEqual([300, -100, 200]);
      const tuesday = await sales('day', '2026-12-29', '2026-12-30 09:00');
      addsUp(tuesday);
      expect(tuesday).toMatchObject({ dishes: [], categories: [], hours: [], places: [], billCount: 0, averageBillPaise: null, takings: { byMethod: { cash: -10_000, upi: 0, card: 0 } } });
      // The refund doesn't say which dish, so the week's dishes stay as billed.
      expect((await sales('week', '2026-12-29', '2026-12-30 09:00')).dishes).toMatchObject([{ name: 'Special', quantity: 1, paise: 30_000 }]);
    });

    it('₹200 from the table’s QR and ₹100 from the counter on one bill (7), and each place its share after a discount', async () => {
      await books.sell({ when: '2026-12-29 12:00', sold: [{ dish: 'Special', id: 's', category: 'Mains', each: 300 }], paid: { cash: 300 }, from: [['table', 200], ['counter', 100]] });
      expect((await sales('day', null, '2026-12-29 13:00')).places).toEqual([{ source: 'table', billedPaise: 20_000 }, { source: 'counter', billedPaise: 10_000 }]);
      await books.sell({ when: '2026-12-29 12:30', sold: [{ dish: 'Special', id: 's', category: 'Mains', each: 300 }], off: 30, paid: { cash: 270 }, from: [['table', 180], ['kiosk', 90]] });
      const report = await sales('day', null, '2026-12-29 13:00');
      addsUp(report);
      expect(report.places.map(({ source, billedPaise }) => [source, rs(billedPaise)])).toEqual([['table', 380], ['counter', 100], ['kiosk', 90]]);
    });
  });

  describe('compared with before (5, 6)', () => {
    const plain = (when: string, amount: number) => books.sell({ when, sold: [{ dish: 'Special', id: 's', category: 'Mains', each: amount }], paid: { cash: amount } });

    it('on a Wednesday at 3 pm, this week’s ₹720 is ₹120 (20%) more than last week’s up to Wednesday 3 pm, without its ₹900 at 6 pm', async () => {
      await plain('2026-12-14 12:00', 40);
      const monday = await plain('2026-12-21 12:00', 500);
      await books.giveBack(monday, '2026-12-22 12:00', 'cash', 100);
      await plain('2026-12-23 14:59', 200);
      await plain('2026-12-23 15:01', 70);
      await books.giveBack(monday, '2026-12-23 17:00', 'cash', 30);
      await plain('2026-12-23 18:00', 900);
      await plain('2026-12-26 12:00', 5_000);
      await plain('2026-12-28 12:00', 400);
      await plain('2026-12-30 14:00', 320);
      const { comparison, takings } = await sales('week', '2026-12-30', '2026-12-30 15:00');
      expect(rs(takings.keptPaise)).toBe(720);
      expect(comparison).toEqual({ kind: 'more', byPaise: 12_000, percent: 20, keptThenPaise: 60_000, from: '2026-12-21', to: '2026-12-27', isSoFar: true });
    });

    it('a week that is over is compared with the whole week before', async () => {
      await plain('2026-12-10 12:00', 10);
      await plain('2026-12-14 12:00', 100);
      await plain('2026-12-20 23:00', 300);
      await plain('2026-12-21 12:00', 300);
      const { comparison } = await sales('week', '2026-12-22', '2026-12-30 15:00');
      expect(comparison).toMatchObject({ kind: 'less', byPaise: 10_000, percent: 25, keptThenPaise: 40_000, isSoFar: false });
    });

    it('“₹1,200 more than last Friday by this time (18%)”: today is compared up to the same time last week', async () => {
      await plain('2026-12-01 12:00', 10);
      await plain('2026-12-25 11:00', 6_600);
      await plain('2026-12-25 15:30', 900);
      await plain('2027-01-01 14:00', 7_800);
      const { comparison } = await sales('day', null, '2027-01-01 15:00');
      expect(comparison).toEqual({ kind: 'more', byPaise: 120_000, percent: 18, keptThenPaise: 660_000, from: '2026-12-25', to: '2026-12-25', isSoFar: true });
    });

    it('at half past one in the night it is still Friday, compared up to half past one last Friday night', async () => {
      await plain('2026-12-01 12:00', 10);
      await plain('2026-12-25 20:00', 500);
      await plain('2026-12-26 01:00', 100);
      await plain('2026-12-26 02:00', 900);
      await plain('2027-01-02 01:10', 600);
      const report = await sales('day', undefined, '2027-01-02 01:30');
      expect(report).toMatchObject({ on: '2027-01-01', today: '2027-01-01', isUnfinished: true, comparison: { kind: 'same', byPaise: 0, percent: 0, keptThenPaise: 60_000 } });
    });

    it('yesterday is compared with all of the same day last week', async () => {
      await plain('2026-12-01 12:00', 10);
      await plain('2026-12-24 23:30', 200);
      await plain('2026-12-31 12:00', 100);
      expect((await sales('day', '2026-12-31', '2027-01-01 09:00')).comparison).toMatchObject({ kind: 'less', byPaise: 10_000, percent: 50, isSoFar: false, from: '2026-12-24' });
    });

    it.each([
      ['on 31 March, all of February', '2027-03-31 12:00', 1_300],
      ['on 29 March, all of February', '2027-03-29 12:00', 1_300],
      ['on 28 March at noon, February up to the 28th at noon', '2027-03-28 12:00', 500],
      ['on 10 March at noon, February up to the 10th at noon', '2027-03-10 12:00', 100],
    ])('a month: %s', async (_name, now, then) => {
      await plain('2027-01-31 12:00', 7_000);
      await plain('2027-02-10 11:00', 100);
      await plain('2027-02-10 13:00', 150);
      await plain('2027-02-20 13:00', 250);
      await plain('2027-02-28 23:00', 800);
      await plain('2027-03-02 12:00', 1_000);
      const { comparison } = await sales('month', null, now);
      expect(comparison).toMatchObject({ from: '2027-02-01', to: '2027-02-28', keptThenPaise: then * 100 });
    });

    it.each([
      ['then', 100, 150, 120, 0, 'more', 17_000],
      ['now', 120, 0, 100, 130, 'less', 15_000],
      ['then, at exactly zero', 100, 100, 120, 0, 'more', 12_000],
    ] as const)('no percentage when what was kept %s is zero or less, only rupees', async (_when, soldThen, backThen, soldNow, backNow, kind, byPaise) => {
      await books.sell({ when: '2026-12-07 10:00', sold: [chai], paid: { cash: 30 } });
      const before = await books.sell({ when: '2026-12-15 13:00', sold: [{ ...dosa, each: soldThen }], paid: { cash: soldThen } });
      if (backThen) await books.giveBack(before, '2026-12-15 14:00', 'cash', backThen);
      const after = await books.sell({ when: '2026-12-22 13:00', sold: [{ ...dosa, each: soldNow }], paid: { cash: soldNow } });
      if (backNow) await books.giveBack(after, '2026-12-22 14:00', 'cash', backNow);
      expect((await sales('day', '2026-12-22', '2026-12-29 15:00')).comparison).toMatchObject({ kind, byPaise, percent: null });
    });

    it('there is a comparison when the first bill ever is on the first day of the week before, and none when it is a day later', async () => {
      // HQ's answer to a gap in the PRD: the week from 21 December counts as whole when billing began that day.
      await books.sell({ when: '2026-12-22 12:00', sold: [chai], paid: { cash: 30 } });
      await books.sell({ when: '2026-12-29 12:00', sold: [chai], paid: { cash: 30 } });
      expect((await sales('week', null, '2026-12-30 15:00')).comparison).toEqual({ kind: 'none' });
      await books.sell({ when: '2026-12-21 12:00', sold: [chai], paid: { cash: 30 } });
      expect((await sales('week', null, '2026-12-30 15:00')).comparison).toMatchObject({ kind: 'less', from: '2026-12-21' });
    });

    it('a restaurant’s first week has no comparison and no percentage', async () => {
      await plain('2026-12-22 12:00', 100);
      await plain('2026-12-28 12:00', 200);
      expect((await sales('week', null, '2026-12-28 15:00')).comparison).toEqual({ kind: 'none' });
      expect((await sales('week', '2026-12-22', '2026-12-28 15:00')).comparison).toEqual({ kind: 'none' });
      expect((await sales('month', null, '2026-12-28 15:00')).comparison).toEqual({ kind: 'none' });
      expect((await sales('day', null, '2026-12-28 15:00')).comparison).toEqual({ kind: 'none' });
// From the eighth day there is a day to compare with, though it had nothing.
      expect((await sales('day', '2026-12-30', '2026-12-30 15:00')).comparison).toMatchObject({ kind: 'same', byPaise: 0, percent: null, keptThenPaise: 0 });
    });

    it.each([
      ['nothing', async () => undefined, 0],
      ['less than nothing', async (first: Awaited<ReturnType<typeof plain>>) => books.giveBack(first, '2026-12-22 12:00', 'cash', 40), -4_000],
    ])('no percentage when %s was kept then', async (_name, before, then) => {
      const first = await plain('2026-12-01 12:00', 100);
      await before(first);
      await plain('2026-12-29 12:00', 200);
      expect((await sales('day', null, '2026-12-29 15:00')).comparison).toMatchObject({ kind: 'more', byPaise: 20_000 - then, percent: null, keptThenPaise: then });
    });

    it('a sale that reached us days late counts in the time it was taken, then and now', async () => {
      await plain('2026-12-01 12:00', 10);
      await books.sell({ when: '2026-12-22 14:00', sold: [dosa], paid: { cash: 120 }, reached: '2026-12-24 10:00' });
      await plain('2026-12-29 12:00', 240);
      expect((await sales('day', null, '2026-12-29 15:00')).comparison).toMatchObject({ kind: 'more', byPaise: 12_000, percent: 100, keptThenPaise: 12_000 });
    });
  });

  describe('older bills and changed dishes (8, 9)', () => {
    it('a bill from before the update is in every total, joins the one dish with its name, and its category and place are not recorded, last', async () => {
      await books.sell({ when: '2026-12-29 11:00', sold: [{ dish: 'Chai', quantity: 10, each: 30 }, { dish: 'Vada', each: 40 }], off: 40, paid: { cash: 300 } });
      await books.sell({ when: '2026-12-29 12:00', sold: [chai], paid: { upi: 30 }, from: 'table' });
      const before = JSON.stringify(await storedBills(cafe.id));
      const report = await sales('day', null, '2026-12-29 13:00');
      addsUp(report);
      expect(figures(report)).toEqual([370, 40, 330, 0, 330]);
      expect(report.dishes.map(({ name, quantity, paise }) => [name, quantity, rs(paise)])).toEqual([['Chai', 11, 330], ['Vada', 1, 40]]);
      expect(report.categories.map(({ name, quantity, paise }) => [name, quantity, rs(paise)])).toEqual([['Drinks', 1, 30], [null, 11, 340]]);
      expect(report.places.map(({ source, billedPaise }) => [source, rs(billedPaise)])).toEqual([['table', 30], [null, 300]]);
      expect(JSON.stringify(await storedBills(cafe.id))).toBe(before);
    });

    it('when two dishes have its name, an older bill’s dish gets its own row', async () => {
      await books.sell({ when: '2026-12-29 11:00', sold: [{ dish: 'Special', each: 10 }, { dish: 'Special', size: 'Full', each: 20 }], paid: { cash: 30 } });
      await books.sell({ when: '2026-12-29 12:00', sold: [{ dish: 'Special', id: 'a', category: 'Mains', each: 200 }, { dish: 'Special', id: 'b', category: 'Rice', each: 100 }], paid: { upi: 300 } });
      const report = await sales('day', null, '2026-12-29 13:00');
      addsUp(report);
      expect(report.dishes.map(({ name, paise }) => [name, rs(paise)])).toEqual([['Special', 200], ['Special', 100], ['Special', 30]]);
      expect(new Set(report.dishes.map(({ key }) => key)).size).toBe(3);
    });

    it('a renamed dish is one row under the new name, whichever was sold more (9), also when it is deleted', async () => {
      await books.sell({ when: '2026-12-28 12:00', sold: [{ ...dosa, quantity: 5 }], paid: { cash: 600 } });
      await books.sell({ when: '2026-12-29 12:00', sold: [{ ...dosa, dish: 'Mysore dosa', each: 130 }], paid: { cash: 130 } });
      const report = await sales('week', null, '2026-12-29 13:00');
      expect(report.dishes).toMatchObject([{ name: 'Mysore dosa', quantity: 6, paise: 73_000 }]);
      expect((await sales('day', '2026-12-28', '2026-12-29 13:00')).dishes).toHaveLength(1);
    });

    it('a dish moved to another category is one dish, and counts in the category it was in when sold', async () => {
      await books.sell({ when: '2026-12-28 12:00', sold: [dosa], paid: { cash: 120 } });
      await books.sell({ when: '2026-12-29 12:00', sold: [{ ...dosa, category: 'Breakfast', quantity: 2 }], paid: { cash: 240 } });
      const report = await sales('week', null, '2026-12-29 13:00');
      addsUp(report);
      expect(report.dishes).toMatchObject([{ quantity: 3, paise: 36_000 }]);
      expect(report.categories.map(({ name, paise }) => [name, rs(paise)])).toEqual([['Breakfast', 240], ['Mains', 120]]);
    });

    it('a dish sold with a size and, on another bill, without one says both', async () => {
      await books.sell({ when: '2026-12-29 11:00', sold: [{ ...full, size: '' }, { ...full, quantity: 2 }], paid: { cash: 450 } });
      const [thali] = (await sales('day', null, '2026-12-29 13:00')).dishes;
      expect(thali.sizes.map(({ size, quantity, paise }) => [size, quantity, rs(paise)])).toEqual([['Full', 2, 300], ['', 1, 150]]);
    });
  });

  describe('days, late sales and odd addresses (10, 11, 12)', () => {
    it('a payment taken without internet yesterday evening and sent today is yesterday’s, which says so, through the real route', async () => {
      const line = (itemId: string, categoryName: string, name: string) => ({ itemId, categoryId: categoryName.toLowerCase(), categoryName, name, nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: PRICES[itemId] });
      const taken = new Date(at('2026-12-29 21:15')).toISOString();
      const secret = generateToken();
      const send = async (sale: object) => (await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: new Date().toISOString(), sale }) }))).status;
      setClock(at('2026-12-30 11:00'));
      expect(await send({ kind: 'order', secret, ref: 'KTP-1', at: taken, service: 'takeaway', table: null, pickupName: '', lines: [line('dosa', 'Mains', 'Masala dosa')], totalPaise: 12_000, told: true })).toBe(200);
      expect(await send({ kind: 'payment', key: 'cut-1', ref: 'KTP-2', at: taken, orders: [{ secret }], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }], told: true })).toBe(200);
      const yesterday = await sales('day', '2026-12-29', '2026-12-30 11:00');
      expect(yesterday).toMatchObject({ billedPaise: 12_000, lateBills: 1, hours: [{ hour: 21 }], places: [{ source: 'counter' }] });
      expect(await sales('day', null, '2026-12-30 11:00')).toMatchObject({ billedPaise: 0, lateBills: 0, dishes: [], hours: [] });
      const week = await sales('week', null, '2026-12-30 11:00');
      expect(week.lateBills).toBe(1);
      expect(week.days.map(({ lateBills }) => lateBills)).toEqual([0, 1, 0]);
    });

    it('one that reached us the same ordering day, even after midnight, isn’t late', async () => {
      await books.sell({ when: '2026-12-29 21:00', sold: [dosa], paid: { cash: 120 }, reached: '2026-12-30 02:00' });
      expect((await sales('day', '2026-12-29', '2026-12-30 11:00')).lateBills).toBe(0);
    });

    it('the ordering day turns at 4 am: 3:59 is the night before and 4:00 is the day', async () => {
      await books.sell({ when: '2026-12-29 03:59', sold: [chai], paid: { cash: 30 } });
      await books.sell({ when: '2026-12-29 04:00', sold: [dosa], paid: { cash: 120 } });
      expect(await sales('day', '2026-12-28', '2026-12-29 13:00')).toMatchObject({ billedPaise: 3_000, hours: [{ hour: 3 }] });
      expect(await sales('day', '2026-12-29', '2026-12-29 13:00')).toMatchObject({ billedPaise: 12_000, hours: [{ hour: 4 }] });
    });

    it('a day with nothing is empty, and ₹0 in its week (11)', async () => {
      await books.sell({ when: '2026-12-28 12:00', sold: [dosa], paid: { cash: 120 } });
      expect(await sales('day', '2026-12-29', '2026-12-30 09:00')).toMatchObject({ dishesPaise: 0, billCount: 0, averageBillPaise: null, dishes: [], hours: [], places: [], previous: '2026-12-28', next: '2026-12-30' });
      expect((await sales('week', null, '2026-12-30 09:00')).days.map(({ day, billedPaise }) => [day, billedPaise])).toEqual([['2026-12-28', 12_000], ['2026-12-29', 0], ['2026-12-30', 0]]);
    });

    it.each([
      ['a day that isn’t', '2026-02-31', '2026-12-29'],
      ['tomorrow', '2026-12-30', '2026-12-29'],
      ['years ahead', '2099-01-01', '2026-12-29'],
      ['words', 'yesterday', '2026-12-29'],
      ['nothing', undefined, '2026-12-29'],
      ['a list', ['2026-12-28', '2026-12-27'], undefined],
      ['SQL', "2026-12-28'; DROP TABLE bills; --", '2026-12-29'],
    ])('the address says %s: never a fault, and what can’t be read is today', async (_name, on, read) => {
      const report = await sales('decade', on, '2026-12-29 13:00');
      expect(report).toMatchObject({ by: 'day', today: '2026-12-29', next: null, ...(read ? { on: read } : {}) });
    });

    it('the arrows always land in the period before and after, never past today', async () => {
      const walk = await sales('month', '2027-03-31', '2027-04-30 10:00');
      expect(await sales('month', walk.previous, '2027-04-30 10:00')).toMatchObject({ from: '2027-02-01', to: '2027-02-28' });
      expect(await sales('month', walk.next, '2027-04-30 10:00')).toMatchObject({ from: '2027-04-01', next: null, isUnfinished: true });
      // From a Sunday, on a Wednesday: the week after is this one, though its Sunday hasn't come.
      const week = await sales('week', '2026-12-27', '2026-12-30 10:00');
      expect(week.next).not.toBeNull();
      expect(await sales('week', week.next, '2026-12-30 10:00')).toMatchObject({ from: '2026-12-28', to: '2027-01-03', next: null });
      expect(await sales('week', week.previous, '2026-12-30 10:00')).toMatchObject({ from: '2026-12-14', to: '2026-12-20' });
      // From Day to Month on 31 January, then back a month from March.
      expect(await sales('month', '2028-02-29', '2028-03-31 10:00')).toMatchObject({ from: '2028-02-01', to: '2028-02-29' });
    });

    it('a month whose orders have been deleted still shows every figure (12)', async () => {
      const { sent } = await actions.placeCounterOrderAction(cart(dishes('2 dosa', 'thali Half'), { service: 'takeaway' }));
      await actions.takePaymentAction({ key: 'k', orderIds: [sent?.orderId ?? ''], leftOutIds: [], seenTotalPaise: 33_000, discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'card', paise: 29_700 }] });
      const before = await sales('month', '2026-12-29', '2026-12-31 13:00');
      expect(figures(before)).toEqual([330, 33, 297, 0, 297]);
      setClock(at('2027-02-05 12:00'));
      await getOrdersRepository().sweep(new Date());
      expect(await storedOrders()).toHaveLength(0);
      const after = await sales('month', '2026-12-29', '2027-02-05 12:00');
      for (const part of ['dishes', 'categories', 'hours', 'days', 'places', 'takings'] as const) expect(after[part]).toEqual(before[part]);
    });
  });

  describe('who and what (13, 15)', () => {
    it('a test order is in nothing, and can’t be paid (13)', async () => {
      expect((await actions.sendTestOrderAction()).status).toBe('ok');
      const [stored] = await storedOrders();
      const orderId = String((stored.order as { id: string } | undefined)?.id ?? stored.id);
      const total = Number(((stored.order ?? stored.body) as { totalPaise: number }).totalPaise);
      const state = await actions.takePaymentAction({ key: 't', orderIds: [orderId], leftOutIds: [], seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }] });
      expect(state.status).toBe('error');
      expect(await storedBills(cafe.id)).toEqual([]);
      expect(await sales('day', null, '2026-12-29 13:30')).toMatchObject({ billCount: 0, dishesPaise: 0 });
    });

    it('an order nobody has paid for isn’t sales', async () => {
      await actions.placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway' }));
      expect(await sales('day', null, '2026-12-29 13:30')).toMatchObject({ billCount: 0, dishesPaise: 0 });
    });

    it('staff get nothing, and another restaurant’s owner only their own (15)', async () => {
      await books.sell({ when: '2026-12-29 12:00', sold: [dosa], paid: { cash: 120 } });
      const now = new Date(at('2026-12-29 13:00'));
      expect(await loadSales(accessOf(cafe.restaurant, 'staff'), { by: 'day', on: '2026-12-29' }, now)).toBeNull();
      const other = await openCafe();
      await new Books(other.restaurant).sell({ when: '2026-12-29 12:00', sold: [chai], paid: { cash: 30 } });
      expect((await loadSales(accessOf(other.restaurant), { by: 'week', on: '2026-12-29' }, now))?.takings.keptPaise).toBe(3_000);
      expect((await sales('week', null, '2026-12-29 13:00')).takings.keptPaise).toBe(12_000);
    });

    it('a page has no discount reason, table or anything typed about a guest in it', async () => {
      await books.sell({ when: '2026-12-29 12:00', sold: [dosa], off: 20, reason: 'Meera’s birthday', paid: { cash: 100 }, table: 'Table 9' });
      expect(JSON.stringify(await sales('day', null, '2026-12-29 13:00'))).not.toMatch(/Meera|Table 9/);
    });

    it('when storage is down it fails, and never gives a part of a total', async () => {
      await books.sell({ when: '2026-12-29 12:00', sold: [dosa], paid: { cash: 120 } });
      breakStorage();
      await expect(sales('week', null, '2026-12-29 13:00')).rejects.toThrow();
    });
  });
});
