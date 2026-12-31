import type { DocumentClient, DocumentPool } from '@/lib/document-store';
import { Lanes } from '@/lib/lanes';
import { inTransaction } from '@/lib/transaction';
import type { Following, History, RecordOutcome, StockLedger } from './ledger';
import { book, compareOrders, isSameRecord, newerCounts, type Booked, type Level, type Levels, type MadeMovement, type RecordMovement, type RecordRequest } from './movements';

type Row = Record<string, unknown>;

/**
 * Stock's own turns on this server, apart from the orders' ones, so it never keeps an order waiting. Two restaurants at
 * once, and each may read its orders on a second connection: with the orders' six, that is all of the pool's ten at worst.
 */
const lanes = new Lanes({ width: 2, depth: 100, waitMs: 6_000 });

/** One at a time per restaurant, across server instances, until the transaction ends. */
const holdStock = (client: DocumentClient, restaurantId: string): Promise<unknown> => client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`stock/${restaurantId}`]);

const time = (value: unknown): string => new Date(value as string | Date).toISOString();

const MADE = 'ingredient_id, order_id, line_id, portions, amount, at, business_day::text AS day, settled';
const toMade = (row: Row): MadeMovement => ({
  kind: 'made',
  ingredientId: String(row.ingredient_id),
  orderId: String(row.order_id),
  lineId: String(row.line_id),
  portions: Number(row.portions),
  amount: Number(row.amount),
  at: time(row.at),
  day: String(row.day),
  settled: Boolean(row.settled),
});

const RECORD = 'id, kind, ingredient_id, amount, at, business_day::text AS day, key, user_id, user_role';
const toRecord = (row: Row): RecordMovement & { readonly id: string } => ({
  id: String(row.id),
  kind: row.kind as RecordMovement['kind'],
  ingredientId: String(row.ingredient_id),
  amount: Number(row.amount),
  at: time(row.at),
  day: String(row.day),
  key: String(row.key),
  by: { userId: String(row.user_id), role: row.user_role as RecordMovement['by']['role'] },
});

const toLevel = ({ level, counted, counted_at }: Row): Level => (level === null ? { level: null, counted: null } : { level: Number(level), counted: { amount: Number(counted), at: time(counted_at) } });

async function readLevels(client: DocumentClient, restaurantId: string): Promise<Levels> {
  const { rows } = await client.query('SELECT ingredient_id, level, counted, counted_at FROM stock_levels WHERE restaurant_id = $1', [restaurantId]);
  return new Map(rows.map((row) => [String(row.ingredient_id), toLevel(row)]));
}

async function save(client: DocumentClient, restaurantId: string, { movements, levels }: Booked): Promise<void> {
  const rows = movements.map((movement) =>
    movement.kind === 'made'
      ? { ...movement, ingredient_id: movement.ingredientId, order_id: movement.orderId, line_id: movement.lineId }
      : { ...movement, ingredient_id: movement.ingredientId, settled: false, user_id: movement.by.userId, user_role: movement.by.role },
  );
  await client.query(
    `INSERT INTO stock_movements (restaurant_id, ingredient_id, kind, amount, at, business_day, settled, order_id, line_id, portions, key, user_id, user_role)
    SELECT $1, ingredient_id, kind, amount, at, day, settled, order_id, line_id, portions, key, user_id, user_role
    FROM jsonb_to_recordset($2::jsonb) AS m(ingredient_id text, kind text, amount bigint, at timestamptz, day date, settled boolean, order_id text, line_id text, portions integer, key text, user_id text, user_role text)`,
    [restaurantId, JSON.stringify(rows)],
  );
  await client.query(
    `INSERT INTO stock_levels (restaurant_id, ingredient_id, level, counted, counted_at)
    SELECT $1, ingredient_id, level, counted, counted_at FROM jsonb_to_recordset($2::jsonb) AS l(ingredient_id text, level bigint, counted bigint, counted_at timestamptz)
    ON CONFLICT (restaurant_id, ingredient_id) DO UPDATE SET level = EXCLUDED.level, counted = EXCLUDED.counted, counted_at = EXCLUDED.counted_at`,
    [restaurantId, JSON.stringify([...levels].map(([id, { level, counted }]) => ({ ingredient_id: id, level, counted: counted?.amount ?? null, counted_at: counted?.at ?? null })))],
  );
}

/** Stock in Netlify Database. */
export class PostgresStockLedger implements StockLedger {
  constructor(private readonly pool: DocumentPool) {}

  levels(restaurantId: string): Promise<Levels> {
    return readLevels(this.pool, restaurantId);
  }

  async history(restaurantId: string, ingredientId: string, fromDay: string): Promise<History> {
    const range = [restaurantId, ingredientId, fromDay];
    const [used, records] = await Promise.all([
      this.pool.query(`SELECT business_day::text AS day, -SUM(amount) AS amount FROM stock_movements WHERE restaurant_id = $1 AND ingredient_id = $2 AND business_day >= $3 AND kind = 'made' GROUP BY business_day HAVING SUM(amount) <> 0`, range),
      this.pool.query(`SELECT ${RECORD} FROM stock_movements WHERE restaurant_id = $1 AND ingredient_id = $2 AND business_day >= $3 AND kind <> 'made' ORDER BY stock_movements.id DESC`, range),
    ]);
    return { used: used.rows.map(({ day, amount }) => ({ day: String(day), amount: Number(amount) })), records: records.rows.map(toRecord) };
  }

  record(restaurantId: string, request: RecordRequest): Promise<RecordOutcome> {
    return this.holding(restaurantId, async (client) => {
      const { rows } = await client.query(`SELECT ${RECORD} FROM stock_movements WHERE restaurant_id = $1 AND key = $2`, [restaurantId, request.movements[0].key]);
      if (rows.length > 0) return { status: isSameRecord(rows.map(toRecord), request.movements) ? 'saved' : 'different' };
      const levels = await readLevels(client, restaurantId);
      const counts = newerCounts(request, levels);
      if (counts.length > 0) return { status: 'newer', counts };
      await save(client, restaurantId, book(request.movements, levels));
      return { status: 'saved' };
    });
  }

  follow(restaurantId: string, read: () => Promise<Following>): Promise<number> {
    return this.holding(restaurantId, async (client) => {
      const { orders, recipes, dayOf } = await read();
      const { rows } = await client.query(`SELECT ${MADE} FROM stock_movements WHERE restaurant_id = $1 AND order_id = ANY($2)`, [restaurantId, orders.map(({ id }) => id)]);
      const changes = compareOrders(orders, rows.map(toMade), recipes, dayOf);
      if (changes.length > 0) await save(client, restaurantId, book(changes, await readLevels(client, restaurantId)));
      return changes.length;
    });
  }

  private holding<R>(restaurantId: string, run: (client: DocumentClient) => Promise<R>): Promise<R> {
    return lanes.run(restaurantId, () =>
      inTransaction(this.pool, async (client) => {
        await holdStock(client, restaurantId);
        return run(client);
      }),
    );
  }
}
