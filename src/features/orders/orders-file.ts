import { z } from 'zod';
import { JsonFileStore } from '@/lib/json-file-store';
import { billPaymentSchema, billSchema, type Bill, type BillPayment } from './bill';
import type { CheckIns } from './board';
import { countsOn, type OrderingDay } from './day';
import { storedBySchema } from './done-by';
import { DELETE_AFTER_MS, refundPaise, tick } from './lifecycle';
import { admit, happenedSchema, movedPaymentSchema, soldBillSchema, withSlip, type BillDay, type BillWithPayments, type CashMoved, type Change, type EndedOrder, type MoneyDuring, type OrdersRepository, type PlaceOutcome, type PlaceRequest, type SalesRange, type SalesRead, type SettleRequest, type Slips, type SoldBill, type Span } from './orders-repository';
import { pushTargetSchema, type PushTarget } from './push-target';
import { isUnpaid, type Refund } from './settle';
import { isOver, ORDER_RATE_WINDOW_MS, orderSchema, storedOrderSchema, type Order, type OrderState } from './schema';

/** Every write saves the whole file again, so what a newer version wrote stays in it (see `storedOrderSchema`). What leaves this file is cut to what this version knows. */
const recordSchema = z.looseObject({ secretHash: z.string(), push: pushTargetSchema.nullable(), order: storedOrderSchema });
const storedBillSchema = billSchema.loose().extend({ discount: billSchema.shape.discount.unwrap().loose().extend({ by: storedBySchema, allowedBy: storedBySchema }).nullable() });
const ordersFileSchema = z.looseObject({
  version: z.literal(1),
  orders: z.array(recordSchema),
  /** By restaurant, then device. */
  checkIns: z.record(z.string(), z.record(z.string(), z.string())),
  /** Only ever added to. */
  bills: z.array(z.looseObject({ key: z.string(), bill: storedBillSchema })).default([]),
  payments: z.array(billPaymentSchema.loose().extend({ by: storedBySchema })).default([]),
});
interface OrderRecord {
  readonly secretHash: string;
  readonly push: PushTarget | null;
  readonly order: Order;
}
interface OrdersFile {
  readonly version: 1;
  readonly orders: readonly OrderRecord[];
  readonly checkIns: Readonly<Record<string, CheckIns>>;
  readonly bills: readonly { readonly key: string; readonly bill: Bill }[];
  readonly payments: readonly BillPayment[];
}

/** The one place an order's record is rewritten: the ready alert's address goes when the order ends. */
const saved = (record: OrderRecord, order: Order): OrderRecord => ({ ...record, order, push: isOver(order.state) ? null : record.push });

const isIn = ({ after, until }: Span, at: string): boolean => at > after && at <= until;

const slipsIn = ({ orders }: OrdersFile): Slips => new Map(orders.flatMap(({ order: { payment } }) => (payment?.slip ? [[payment.billId, payment.slip] as const] : [])));

function swept(file: OrdersFile, now: Date): OrdersFile {
  const kept = file.orders.filter(({ order }) => now.getTime() - Date.parse(order.placedAt) < DELETE_AFTER_MS);
  return { ...file, orders: kept.map((record) => saved(record, tick(record.order, now))) };
}

/** Orders in a JSON file, for development and tests: one local process, so taking turns on the file guarantees what the table's locks do. */
export class FileOrdersRepository implements OrdersRepository {
  private readonly store: JsonFileStore<OrdersFile>;

  constructor(filePath: string) {
    this.store = new JsonFileStore<OrdersFile>({ filePath, createInitial: () => ({ version: 1, orders: [], checkIns: {}, bills: [], payments: [] }), parse: (raw) => ordersFileSchema.parse(raw) });
  }

  async place(request: PlaceRequest, now: Date): Promise<PlaceOutcome> {
    let outcome: PlaceOutcome | null = null;
    await this.store.update((stored) => {
      const file = swept(stored, now);
      const existing = file.orders.find((record) => record.secretHash === request.secretHash);
      if (existing) {
        outcome = { ok: true, order: orderSchema.parse(existing.order) };
        return file;
      }
      const mine = file.orders.map((record) => record.order).filter((order) => order.restaurantId === request.order.restaurantId);
      const today = mine.filter((order) => order.businessDay === request.order.businessDay).map((order) => order.number);
      const recent = mine.filter((order) => order.sourceId === request.order.sourceId && !order.test && now.getTime() - Date.parse(order.placedAt) < ORDER_RATE_WINDOW_MS);
      const admitted = admit(request, { orders: mine, highestToday: Math.max(0, ...today), recent: recent.length });
      outcome = admitted;
      return admitted.ok ? { ...file, orders: [...file.orders, { secretHash: request.secretHash, push: null, order: admitted.order }] } : file;
    });
    if (!outcome) throw new Error('The order was not placed.');
    return outcome;
  }

  async bySecret(secretHash: string, now: Date): Promise<Order | null> {
    const record = (await this.store.read()).orders.find((entry) => entry.secretHash === secretHash);
    return record ? tick(orderSchema.parse(record.order), now) : null;
  }

  async secretHashes(restaurantId: string, orderIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const { orders } = await this.store.read();
    return new Map(orders.filter(({ order }) => order.restaurantId === restaurantId && orderIds.includes(order.id)).map(({ order, secretHash }) => [order.id, secretHash]));
  }

  async byIds(restaurantId: string, orderIds: readonly string[], now: Date): Promise<readonly Order[]> {
    return (await this.ordersOf(restaurantId)).filter(({ id }) => orderIds.includes(id)).map((order) => tick(order, now));
  }

  async open(restaurantId: string, now: Date): Promise<readonly Order[]> {
    return (await this.ordersOf(restaurantId)).filter((order) => !isOver(order.state)).map((order) => tick(order, now));
  }

  async finished(restaurantId: string, since: Date, states: readonly OrderState[], limit: number | null, now: Date): Promise<readonly Order[]> {
    return (await this.ordersOf(restaurantId))
      .filter((order) => isOver(order.state) && states.includes(order.state) && (order.endedAt ?? '') >= since.toISOString())
      .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))
      .slice(0, limit ?? undefined)
      .map((order) => tick(order, now));
  }

  async owed(restaurantId: string, now: Date): Promise<readonly Order[]> {
    return (await this.ordersOf(restaurantId)).filter((order) => isOver(order.state) && refundPaise(order) > 0).map((order) => tick(order, now));
  }

  async change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date): Promise<readonly Change[]> {
    let changes: readonly Change[] = [];
    await this.store.update((file) => {
      changes = file.orders
        .filter(({ order }) => order.restaurantId === restaurantId && orderIds.includes(order.id))
        .map(({ order, push }) => {
          const before = tick(order, now);
          return { before, after: change(before), push };
        });
      const after = new Map(changes.map((entry) => [entry.after.id, entry.after]));
      changes = changes.map(({ before, after: made, push }) => {
        const known = orderSchema.parse(before);
        return { before: known, after: made === before ? known : orderSchema.parse(made), push };
      });
      return swept({ ...file, orders: file.orders.map((record) => saved(record, after.get(record.order.id) ?? record.order)) }, now);
    });
    return changes;
  }

  async settle({ restaurantId, key, orderIds, since, settle }: SettleRequest, now: Date): Promise<Bill> {
    let bill: Bill | null = null;
    await this.store.update((file) => {
      const mine = file.bills.filter((entry) => entry.bill.restaurantId === restaurantId);
      const existing = mine.find((entry) => entry.key === key);
      if (existing) {
        bill = billSchema.parse(existing.bill);
        return file;
      }
      const table = file.orders.find(({ order }) => order.restaurantId === restaurantId && order.id === orderIds[0])?.order.table ?? null;
      const isAtTable = (order: Order): boolean => table !== null && order.table?.id === table.id && isUnpaid(order) && (order.endedAt === null || order.endedAt >= since.toISOString());
      const held = file.orders.map((record) => record.order).filter((order) => order.restaurantId === restaurantId && (orderIds.includes(order.id) || isAtTable(order)));
      const made = settle(held.map((order) => tick(order, now)));
      const numbered: Bill = { ...made.bill, number: Math.max(0, ...mine.map((entry) => entry.bill.number)) + 1 };
      bill = numbered;
      const paid = new Map(made.orders.map((order) => [order.id, order]));
      return { ...file, orders: file.orders.map((record) => saved(record, paid.get(record.order.id) ?? record.order)), bills: [...file.bills, { key, bill: numbered }], payments: [...file.payments, ...made.payments] };
    });
    if (!bill) throw new Error('The bill was not made.');
    return bill;
  }

  async refund(restaurantId: string, orderId: string, key: string, giveBack: (order: Order) => Refund, now: Date): Promise<boolean> {
    let found = false;
    await this.store.update((file) => {
      const record = file.orders.find(({ order }) => order.restaurantId === restaurantId && order.id === orderId);
      found = record !== undefined;
      if (!record || file.payments.some((payment) => payment.restaurantId === restaurantId && payment.key === key)) return file;
      const { order, payment } = giveBack(tick(record.order, now));
      return { ...file, orders: file.orders.map((entry) => (entry === record ? saved(entry, order) : entry)), payments: payment ? [...file.payments, payment] : file.payments };
    });
    return found;
  }

  async bill(restaurantId: string, billId: string): Promise<BillWithPayments | null> {
    const file = await this.store.read();
    const found = file.bills.find(({ bill }) => bill.restaurantId === restaurantId && bill.id === billId);
    return found ? { bill: withSlip(billSchema.parse(found.bill), slipsIn(file)), payments: file.payments.filter((payment) => payment.billId === billId).map((payment) => billPaymentSchema.parse(payment)) } : null;
  }

  async billDay(restaurantId: string, day: string): Promise<BillDay> {
    const file = await this.store.read();
    const slips = slipsIn(file);
    return {
      bills: file.bills
        .map((entry) => entry.bill)
        .filter((bill) => bill.restaurantId === restaurantId && bill.businessDay === day)
        .map((bill) => withSlip(billSchema.parse(bill), slips))
        .sort((a, b) => b.number - a.number),
      payments: file.payments.filter((payment) => payment.restaurantId === restaurantId && payment.businessDay === day).map((payment) => billPaymentSchema.parse(payment)),
    };
  }

  async sales(restaurantId: string, { from, to, paymentsFrom }: SalesRange): Promise<SalesRead> {
    const file = await this.store.read();
    const bills = file.bills.map((entry) => entry.bill).filter((bill) => bill.restaurantId === restaurantId);
    return {
      bills: bills.filter((bill) => bill.businessDay >= from && bill.businessDay <= to).map((bill) => soldBillSchema.parse(bill)),
      payments: file.payments.filter((payment) => payment.restaurantId === restaurantId && payment.businessDay >= paymentsFrom && payment.businessDay <= to).map((payment) => movedPaymentSchema.parse(payment)),
      firstDay: bills.map((bill) => bill.businessDay).sort()[0] ?? null,
    };
  }

  /** All there are: reading the file costs the same. */
  async slips(): Promise<Slips> {
    return slipsIn(await this.store.read());
  }

  async billsById(restaurantId: string, billIds: readonly string[]): Promise<readonly SoldBill[]> {
    return (await this.store.read()).bills.flatMap(({ bill }) => (bill.restaurantId === restaurantId && billIds.includes(bill.id) ? [soldBillSchema.parse(bill)] : []));
  }

  async endedSince(restaurantId: string, since: string): Promise<readonly EndedOrder[]> {
    return (await this.ordersOf(restaurantId))
      .filter((order) => !order.test && order.endedAt !== null && order.endedAt >= since)
      .map(({ id, state, totalPaise, businessDay, endedAt, offline }) => ({ id, state, totalPaise, businessDay, endedAt, isOffline: offline !== undefined }));
  }

  async endedOn(restaurantId: string, day: OrderingDay, now: Date): Promise<readonly Order[]> {
    return (await this.ordersOf(restaurantId)).filter((order) => !order.test && order.endedAt !== null && countsOn({ ...order, isOffline: order.offline !== undefined }, day)).map((order) => tick(order, now));
  }

  async during(restaurantId: string, span: Span): Promise<MoneyDuring> {
    const file = await this.store.read();
    const bills = file.bills.map(({ bill }) => bill).filter((bill) => bill.restaurantId === restaurantId);
    const numbers = new Map(bills.map(({ id, number }) => [id, number]));
    const happened = [
      ...file.payments.filter((payment) => payment.restaurantId === restaurantId).map(({ kind, ...payment }) => ({ ...payment, what: kind, billNumber: numbers.get(payment.billId) })),
      ...bills.flatMap(({ id, number, createdAt, discount }) => (discount ? [{ ...discount, what: 'discount', at: createdAt, billId: id, billNumber: number }] : [])),
      ...file.orders
        .map(({ order }) => order)
        .filter((order) => order.restaurantId === restaurantId && order.state === 'cancelled' && !order.test)
        .map(({ number, endedAt, totalPaise, cancelledBy }) => ({ what: 'cancellation', at: endedAt, paise: totalPaise, by: cancelledBy, orderNumber: number })),
    ];
    return happened.filter(({ at }) => at !== null && isIn(span, at)).map((entry) => happenedSchema.parse(entry)).sort((a, b) => a.at.localeCompare(b.at));
  }

  async cashDuring(restaurantId: string, span: Span): Promise<readonly CashMoved[]> {
    return (await this.store.read()).payments.filter((payment) => payment.restaurantId === restaurantId && payment.method === 'cash' && isIn(span, payment.at)).map(({ kind, paise, at }) => ({ kind, paise, at }));
  }

  async tookCashSince(restaurantId: string, after: string): Promise<boolean> {
    return (await this.store.read()).payments.some((payment) => payment.restaurantId === restaurantId && payment.method === 'cash' && payment.kind === 'payment' && payment.at > after);
  }

  async setPush(secretHash: string, push: PushTarget | null): Promise<boolean> {
    let found = false;
    await this.store.update((file) => {
      found = file.orders.some((record) => record.secretHash === secretHash && !isOver(record.order.state));
      return found ? { ...file, orders: file.orders.map((record) => (record.secretHash === secretHash ? { ...record, push } : record)) } : file;
    });
    return found;
  }

  async checkIn(restaurantId: string, deviceId: string, now: Date): Promise<void> {
    await this.store.update((file) => ({ ...file, checkIns: { ...file.checkIns, [restaurantId]: { ...file.checkIns[restaurantId], [deviceId]: now.toISOString() } } }));
  }

  async checkIns(restaurantId: string): Promise<CheckIns> {
    return (await this.store.read()).checkIns[restaurantId] ?? {};
  }

  async sweep(now: Date): Promise<void> {
    await this.store.update((file) => swept(file, now));
  }

  private async ordersOf(restaurantId: string): Promise<readonly Order[]> {
    return (await this.store.read()).orders.filter(({ order }) => order.restaurantId === restaurantId).map(({ order }) => orderSchema.parse(order));
  }
}
