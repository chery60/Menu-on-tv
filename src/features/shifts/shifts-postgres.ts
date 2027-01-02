import type { DocumentClient, DocumentPool } from '@/lib/document-store';
import { sideLanes } from '@/lib/side-lanes';
import { inTransaction } from '@/lib/transaction';
import type { Addition, Saved, ShiftsRepository } from './repository';
import { savedShiftSchema, type Shift } from './schema';

type Row = Record<string, unknown>;

const time = (value: unknown): string => new Date(value as string | Date).toISOString();

const SHIFT = `id, number, start_paise, started_at, key, done_by, passed_over, (SELECT to_jsonb(n) FROM shifts n WHERE n.restaurant_id = shifts.restaurant_id AND n.number = shifts.number + 1) AS next, (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.id), '[]') FROM shift_entries e WHERE e.shift_id = shifts.id) AS entries`;

const toSaved = ({ entries = [], ...row }: Row) =>
  savedShiftSchema.parse({
    id: row.id,
    number: row.number,
    startPaise: Number(row.start_paise),
    startedAt: time(row.started_at),
    key: row.key,
    by: row.done_by,
    passedOver: row.passed_over,
    entries: (entries as Row[]).map((entry) => ({ ...entry, id: String(entry.id), at: time(entry.at), by: entry.done_by })),
  });

const toShift = ({ next, ...row }: Row): Shift => ({ ...toSaved(row), next: next ? toSaved(next as Row) : null });

const newest = async (client: DocumentClient, restaurantId: string, before: number | null, limit: number): Promise<readonly Shift[]> =>
  (await client.query(`SELECT ${SHIFT} FROM shifts WHERE restaurant_id = $1 AND ($2::int IS NULL OR number < $2) ORDER BY number DESC LIMIT $3`, [restaurantId, before, limit])).rows.map(toShift);

async function insert(client: DocumentClient, restaurantId: string, number: number, added: Addition): Promise<void> {
  if (added.kind === 'start') {
    await client.query('INSERT INTO shifts (id, restaurant_id, number, start_paise, started_at, key, done_by, passed_over) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [added.id, restaurantId, number, added.paise, added.at, added.key, JSON.stringify(added.by), added.passedOver && JSON.stringify(added.passedOver)]);
    return;
  }
  const [turn, record] = added.kind === 'count' ? [added.turn, JSON.stringify(added.record)] : [null, null];
  await client.query('INSERT INTO shift_entries (restaurant_id, shift_id, kind, paise, note, turn, record, at, key, done_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [restaurantId, added.shiftId, added.kind, added.paise, added.note, turn, record, added.at, added.key, JSON.stringify(added.by)]);
}

/** Shifts in Netlify Database. The lock is their own: nothing that sells ever waits for it. */
export class PostgresShiftsRepository implements ShiftsRepository {
  constructor(private readonly pool: DocumentPool) {}

  async latest(restaurantId: string): Promise<Shift | null> {
    return (await newest(this.pool, restaurantId, null, 1))[0] ?? null;
  }

  async find(restaurantId: string, shiftId: string): Promise<Shift | null> {
    const { rows } = await this.pool.query(`SELECT ${SHIFT} FROM shifts WHERE restaurant_id = $1 AND id = $2`, [restaurantId, shiftId]);
    return rows.length > 0 ? toShift(rows[0]) : null;
  }

  list(restaurantId: string, before: number | null, limit: number): Promise<readonly Shift[]> {
    return newest(this.pool, restaurantId, before, limit);
  }

  add(restaurantId: string, key: string, decide: (latest: Shift | null) => Promise<Addition>): Promise<Saved | null> {
    return sideLanes.run(`shifts/${restaurantId}`, () =>
      inTransaction(this.pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`shifts/${restaurantId}`]);
        const { rows } = await client.query(`SELECT 'start' AS kind, start_paise AS paise FROM shifts WHERE restaurant_id = $1 AND key = $2 UNION ALL SELECT kind, paise FROM shift_entries WHERE restaurant_id = $1 AND key = $2`, [restaurantId, key]);
        if (rows.length > 0) return { kind: rows[0].kind as Saved['kind'], paise: Number(rows[0].paise) };
        const [latest = null] = await newest(client, restaurantId, null, 1);
        await insert(client, restaurantId, (latest?.number ?? 0) + 1, await decide(latest));
        return null;
      }),
    );
  }
}
