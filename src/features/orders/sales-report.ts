import 'server-only';
import { z } from 'zod';
import { may } from '@/features/accounts/permissions';
import type { RestaurantAccess } from '@/features/accounts/session';
import { timeReader } from '@/lib/local-date';
import { SOURCES, takingsOf } from './bill';
import { businessDay, daysBetween, daysOn, eachDay, isDay, startOf } from './day';
import type { MovedPayment, SalesRead, SoldBill } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { SALES_PERIODS, type AskedPeriod, type CategorySales, type DaySales, type DishSales, type HourSales, type PlaceSales, type SalesComparison, type SalesPeriod, type SalesReport } from './sales-report-contract';

/** A restaurant's sales over a day, a week or a month (MT-117, ADR-015): bills and payments added up, never orders. */

/** As the address has them, so they can be anything. */
export interface SalesAsked {
  readonly by: unknown;
  readonly on: unknown;
}

const askedSchema = z.object({ by: z.enum(SALES_PERIODS).catch('day'), on: z.string().refine(isDay).nullable().catch(null) });

type Days = Pick<AskedPeriod, 'from' | 'to'>;

/** The day itself, its week from Monday or its calendar month, whole. */
function periodOf(by: SalesPeriod, on: string): Days {
  if (by === 'day') return { from: on, to: on };
  if (by === 'week') {
    const from = daysOn(on, -((new Date(on).getUTCDay() + 6) % 7));
    return { from, to: daysOn(from, 6) };
  }
  const from = `${on.slice(0, 7)}-01`;
  return { from, to: daysOn(`${daysOn(from, 31).slice(0, 7)}-01`, -1) };
}

/** The period the address asks for: a day unless it says otherwise, and today for a day that isn't one or hasn't come. */
export function readAsked({ by: askedBy, on: askedOn }: SalesAsked, now: Date, timeZone: string): AskedPeriod {
  const today = businessDay(now, timeZone);
  const asked = askedSchema.parse({ by: askedBy, on: askedOn });
  const on = asked.on && asked.on <= today ? asked.on : today;
  const { from, to } = periodOf(asked.by, on);
  const isUnfinished = to >= today;
  return { by: asked.by, on, today, from, to, isUnfinished, previous: daysOn(from, -1), next: isUnfinished ? null : daysOn(to, 1) };
}

/** What it is compared with: the same weekday a week before, the week before or the month before. */
const earlierThan = ({ by, from }: AskedPeriod): Days => (by === 'day' ? periodOf('day', daysOn(from, -7)) : periodOf(by, daysOn(from, -1)));

/** Null for someone who may not see them. */
export async function loadSales({ restaurant, role }: RestaurantAccess, asked: SalesAsked, now: Date): Promise<SalesReport | null> {
  if (!may(role, 'sales.see')) return null;
  const { timeZone } = restaurant.outlets[0];
  const period = readAsked(asked, now, timeZone);
  const { from, to } = period;
  return addUp(await getOrdersRepository().sales(restaurant.id, { from, to, paymentsFrom: earlierThan(period).from }), period, now, timeZone);
}

const sumOf = <T>(items: readonly T[], of: (item: T) => number): number => items.reduce((sum, item) => sum + of(item), 0);
const isIn = ({ from, to }: Days, { businessDay: day }: Pick<MovedPayment, 'businessDay'>): boolean => day >= from && day <= to;

export function addUp(read: SalesRead, period: AskedPeriod, now: Date, timeZone: string): SalesReport {
  // The oldest first, so the last name of a dish is the latest.
  const bills = read.bills.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
  const payments = read.payments.filter((payment) => isIn(period, payment));
  const takings = takingsOf(payments);
  const billed = billSums(bills);
  const days = salesByDay(bills, payments, period, timeZone);
  return {
    ...period,
    dishesPaise: sumOf(bills, (bill) => bill.subtotalPaise),
    discountPaise: sumOf(bills, (bill) => bill.discount?.paise ?? 0),
    ...billed,
    takings,
    averageBillPaise: billed.billCount > 0 ? Math.round(billed.billedPaise / billed.billCount) : null,
    comparison: compared(read, takings.keptPaise, period, now, timeZone),
    dishes: salesByDish(bills),
    categories: salesByCategory(bills),
    hours: salesByHour(bills, timeZone),
    days,
    places: salesByPlace(bills),
    lateBills: sumOf(days, (day) => day.lateBills),
  };
}

/** Money kept, against the period before. One that isn't over is compared up to the same time of the same weekday or date, or with all of a month too short to have that date. */
function compared({ payments, firstDay }: SalesRead, keptPaise: number, period: AskedPeriod, now: Date, timeZone: string): SalesComparison {
  const { from, today, isUnfinished } = period;
  const earlier = earlierThan(period);
  if (firstDay === null || firstDay > earlier.from) return { kind: 'none' };
  const sameDay = daysOn(earlier.from, daysBetween(from, today));
  const isSoFar = isUnfinished && sameDay <= earlier.to;
  const until = new Date(startOf(sameDay, timeZone).getTime() + now.getTime() - startOf(today, timeZone).getTime()).toISOString();
  const keptThenPaise = takingsOf(payments.filter((payment) => isIn(earlier, payment) && (!isSoFar || payment.at <= until))).keptPaise;
  const change = keptPaise - keptThenPaise;
  const byPaise = Math.abs(change);
  return { kind: change > 0 ? 'more' : change < 0 ? 'less' : 'same', byPaise, percent: keptPaise > 0 && keptThenPaise > 0 ? Math.round((byPaise / keptThenPaise) * 100) : null, keptThenPaise, ...earlier, isSoFar };
}

interface Sums {
  readonly quantity: number;
  readonly paise: number;
}

type Line = SoldBill['lines'][number];
const lineSums = (lines: readonly Line[]): Sums => ({ quantity: sumOf(lines, (line) => line.quantity), paise: sumOf(lines, (line) => line.paise * line.quantity) });
const billSums = (bills: readonly SoldBill[] = []): Pick<HourSales, 'billedPaise' | 'billCount'> => ({ billedPaise: sumOf(bills, (bill) => bill.totalPaise), billCount: bills.length });

/** The most money first, then the most sold. */
const byMoney = (a: Sums, b: Sums): number => b.paise - a.paise || b.quantity - a.quantity;

/** A dish on a bill from before bills said which one it was joins the one dish that has had its name, or stays under the name. */
function salesByDish(bills: readonly SoldBill[]): readonly DishSales[] {
  const lines = bills.flatMap((bill) => bill.lines);
  const idsByName = Map.groupBy(
    lines.filter((line) => line.itemId),
    (line) => line.name,
  );
  const joined = new Map([...idsByName].map(([name, named]) => [name, new Set(named.map((line) => line.itemId))]));
  const keyOf = ({ itemId, name }: Line): string => {
    const [only, ...others] = itemId ? [itemId] : (joined.get(name) ?? []);
    return only && others.length === 0 ? `dish:${only}` : `name:${name}`;
  };
  return [...Map.groupBy(lines, keyOf)]
    .map(([key, sold]): DishSales => {
      const sizes = [...Map.groupBy(sold, (line) => line.size)].map(([size, ofSize]) => ({ size, ...lineSums(ofSize) })).sort(byMoney);
      return { key, name: (sold.findLast((line) => line.itemId) ?? sold[0]).name, ...lineSums(sold), sizes: sizes.some(({ size }) => size !== '') ? sizes : [] };
    })
    .sort(byMoney);
}

const NOT_RECORDED = 'not-recorded';

/** By the category a dish was in when it was sold, under the category's latest name. */
function salesByCategory(bills: readonly SoldBill[]): readonly CategorySales[] {
  const lines = bills.flatMap((bill) => bill.lines);
  const names = new Map(lines.flatMap(({ categoryId, categoryName }) => (categoryId && categoryName ? [[categoryId, categoryName] as const] : [])));
  const nameOf = ({ categoryId }: Line): string | null => (categoryId && names.get(categoryId)) || null;
  return [...Map.groupBy(lines, (line) => (nameOf(line) ? `category:${line.categoryId}` : NOT_RECORDED))]
    .map(([key, sold]): CategorySales => ({ key, name: nameOf(sold[0]), ...lineSums(sold) }))
    .sort((a, b) => Number(a.name === null) - Number(b.name === null) || byMoney(a, b));
}

const HOURS = 24;
/** The ordering day begins at 4 am. */
const FIRST_HOUR = 4;

function salesByHour(bills: readonly SoldBill[], timeZone: string): readonly HourSales[] {
  const timeOf = timeReader(timeZone);
  const sold = Map.groupBy(bills, (bill) => Number(timeOf(new Date(bill.createdAt)).slice(11, 13)));
  const hasBills = (hour: number): boolean => sold.has(hour);
  const hours = Array.from({ length: HOURS }, (_, index) => (index + FIRST_HOUR) % HOURS);
  return hours.slice(Math.max(0, hours.findIndex(hasBills)), hours.findLastIndex(hasBills) + 1).map((hour) => ({ hour, ...billSums(sold.get(hour)) }));
}

function salesByDay(bills: readonly SoldBill[], payments: readonly MovedPayment[], { from, to, today }: AskedPeriod, timeZone: string): readonly DaySales[] {
  const billsOf = Map.groupBy(bills, (bill) => bill.businessDay);
  const paymentsOf = Map.groupBy(payments, (payment) => payment.businessDay);
  return eachDay(from, to < today ? to : today).map((day) => {
    const nextDay = startOf(daysOn(day, 1), timeZone).toISOString();
    const sold = billsOf.get(day) ?? [];
    return { day, ...billSums(sold), refundedPaise: takingsOf(paymentsOf.get(day) ?? []).refundedPaise, lateBills: sold.filter(({ receivedAt = '' }) => receivedAt >= nextDay).length };
  });
}

/** Each order's own share of its bill, so a table that ordered in two ways is in both. */
function salesByPlace(bills: readonly SoldBill[]): readonly PlaceSales[] {
  const shares = bills.flatMap((bill): readonly PlaceSales[] => bill.orders?.map(({ source, paidPaise }) => ({ source, billedPaise: paidPaise })) ?? [{ source: null, billedPaise: bill.totalPaise }]);
  return [...SOURCES, null]
    .map((source) => ({ source, own: shares.filter((share) => share.source === source) }))
    .filter(({ own }) => own.length > 0)
    .map(({ source, own }) => ({ source, billedPaise: sumOf(own, (share) => share.billedPaise) }))
    .sort((a, b) => Number(a.source === null) - Number(b.source === null) || b.billedPaise - a.billedPaise);
}
