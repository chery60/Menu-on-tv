import { z } from 'zod';
import type { DocumentClient, DocumentPool } from '@/lib/document-store';
import { Lanes } from '@/lib/lanes';
import { logger } from '@/lib/logger';
import { inTransaction } from '@/lib/transaction';
import { billPaymentSchema, billSchema, type Bill, type BillPayment } from './bill';
import type { CheckIns } from './board';
import type { OrderingDay } from './day';
import { DELETE_AFTER_MS, nextTickAt, refundPaise, tick } from './lifecycle';
import { admit, happenedSchema, movedPaymentSchema, soldBillSchema, withSlip, type BillDay, type BillWithPayments, type CashMoved, type Change, type EndedOrder, type MoneyDuring, type MovedPayment, type OrdersRepository, type PlaceOutcome, type PlaceRequest, type SalesRange, type SalesRead, type SettleRequest, type Slips, type SoldBill, type Span } from './orders-repository';
import { pushTargetSchema, type PushTarget } from './push-target';
import type { Refund } from './settle';
import { ORDER_RATE_WINDOW_MS, ORDER_STATES, orderSchema, storedOrderSchema, type Order, type OrderState } from './schema';

/** How many orders are closed or cleared in one transaction. */
const SWEEP_BATCH = 200;

/**
 * Writes on this server: one restaurant's wait for each other, and at most six restaurants write at once, so reads
 * always find one of the pool's ten connections free.
 */
const lanes = new Lanes({ width: 6, depth: 100, waitMs: 6_000 });

/** Reads show what the clock did without it, so the clean-up only has to run now and then. The hourly function does all of it. */
const SWEEP_EVERY_MS = 60_000;
const SWEEP_LANE = 'sweep';
let sweptAt = 0;

/** One at a time per restaurant, across server instances, until the transaction ends: placing an order, taking payment, and moving one to another table. */
const holdRestaurant = (client: DocumentClient, restaurantId: string): Promise<unknown> => client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`orders/${restaurantId}`]);

const PAYMENT_COLUMNS = 'id, restaurant_id, bill_id, kind, method, paise, business_day::text AS business_day, key, at, done_by';

const toPayment = (row: Record<string, unknown>): BillPayment =>
  billPaymentSchema.parse({ id: row.id, restaurantId: row.restaurant_id, billId: row.bill_id, kind: row.kind, method: row.method, paise: row.paise, businessDay: row.business_day, key: row.key, at: new Date(row.at as string | Date).toISOString(), by: row.done_by ?? undefined });

const addPayment = (client: DocumentClient, { id, restaurantId, billId, kind, method, paise, businessDay, key, at, by }: BillPayment): Promise<unknown> =>
  client.query('INSERT INTO bill_payments (id, restaurant_id, bill_id, kind, method, paise, business_day, key, at, done_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [id, restaurantId, billId, kind, method, paise, businessDay, key, at, by ? JSON.stringify(by) : null]);

/** The restaurant's details are on every bill, and no report reads them. */
const SOLD_BILL = `body - 'restaurant'`;

const toMoved = (payment: unknown): MovedPayment => {
  const moved = movedPaymentSchema.parse(payment);
  return { ...moved, at: new Date(moved.at).toISOString() };
};

const toOrder = (row: Record<string, unknown>): Order => orderSchema.parse(row.body);
/** To change and save again. What leaves this file is cut to what this version knows. */
const toStored = (row: Record<string, unknown>): Order => storedOrderSchema.parse(row.body);

/** How many ordering days an order can be older than its bill: it reaches us up to 7 days after it was sold, and can be paid for until that day is over. */
const ORDER_BEFORE_BILL_DAYS = 8;

/** The rows of a span, by its ordering days, which are indexed. A moment's ordering day is never more than two dates from its date anywhere. */
const inSpan = (at: string): string => `restaurant_id = $1 AND business_day BETWEEN $2::timestamptz::date - 2 AND $3::timestamptz::date + 2 AND ${at} > $2 AND ${at} <= $3`;

/** Orders in Netlify Database. Placing takes a lock per restaurant; a move locks its own rows. */
export class PostgresOrdersRepository implements OrdersRepository {
  constructor(private readonly pool: DocumentPool) {}

  async place(request: PlaceRequest, now: Date): Promise<PlaceOutcome> {
    const { order, secretHash } = request;
    const outcome = await this.transaction(order.restaurantId, async (client): Promise<PlaceOutcome> => {
      await holdRestaurant(client, order.restaurantId);
      // Asked in one go, and only once the lock is held: a query sees what was saved before it began.
      const { rows } = await client.query(
        `SELECT
          (SELECT body FROM orders WHERE secret_hash = $1) AS existing,
          (SELECT COALESCE(jsonb_agg(body), '[]') FROM orders WHERE restaurant_id = $2 AND ended_at IS NULL) AS open,
          (SELECT COALESCE(MAX(number), 0) FROM orders WHERE restaurant_id = $2 AND business_day = $3) AS highest,
          (SELECT COUNT(*) FROM orders WHERE restaurant_id = $2 AND placed_at > $4 AND body->>'sourceId' = $5 AND NOT (body->>'test')::boolean) AS recent`,
        [secretHash, order.restaurantId, order.businessDay, new Date(now.getTime() - ORDER_RATE_WINDOW_MS).toISOString(), order.sourceId],
      );
      const [{ existing, open, highest, recent }] = rows;
      if (existing) return { ok: true, order: tick(orderSchema.parse(existing), now) };
      const admitted = admit(request, { orders: (open as unknown[]).map((body) => tick(orderSchema.parse(body), now)), highestToday: Number(highest), recent: Number(recent) });
      if (!admitted.ok) return admitted;
      await client.query('INSERT INTO orders (id, restaurant_id, secret_hash, business_day, number, placed_at, ended_at, tick_at, body) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
        order.id,
        order.restaurantId,
        secretHash,
        order.businessDay,
        admitted.order.number,
        order.placedAt,
        order.endedAt,
        nextTickAt(admitted.order),
        JSON.stringify(admitted.order),
      ]);
      return admitted;
    });
    await this.sweepQuietly(now);
    return outcome;
  }

  async bySecret(secretHash: string, now: Date): Promise<Order | null> {
    const { rows } = await this.pool.query('SELECT body FROM orders WHERE secret_hash = $1', [secretHash]);
    return rows.length > 0 ? tick(toOrder(rows[0]), now) : null;
  }

  async secretHashes(restaurantId: string, orderIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const { rows } = await this.pool.query('SELECT id, secret_hash FROM orders WHERE restaurant_id = $1 AND id = ANY($2)', [restaurantId, orderIds]);
    return new Map(rows.map((row) => [String(row.id), String(row.secret_hash)]));
  }

  async byIds(restaurantId: string, orderIds: readonly string[], now: Date): Promise<readonly Order[]> {
    const { rows } = await this.pool.query('SELECT body FROM orders WHERE restaurant_id = $1 AND id = ANY($2)', [restaurantId, orderIds]);
    return rows.map((row) => tick(toOrder(row), now));
  }

  async open(restaurantId: string, now: Date): Promise<readonly Order[]> {
    const { rows } = await this.pool.query('SELECT body FROM orders WHERE restaurant_id = $1 AND ended_at IS NULL ORDER BY placed_at, number', [restaurantId]);
    return rows.map((row) => tick(toOrder(row), now));
  }

  async finished(restaurantId: string, since: Date, states: readonly OrderState[], limit: number | null, now: Date): Promise<readonly Order[]> {
    const { rows } = await this.pool.query(`SELECT body FROM orders WHERE restaurant_id = $1 AND ended_at >= $2 AND body->>'state' = ANY($3) ORDER BY ended_at DESC LIMIT $4`, [restaurantId, since.toISOString(), states, limit]);
    return rows.map((row) => tick(toOrder(row), now));
  }

  async owed(restaurantId: string, now: Date): Promise<readonly Order[]> {
    // Narrowed here to the paid orders that lost something; `refundPaise` says what is still owed.
    const { rows } = await this.pool.query(
      `SELECT body FROM orders WHERE restaurant_id = $1 AND ended_at IS NOT NULL AND body->>'paidAt' IS NOT NULL AND (body->>'state' = 'cancelled' OR body->'lines' @> '[{"state":"unavailable"}]')`,
      [restaurantId],
    );
    return rows.map((row) => tick(toOrder(row), now)).filter((order) => refundPaise(order) > 0);
  }

  async change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date, during?: 'no-payments'): Promise<readonly Change[]> {
    const changes = await this.transaction(restaurantId, async (client) => {
      if (during === 'no-payments') await holdRestaurant(client, restaurantId);
      // Always locked in the same order, so two displays moving the same orders wait for each other and never deadlock.
      const { rows } = await client.query('SELECT body, push FROM orders WHERE restaurant_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE', [restaurantId, orderIds]);
      const made = rows.map((row): Change => {
        const before = tick(toStored(row), now);
        return { before, after: change(before), push: row.push ? pushTargetSchema.parse(row.push) : null };
      });
      for (const { before, after } of made) if (after !== before) await save(client, after);
      return made.map(({ before, after, push }): Change => {
        const known = orderSchema.parse(before);
        return { before: known, after: after === before ? known : orderSchema.parse(after), push };
      });
    });
    await this.sweepQuietly(now);
    return changes;
  }

  async settle({ restaurantId, key, orderIds, since, settle }: SettleRequest, now: Date): Promise<Bill> {
    return this.transaction(restaurantId, async (client) => {
      // First the restaurant, so no new round comes in and bill numbers follow each other; then the orders, as a move takes them.
      await holdRestaurant(client, restaurantId);
      const existing = await client.query('SELECT body FROM bills WHERE restaurant_id = $1 AND key = $2', [restaurantId, key]);
      if (existing.rows.length > 0) return billSchema.parse(existing.rows[0].body);
      const { rows } = await client.query(
        `SELECT body FROM orders WHERE restaurant_id = $1 AND (id = ANY($2) OR (body->'table'->>'id' = (SELECT body->'table'->>'id' FROM orders WHERE restaurant_id = $1 AND id = $3) AND body->>'paidAt' IS NULL AND (ended_at IS NULL OR ended_at >= $4))) ORDER BY id FOR UPDATE`,
        [restaurantId, orderIds, orderIds[0], since.toISOString()],
      );
      const made = settle(rows.map((row) => tick(toStored(row), now)));
      const last = await client.query('SELECT COALESCE(MAX(number), 0) AS number FROM bills WHERE restaurant_id = $1', [restaurantId]);
      const bill: Bill = { ...made.bill, number: Number(last.rows[0].number) + 1 };
      await client.query('INSERT INTO bills (id, restaurant_id, number, business_day, key, created_at, body) VALUES ($1, $2, $3, $4, $5, $6, $7)', [bill.id, restaurantId, bill.number, bill.businessDay, key, bill.createdAt, JSON.stringify(bill)]);
      for (const payment of made.payments) await addPayment(client, payment);
      for (const order of made.orders) await save(client, order);
      return bill;
    });
  }

  async refund(restaurantId: string, orderId: string, key: string, giveBack: (order: Order) => Refund, now: Date): Promise<boolean> {
    return this.transaction(restaurantId, async (client) => {
      const { rows } = await client.query('SELECT body FROM orders WHERE restaurant_id = $1 AND id = $2 FOR UPDATE', [restaurantId, orderId]);
      if (rows.length === 0) return false;
      const { rows: again } = await client.query('SELECT 1 FROM bill_payments WHERE restaurant_id = $1 AND key = $2', [restaurantId, key]);
      if (again.length > 0) return true;
      const { order, payment } = giveBack(tick(toStored(rows[0]), now));
      if (payment) await addPayment(client, payment);
      await save(client, order);
      return true;
    });
  }

  async bill(restaurantId: string, billId: string): Promise<BillWithPayments | null> {
    const [bills, payments] = await Promise.all([
      this.pool.query('SELECT body FROM bills WHERE restaurant_id = $1 AND id = $2', [restaurantId, billId]),
      this.pool.query(`SELECT ${PAYMENT_COLUMNS} FROM bill_payments WHERE restaurant_id = $1 AND bill_id = $2 ORDER BY at, id`, [restaurantId, billId]),
    ]);
    if (bills.rows.length === 0) return null;
    const bill = billSchema.parse(bills.rows[0].body);
    return { bill: withSlip(bill, await this.slips(restaurantId, bill.businessDay, bill.businessDay)), payments: payments.rows.map(toPayment) };
  }

  async billDay(restaurantId: string, day: string): Promise<BillDay> {
    const [bills, payments, slips] = await Promise.all([
      this.pool.query('SELECT body FROM bills WHERE restaurant_id = $1 AND business_day = $2 ORDER BY number DESC', [restaurantId, day]),
      this.pool.query(`SELECT ${PAYMENT_COLUMNS} FROM bill_payments WHERE restaurant_id = $1 AND business_day = $2 ORDER BY at, id`, [restaurantId, day]),
      this.slips(restaurantId, day, day),
    ]);
    return { bills: bills.rows.map((row) => withSlip(billSchema.parse(row.body), slips)), payments: payments.rows.map(toPayment) };
  }

  /** In one query. The days let it use the index on them, instead of reading every order. */
  async slips(restaurantId: string, from: string, to: string): Promise<Slips> {
    const { rows } = await this.pool.query(
      `SELECT body->'payment'->>'billId' AS bill_id, body->'payment'->>'slip' AS slip FROM orders WHERE restaurant_id = $1 AND business_day BETWEEN $2::date - $4::int AND $3::date AND body->'payment'->>'slip' IS NOT NULL`,
      [restaurantId, from, to, ORDER_BEFORE_BILL_DAYS],
    );
    return new Map(rows.map((row) => [String(row.bill_id), String(row.slip)]));
  }

  async sales(restaurantId: string, { from, to, paymentsFrom }: SalesRange): Promise<SalesRead> {
    const [read, first] = await Promise.all([
      // One statement, so a payment that is taken meanwhile is in both lists or in neither.
      this.pool.query(
        `SELECT ${SOLD_BILL} AS bill, NULL::jsonb AS payment FROM bills WHERE restaurant_id = $1 AND business_day BETWEEN $2 AND $3
        UNION ALL
        SELECT NULL, jsonb_build_object('billId', bill_id, 'kind', kind, 'method', method, 'paise', paise, 'businessDay', business_day, 'at', at) FROM bill_payments WHERE restaurant_id = $1 AND business_day BETWEEN $4 AND $3`,
        [restaurantId, from, to, paymentsFrom],
      ),
      this.pool.query('SELECT MIN(business_day)::text AS day FROM bills WHERE restaurant_id = $1', [restaurantId]),
    ]);
    return {
      bills: read.rows.flatMap(({ bill }) => (bill ? [soldBillSchema.parse(bill)] : [])),
      payments: read.rows.flatMap(({ payment }) => (payment ? [toMoved(payment)] : [])),
      firstDay: (first.rows[0].day as string | null) ?? null,
    };
  }

  async billsById(restaurantId: string, billIds: readonly string[]): Promise<readonly SoldBill[]> {
    const { rows } = await this.pool.query(`SELECT ${SOLD_BILL} AS bill FROM bills WHERE restaurant_id = $1 AND id = ANY($2)`, [restaurantId, billIds]);
    return rows.map(({ bill }) => soldBillSchema.parse(bill));
  }

  async endedSince(restaurantId: string, since: string): Promise<readonly EndedOrder[]> {
    const { rows } = await this.pool.query(
      `SELECT id, body->>'state' AS state, (body->>'totalPaise')::bigint AS total, business_day::text AS day, ended_at, body->'offline' IS NOT NULL AS is_offline FROM orders WHERE restaurant_id = $1 AND ended_at >= $2 AND NOT (body->>'test')::boolean`,
      [restaurantId, since],
    );
    return rows.map((row) => ({ id: String(row.id), state: z.enum(ORDER_STATES).parse(row.state), totalPaise: Number(row.total), businessDay: String(row.day), endedAt: new Date(row.ended_at as string | Date).toISOString(), isOffline: row.is_offline === true }));
  }

  async endedOn(restaurantId: string, { day, start, end }: OrderingDay, now: Date): Promise<readonly Order[]> {
    // `countsOn`, in SQL.
    const { rows } = await this.pool.query(
      `SELECT body FROM orders WHERE restaurant_id = $1 AND ended_at >= $2 AND NOT (body->>'test')::boolean AND CASE WHEN body->'offline' IS NULL THEN ended_at < $3 ELSE business_day = $4 END`,
      [restaurantId, start, end, day],
    );
    return rows.map((row) => tick(toOrder(row), now));
  }

  async during(restaurantId: string, { after, until }: Span): Promise<MoneyDuring> {
    // One statement, so a bill that is made meanwhile has its money and its discount in here, or neither.
    const { rows } = await this.pool.query(
      `SELECT entry FROM (
        SELECT at, jsonb_build_object('what', kind, 'at', at, 'paise', paise, 'by', done_by, 'billId', bill_id, 'billNumber', (SELECT number FROM bills WHERE bills.id = bill_id), 'method', method) AS entry FROM bill_payments WHERE ${inSpan('at')}
        UNION ALL
        SELECT created_at, jsonb_build_object('what', 'discount', 'at', created_at, 'billId', id, 'billNumber', number) || (body->'discount') FROM bills WHERE ${inSpan('created_at')} AND jsonb_typeof(body->'discount') = 'object'
        UNION ALL
        SELECT ended_at, jsonb_build_object('what', 'cancellation', 'at', ended_at, 'paise', body->'totalPaise', 'by', body->'cancelledBy', 'orderNumber', number) FROM orders WHERE restaurant_id = $1 AND ended_at > $2 AND ended_at <= $3 AND body->>'state' = 'cancelled' AND NOT (body->>'test')::boolean
      ) AS happened ORDER BY at`,
      [restaurantId, after, until],
    );
    return rows.map(({ entry }) => happenedSchema.parse(entry));
  }

  async cashDuring(restaurantId: string, { after, until }: Span): Promise<readonly CashMoved[]> {
    const { rows } = await this.pool.query(`SELECT kind, paise, at FROM bill_payments WHERE ${inSpan('at')} AND method = 'cash'`, [restaurantId, after, until]);
    return rows.map((row) => ({ kind: row.kind as CashMoved['kind'], paise: Number(row.paise), at: new Date(row.at as string | Date).toISOString() }));
  }

  async tookCashSince(restaurantId: string, after: string): Promise<boolean> {
    const { rows } = await this.pool.query(`SELECT EXISTS (SELECT 1 FROM bill_payments WHERE restaurant_id = $1 AND business_day >= $2::timestamptz::date - 2 AND at > $2 AND method = 'cash' AND kind = 'payment') AS took`, [restaurantId, after]);
    return rows[0].took === true;
  }

  async setPush(secretHash: string, push: PushTarget | null): Promise<boolean> {
    const { rows } = await this.pool.query('UPDATE orders SET push = $2 WHERE secret_hash = $1 AND ended_at IS NULL RETURNING id', [secretHash, push ? JSON.stringify(push) : null]);
    return rows.length > 0;
  }

  async checkIn(restaurantId: string, deviceId: string, now: Date): Promise<void> {
    await this.pool.query('INSERT INTO device_checkins (device_id, restaurant_id, seen_at) VALUES ($1, $2, $3) ON CONFLICT (device_id) DO UPDATE SET seen_at = EXCLUDED.seen_at', [deviceId, restaurantId, now.toISOString()]);
  }

  async checkIns(restaurantId: string): Promise<CheckIns> {
    const { rows } = await this.pool.query('SELECT device_id, seen_at FROM device_checkins WHERE restaurant_id = $1', [restaurantId]);
    return Object.fromEntries(rows.map((row) => [String(row.device_id), new Date(row.seen_at as string | Date).toISOString()]));
  }

  async sweep(now: Date): Promise<void> {
    while (await this.sweepBatch(now));
  }

  /** One batch; true when there may be more. Every order it takes has nothing due afterwards, so repeating it ends. */
  private async sweepBatch(now: Date): Promise<boolean> {
    const oldest = new Date(now.getTime() - DELETE_AFTER_MS).toISOString();
    return this.transaction(SWEEP_LANE, async (client) => {
      await client.query('DELETE FROM orders WHERE placed_at <= $1', [oldest]);
      await client.query('DELETE FROM device_checkins WHERE seen_at <= $1', [oldest]);
      // Rows another write holds are left for the next sweep.
      const { rows } = await client.query('SELECT id, body FROM orders WHERE tick_at <= $1 ORDER BY tick_at LIMIT $2 FOR UPDATE SKIP LOCKED', [now.toISOString(), SWEEP_BATCH]);
      for (const row of rows) {
        const order = storedOrderSchema.safeParse(row.body);
        if (order.success) {
          await save(client, tick(order.data, now));
        } else {
          // One unreadable order must not stop the sweep for everyone; it is still deleted after 30 days.
          logger.warn('orders.sweep_unreadable', { orderId: String(row.id) });
          await client.query('UPDATE orders SET tick_at = NULL WHERE id = $1', [row.id]);
        }
      }
      return rows.length === SWEEP_BATCH;
    });
  }

  /** After an order write, at most once a minute: one batch, so a guest never waits for a long one. The order is already saved, so a failure is only logged. */
  private async sweepQuietly(now: Date): Promise<void> {
    if (Math.abs(now.getTime() - sweptAt) < SWEEP_EVERY_MS) return;
    sweptAt = now.getTime();
    await this.sweepBatch(now).catch((error: unknown) => logger.error('orders.sweep_failed', error));
  }

  /** One at a time per restaurant on this server; the locks above hold across servers. A `BusyError` means nothing was saved. */
  private transaction<R>(lane: string, run: (client: DocumentClient) => Promise<R>): Promise<R> {
    return lanes.run(lane, () => inTransaction(this.pool, run));
  }
}

/** The one place an order's row is rewritten: the ready alert's address goes when the order ends. */
async function save(client: DocumentClient, order: Order): Promise<void> {
  await client.query('UPDATE orders SET body = $2, ended_at = $3, tick_at = $4, push = CASE WHEN $3::timestamptz IS NULL THEN push END WHERE id = $1', [order.id, JSON.stringify(order), order.endedAt, nextTickAt(order)]);
}
