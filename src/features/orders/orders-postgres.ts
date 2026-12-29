import type { DocumentClient, DocumentPool } from '@/lib/document-store';
import { inTurn } from '@/lib/in-turn';
import { logger } from '@/lib/logger';
import type { CheckIns } from './board';
import { DELETE_AFTER_MS, nextTickAt, refundPaise, tick } from './lifecycle';
import { admit, type Change, type OrdersRepository, type PlaceOutcome, type PlaceRequest } from './orders-repository';
import { pushTargetSchema, type PushTarget } from './push-target';
import { ORDER_RATE_WINDOW_MS, orderSchema, type Order, type OrderState } from './schema';

/** How many orders are closed or cleared in one transaction. */
const SWEEP_BATCH = 200;

const toOrder = (row: Record<string, unknown>): Order => orderSchema.parse(row.body);

/** Orders in Netlify Database. Placing takes a lock per restaurant; a move locks its own rows. */
export class PostgresOrdersRepository implements OrdersRepository {
  constructor(private readonly pool: DocumentPool) {}

  async place(request: PlaceRequest, now: Date): Promise<PlaceOutcome> {
    const { order, secretHash } = request;
    const outcome = await this.transaction(async (client): Promise<PlaceOutcome> => {
      // One placement at a time per restaurant, across server instances, until this transaction ends.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`orders/${order.restaurantId}`]);
      const existing = await client.query('SELECT body FROM orders WHERE secret_hash = $1', [secretHash]);
      if (existing.rows.length > 0) return { ok: true, order: tick(toOrder(existing.rows[0]), now) };
      const open = await client.query('SELECT body FROM orders WHERE restaurant_id = $1 AND ended_at IS NULL', [order.restaurantId]);
      const highest = await client.query('SELECT COALESCE(MAX(number), 0) AS number FROM orders WHERE restaurant_id = $1 AND business_day = $2', [order.restaurantId, order.businessDay]);
      const recent = await client.query(`SELECT COUNT(*) AS count FROM orders WHERE restaurant_id = $1 AND placed_at > $2 AND body->>'sourceId' = $3 AND NOT (body->>'test')::boolean`, [
        order.restaurantId,
        new Date(now.getTime() - ORDER_RATE_WINDOW_MS).toISOString(),
        order.sourceId,
      ]);
      const admitted = admit(request, { orders: open.rows.map((row) => tick(toOrder(row), now)), highestToday: Number(highest.rows[0].number), recent: Number(recent.rows[0].count) });
      if (!admitted.ok) return admitted;
      await client.query('INSERT INTO orders (id, restaurant_id, secret_hash, business_day, number, placed_at, tick_at, body) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
        order.id,
        order.restaurantId,
        secretHash,
        order.businessDay,
        admitted.order.number,
        order.placedAt,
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
      `SELECT body FROM orders WHERE restaurant_id = $1 AND ended_at IS NOT NULL AND body->>'paidAt' IS NOT NULL AND (body->>'state' <> 'completed' OR body->'lines' @> '[{"state":"unavailable"}]')`,
      [restaurantId],
    );
    return rows.map((row) => tick(toOrder(row), now)).filter((order) => refundPaise(order) > 0);
  }

  async change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date): Promise<readonly Change[]> {
    const changes = await this.transaction(async (client) => {
      // Always locked in the same order, so two displays moving the same orders wait for each other and never deadlock.
      const { rows } = await client.query('SELECT body, push FROM orders WHERE restaurant_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE', [restaurantId, orderIds]);
      const made = rows.map((row): Change => {
        const before = tick(toOrder(row), now);
        return { before, after: change(before), push: row.push ? pushTargetSchema.parse(row.push) : null };
      });
      for (const { before, after } of made) if (after !== before) await save(client, after);
      return made;
    });
    await this.sweepQuietly(now);
    return changes;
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
    return this.transaction(async (client) => {
      await client.query('DELETE FROM orders WHERE placed_at <= $1', [oldest]);
      await client.query('DELETE FROM device_checkins WHERE seen_at <= $1', [oldest]);
      // Rows another write holds are left for the next sweep.
      const { rows } = await client.query('SELECT id, body FROM orders WHERE tick_at <= $1 ORDER BY tick_at LIMIT $2 FOR UPDATE SKIP LOCKED', [now.toISOString(), SWEEP_BATCH]);
      for (const row of rows) {
        const order = orderSchema.safeParse(row.body);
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

  /** After an order write: one batch, so a guest never waits for a long one. The order is already saved, so a failure is only logged. */
  private async sweepQuietly(now: Date): Promise<void> {
    await this.sweepBatch(now).catch((error: unknown) => logger.error('orders.sweep_failed', error));
  }

  /** Queued within this server instance, as the document store is; the locks above hold across instances. */
  private transaction<R>(run: (client: DocumentClient) => Promise<R>): Promise<R> {
    return inTurn('orders', async () => {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const result = await run(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    });
  }
}

/** The one place an order's row is rewritten: the ready alert's address goes when the order ends. */
async function save(client: DocumentClient, order: Order): Promise<void> {
  await client.query('UPDATE orders SET body = $2, ended_at = $3, tick_at = $4, push = CASE WHEN $3::timestamptz IS NULL THEN push END WHERE id = $1', [order.id, JSON.stringify(order), order.endedAt, nextTickAt(order)]);
}
