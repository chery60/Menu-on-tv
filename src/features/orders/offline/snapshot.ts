import { z } from 'zod';
import type { ApiResponse } from '@/lib/api-response';
import { FORGET_MS } from '../lifecycle';
import { offlineSnapshotSchema, SERVER_TIME_HEADER, type OfflineSnapshot } from '../offline-contract';
import { parsed, read, remove, StorageError, write } from './storage';

/** The menu, tables and unpaid orders this device takes along, and how far its clock is from ours (MT-115). */

export const SALES_API = '/api/studio/offline';
export const SNAPSHOT_KEY = 'menuontv.counter.snapshot';
export const CLOCK_KEY = 'menuontv.counter.clock';
const TIMEOUT_MS = 15_000;
/** Longer than signing out takes, so a refresh in the middle of it doesn't bring the menu back. */
const FORGOTTEN_MS = 10_000;

const keptSchema = z.object({ etag: z.string().nullable(), snapshot: offlineSnapshotSchema });
/** `aheadMs`: what to add to this device's clock to get ours. `savedAt`: when the snapshot was last known to be current, by ours. */
const clockSchema = z.object({ aheadMs: z.number(), savedAt: z.string() });

let forgottenAt = -Infinity;

/** Without the guests' notes that are as old as the server keeps them (D3). */
const withoutOldNotes = (unpaid: OfflineSnapshot['unpaid'], now: number): OfflineSnapshot['unpaid'] =>
  unpaid.map((order) => (now - Date.parse(order.placedAt) < FORGET_MS ? order : { ...order, lines: order.lines.map((line) => ({ ...line, note: undefined })) }));

/** The snapshot out of what is in storage, or null when there is none this version can read. */
export function snapshotFrom(text: string | null, clockText: string | null): OfflineSnapshot | null {
  const kept = parsed(keptSchema, text);
  if (!kept) return null;
  const clock = parsed(clockSchema, clockText);
  return { ...kept.snapshot, savedAt: clock?.savedAt ?? kept.snapshot.savedAt, unpaid: withoutOldNotes(kept.snapshot.unpaid, Date.now() + (clock?.aheadMs ?? 0)) };
}

export const readSnapshot = (): OfflineSnapshot | null => snapshotFrom(read(SNAPSHOT_KEY), read(CLOCK_KEY));

/** Our clock, by the last time we were reached. Prices and sale times go by this, never by the device's own. */
export const counterNow = (): Date => new Date(Date.now() + (parsed(clockSchema, read(CLOCK_KEY))?.aheadMs ?? 0));

/** Takes the old notes out of the storage too, not only out of what is read from it. */
export function forgetOldNotes(): void {
  const kept = parsed(keptSchema, read(SNAPSHOT_KEY));
  if (!kept) return;
  const unpaid = withoutOldNotes(kept.snapshot.unpaid, counterNow().getTime());
  if (JSON.stringify(unpaid) === JSON.stringify(kept.snapshot.unpaid)) return;
  try {
    write(SNAPSHOT_KEY, JSON.stringify({ ...kept, snapshot: { ...kept.snapshot, unpaid } }));
  } catch (error) {
    // A shorter text fits wherever the longer one did, so the storage is blocked. Asked again soon.
    if (!(error instanceof StorageError)) throw error;
  }
}

/** For signing out. Unsent sales stay. */
export function forgetSnapshot(): void {
  forgottenAt = performance.now();
  remove(SNAPSHOT_KEY);
}

/** `current`: this device has what we have now. `kept`: we were reached, but there was no room for it, so the old copy stays. */
export type Refreshed = 'current' | 'kept' | 'signed-out' | 'fault' | 'no-answer';

/** Asks for the snapshot again and learns the time. */
export async function refreshSnapshot(): Promise<Refreshed> {
  if (performance.now() - forgottenAt < FORGOTTEN_MS) return 'signed-out';
  const before = read(SNAPSHOT_KEY);
  // A copy this version can't read is asked for whole, or "unchanged" would leave it like that.
  const etag = parsed(keptSchema, before)?.etag;
  const askedAt = performance.now();
  let response: Response;
  let body: ApiResponse<unknown> | null;
  try {
    response = await fetch(SALES_API, { cache: 'no-store', redirect: 'error', headers: etag ? { 'If-None-Match': etag } : {}, signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = response.status === 200 ? ((await response.json()) as ApiResponse<unknown>) : null;
  } catch {
    return 'no-answer';
  }
  if (response.status === 401) return 'signed-out';
  const time = Date.parse(response.headers.get(SERVER_TIME_HEADER) ?? '');
  const fresh = offlineSnapshotSchema.safeParse(body?.data).data;
  if (Number.isNaN(time) || (response.status !== 304 && !fresh)) return 'fault';
  // Signed out while this was on its way.
  if (before !== null && read(SNAPSHOT_KEY) === null) return 'signed-out';

  const aheadMs = Math.round(time - (Date.now() - (performance.now() - askedAt) / 2));
  try {
    if (fresh) write(SNAPSHOT_KEY, JSON.stringify({ etag: response.headers.get('etag'), snapshot: fresh }));
    write(CLOCK_KEY, JSON.stringify({ aheadMs, savedAt: new Date(time).toISOString() }));
  } catch (error) {
    if (error instanceof StorageError) return 'kept';
    throw error;
  }
  return 'current';
}
