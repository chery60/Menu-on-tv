import { z } from 'zod';
import type { ApiResponse } from '@/lib/api-response';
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

/** The snapshot out of what is in storage, or null when there is none this version can read. */
export function snapshotFrom(text: string | null, clockText: string | null): OfflineSnapshot | null {
  const kept = parsed(keptSchema, text);
  if (!kept) return null;
  return { ...kept.snapshot, savedAt: parsed(clockSchema, clockText)?.savedAt ?? kept.snapshot.savedAt };
}

export const readSnapshot = (): OfflineSnapshot | null => snapshotFrom(read(SNAPSHOT_KEY), read(CLOCK_KEY));

/** Our clock, by the last time we were reached. Prices and sale times go by this, never by the device's own. */
export const counterNow = (): Date => new Date(Date.now() + (parsed(clockSchema, read(CLOCK_KEY))?.aheadMs ?? 0));

/** For signing out. Unsent sales stay. */
export function forgetSnapshot(): void {
  forgottenAt = performance.now();
  remove(SNAPSHOT_KEY);
}

/** `current`: this device has what we have now. `kept`: we were reached, but the old copy stays for now. */
export type Refreshed = 'current' | 'kept' | 'signed-out' | 'fault' | 'no-answer';

/**
 * Asks for the snapshot again and learns the time. `mayStore` is asked when it arrives: while an order we may already
 * have is still waiting here, a new list of unpaid orders would show that order twice.
 */
export async function refreshSnapshot(mayStore: (restaurantId: string) => boolean): Promise<Refreshed> {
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
  const isCurrent = !fresh || mayStore(fresh.restaurantId);
  try {
    if (fresh && isCurrent) write(SNAPSHOT_KEY, JSON.stringify({ etag: response.headers.get('etag'), snapshot: fresh }));
    write(CLOCK_KEY, JSON.stringify({ aheadMs, savedAt: isCurrent ? new Date(time).toISOString() : (readSnapshot()?.savedAt ?? new Date(time).toISOString()) }));
  } catch (error) {
    if (error instanceof StorageError) return 'kept';
    throw error;
  }
  return isCurrent ? 'current' : 'kept';
}
