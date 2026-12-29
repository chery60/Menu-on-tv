import { z } from 'zod';
import { JsonFileStore } from '@/lib/json-file-store';
import type { CheckIns } from './board';
import { DELETE_AFTER_MS, refundPaise, tick } from './lifecycle';
import { admit, type Change, type OrdersRepository, type PlaceOutcome, type PlaceRequest } from './orders-repository';
import { pushTargetSchema, type PushTarget } from './push-target';
import { isOver, ORDER_RATE_WINDOW_MS, orderSchema, type Order, type OrderState } from './schema';

const recordSchema = z.object({ secretHash: z.string(), push: pushTargetSchema.nullable(), order: orderSchema });
const ordersFileSchema = z.object({
  version: z.literal(1),
  orders: z.array(recordSchema),
  /** By restaurant, then device. */
  checkIns: z.record(z.string(), z.record(z.string(), z.string())),
});
type OrdersFile = z.infer<typeof ordersFileSchema>;
type OrderRecord = z.infer<typeof recordSchema>;

/** The one place an order's record is rewritten: the ready alert's address goes when the order ends. */
const saved = (record: OrderRecord, order: Order): OrderRecord => ({ ...record, order, push: isOver(order.state) ? null : record.push });

function swept(file: OrdersFile, now: Date): OrdersFile {
  const kept = file.orders.filter(({ order }) => now.getTime() - Date.parse(order.placedAt) < DELETE_AFTER_MS);
  return { ...file, orders: kept.map((record) => saved(record, tick(record.order, now))) };
}

/** Orders in a JSON file, for development and tests: one local process, so taking turns on the file guarantees what the table's locks do. */
export class FileOrdersRepository implements OrdersRepository {
  private readonly store: JsonFileStore<OrdersFile>;

  constructor(filePath: string) {
    this.store = new JsonFileStore<OrdersFile>({ filePath, createInitial: () => ({ version: 1, orders: [], checkIns: {} }), parse: (raw) => ordersFileSchema.parse(raw) });
  }

  async place(request: PlaceRequest, now: Date): Promise<PlaceOutcome> {
    let outcome: PlaceOutcome | null = null;
    await this.store.update((stored) => {
      const file = swept(stored, now);
      const existing = file.orders.find((record) => record.secretHash === request.secretHash);
      if (existing) {
        outcome = { ok: true, order: existing.order };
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
    return record ? tick(record.order, now) : null;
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
      return swept({ ...file, orders: file.orders.map((record) => saved(record, after.get(record.order.id) ?? record.order)) }, now);
    });
    return changes;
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
    return (await this.store.read()).orders.map((record) => record.order).filter((order) => order.restaurantId === restaurantId);
  }
}
