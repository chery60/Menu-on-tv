import type { DocumentPool } from '@/lib/document-store';
import { playsIn } from './checks';
import { MAX_RUNS_PER_HOUR, oldestKept, type PlaysRepository } from './plays-repository';
import { playedHourSchema, type PlayedHour } from './schema';

const toIso = (value: unknown): string => new Date(value as string | Date).toISOString();

const toHour = (row: Record<string, unknown>): PlayedHour =>
  playedHourSchema.parse({ restaurantId: row.restaurant_id, screenId: row.screen_id, linkId: row.link_id, linkMadeAt: toIso(row.link_made_at), run: row.run_id, hour: toIso(row.hour), slides: row.slides });

/** What TVs played, in Postgres (ADR-018). */
export class PostgresPlaysRepository implements PlaysRepository {
  constructor(private readonly pool: DocumentPool) {}

  /** One statement, in key order, so two beats that carry the same hours can't hold each other up. */
  async save(hours: readonly PlayedHour[]): Promise<number> {
    const sent = hours.map(({ restaurantId, screenId, linkId, linkMadeAt, run, hour, slides }) => ({ link_id: linkId, hour, run_id: run, restaurant_id: restaurantId, screen_id: screenId, link_made_at: linkMadeAt, plays: playsIn(slides), slides }));
    const { rows } = await this.pool.query(
      `WITH sent AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb) AS s (link_id text, hour timestamptz, run_id text, restaurant_id text, screen_id text, link_made_at timestamptz, plays int, slides jsonb)
       ), known AS (
         SELECT sent.*, EXISTS (SELECT 1 FROM plays p WHERE p.link_id = sent.link_id AND p.hour = sent.hour AND p.run_id = sent.run_id) AS is_kept FROM sent
       ), numbered AS (
         SELECT *, row_number() OVER (PARTITION BY link_id, hour, is_kept ORDER BY run_id) AS place FROM known
       ), allowed AS (
         SELECT * FROM numbered WHERE is_kept OR place + (SELECT count(*) FROM plays p WHERE p.link_id = numbered.link_id AND p.hour = numbered.hour) <= $2
       ), written AS (
         INSERT INTO plays (link_id, hour, run_id, restaurant_id, screen_id, link_made_at, plays, slides)
         SELECT DISTINCT ON (link_id, hour, run_id) link_id, hour, run_id, restaurant_id, screen_id, link_made_at, plays, slides FROM allowed ORDER BY link_id, hour, run_id, plays DESC
         ON CONFLICT (link_id, hour, run_id) DO UPDATE SET plays = EXCLUDED.plays, slides = EXCLUDED.slides WHERE plays.plays < EXCLUDED.plays
       )
       SELECT (SELECT count(*) FROM sent) - (SELECT count(*) FROM allowed) AS over_limit`,
      [JSON.stringify(sent), MAX_RUNS_PER_HOUR],
    );
    return Number(rows[0].over_limit);
  }

  async read(restaurantId: string, from: Date): Promise<readonly PlayedHour[]> {
    const { rows } = await this.pool.query('SELECT * FROM plays WHERE restaurant_id = $1 AND hour >= $2', [restaurantId, from.toISOString()]);
    return rows.map(toHour);
  }

  async total(restaurantId: string, from: Date): Promise<number> {
    const { rows } = await this.pool.query('SELECT coalesce(sum(plays), 0) AS plays FROM plays WHERE restaurant_id = $1 AND hour >= $2', [restaurantId, from.toISOString()]);
    return Number(rows[0].plays);
  }

  async sweep(now: Date): Promise<void> {
    await this.pool.query('DELETE FROM plays WHERE hour < $1', [oldestKept(now)]);
  }

  async removeRestaurant(restaurantId: string): Promise<void> {
    await this.pool.query('DELETE FROM plays WHERE restaurant_id = $1', [restaurantId]);
  }
}
