import { z } from 'zod';
import { markLocked } from '@/features/counter/cookie';
import type { ApiResponse } from '@/lib/api-response';
import { FORGET_MS } from '../lifecycle';
import { NOBODY_IN, offlineSnapshotSchema, SERVER_TIME_HEADER, type OfflineSend, type OfflineSnapshot } from '../offline-contract';
import { forgottenMark, isForgetting, LOCKED_KEY, PICKED_KEY, SNAPSHOT_KEY } from './forget';
import { parsed, read, remembering, remove, StorageError, write } from './storage';

/** The menu, tables and unpaid orders this device takes along, and how far its clock is from ours (MT-115). */

export const SALES_API = '/api/studio/offline';
export const CLOCK_KEY = 'menuontv.counter.clock';
/** Another value each time someone came in or went out at a shared counter: what was asked for before that is for someone else. */
const PERSON_KEY = 'menuontv.counter.person';
const TIMEOUT_MS = 15_000;

const keptSchema = z.object({ etag: z.string().nullable(), snapshot: offlineSnapshotSchema });
type Kept = z.infer<typeof keptSchema>;
const keptFrom = remembering((text: string | null) => parsed(keptSchema, text));
/** `aheadMs`: what to add to this device's clock to get ours. `savedAt`: when the snapshot was last known to be current, by ours. */
const clockSchema = z.object({ aheadMs: z.number(), savedAt: z.string() });

/** Without the guests' notes that are as old as the server keeps them (D3). */
const withoutOldNotes = (unpaid: OfflineSnapshot['unpaid'], now: number): OfflineSnapshot['unpaid'] =>
  unpaid.map((order) => (now - Date.parse(order.placedAt) < FORGET_MS ? order : { ...order, lines: order.lines.map((line) => ({ ...line, note: undefined })) }));

/** The snapshot for whoever is at the device. `pickedAfter`: they were picked by name, after these. */
export type SnapshotHere = OfflineSnapshot & Pick<OfflineSend, 'pickedAfter'>;

const pickedSchema = z.array(z.string()).min(1);

/** With the one picked last, who may only do what everyone since the last PIN may: else a cashier could pick a manager's name. They give no discount: that only counts for the last one in with a PIN. */
function asPicked(snapshot: OfflineSnapshot, picked: readonly string[] | null): SnapshotHere {
  if (!picked || !snapshot.counter) return snapshot;
  const { people } = snapshot.counter;
  const all = picked.map((id) => people.find((person) => person.id === id));
  return {
    ...snapshot,
    personId: picked.at(-1),
    pickedAfter: [snapshot.personId ?? null, ...picked.slice(0, -1)],
    isOwner: false,
    canDiscount: false,
    canSortOut: snapshot.canSortOut === true && all.every((person) => person?.canSortOut),
  };
}

/** The snapshot out of what is in storage, or null when there is none this version can read. */
export function snapshotFrom(text: string | null, clockText: string | null, pickedText: string | null): SnapshotHere | null {
  const kept = keptFrom(text);
  if (!kept) return null;
  const clock = parsed(clockSchema, clockText);
  const snapshot = { ...kept.snapshot, savedAt: clock?.savedAt ?? kept.snapshot.savedAt, unpaid: withoutOldNotes(kept.snapshot.unpaid, Date.now() + (clock?.aheadMs ?? 0)) };
  return asPicked(snapshot, parsed(pickedSchema, pickedText));
}

export const readSnapshot = (): SnapshotHere | null => snapshotFrom(read(SNAPSHOT_KEY), read(CLOCK_KEY), read(PICKED_KEY));

/** Whose sale it is, as it is kept and sent. */
export const soldBy = ({ restaurantId, isOwner, personId, pickedAfter, counter }: SnapshotHere) => ({ restaurantId, takenBy: isOwner ? ('owner' as const) : ('staff' as const), madeById: personId, pickedAfter, counterId: counter?.id });

/** At a shared counter without internet, where nobody can check a PIN: this person is at it from now on. Throws a `StorageError` when there is no room to note it. */
export function pickByName(userId: string): void {
  // First: whoever had the PIN is out from here on, also when there is no room for the name.
  markLocked();
  const picked = parsed(pickedSchema, read(PICKED_KEY)) ?? [];
  write(PICKED_KEY, JSON.stringify([...picked.filter((id) => id !== userId), userId]));
}

export const isPicked = (): boolean => read(PICKED_KEY) !== null;

/** Whoever is signed in may sort out a sale, and allow a discount there, by the copy on this device. A copy from before 2027 only says who is an owner. */
export function canSortOut(): boolean {
  const snapshot = readSnapshot();
  return snapshot?.canSortOut ?? snapshot?.isOwner ?? false;
}

/** The same by the server, which knows who is signed in now. False too when it can't be reached, or the answer isn't ours: a café's Wi-Fi page says 200 as well. */
export async function maySortOut(): Promise<boolean> {
  try {
    const response = await fetch(SALES_API, { method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok && ((await response.json()) as { readonly success?: unknown } | null)?.success === true;
  } catch {
    return false;
  }
}

/** Our clock, by the last time we were reached. Prices and sale times go by this, never by the device's own. */
export const counterNow = (): Date => new Date(Date.now() + (parsed(clockSchema, read(CLOCK_KEY))?.aheadMs ?? 0));

/** Takes something out of the copy on this device. */
function trim(change: (kept: Kept) => Kept): void {
  const kept = keptFrom(read(SNAPSHOT_KEY));
  if (!kept) return;
  const next = JSON.stringify(change(kept));
  if (next === JSON.stringify(kept)) return;
  try {
    write(SNAPSHOT_KEY, next);
  } catch (error) {
    // A shorter text fits wherever the longer one did, so the storage is blocked. Asked again soon.
    if (!(error instanceof StorageError)) throw error;
  }
}

/** Takes the old notes out of the storage too, not only out of what is read from it. */
export const forgetOldNotes = (): void => trim((kept) => ({ ...kept, snapshot: { ...kept.snapshot, unpaid: withoutOldNotes(kept.snapshot.unpaid, counterNow().getTime()) } }));

const NO_RIGHTS = { canDiscount: false, isOwner: false, canSortOut: false };

/** We said nobody is signed in: the menu stays, to sell from in a cut, but not what only someone signed in may see or do. Without its tag, so the next sign-in gets all of it again. */
function keepOnlyMenu(): void {
  remove(PICKED_KEY);
  remove(LOCKED_KEY);
  // It was a shared counter until an owner stopped it. What is still sold on it says so; the names go.
  trim(({ snapshot }) => ({ etag: null, snapshot: { ...snapshot, unpaid: [], ...NO_RIGHTS, personId: undefined, counter: snapshot.counter && { ...snapshot.counter, people: [] } } }));
}

/** Someone is signed in who may not sell. Nothing the device has goes, but they don't get the rights of whoever was here before. Without its tag, as above. */
export const keepWithoutRights = (): void => trim(({ snapshot }) => ({ etag: null, snapshot: { ...snapshot, ...NO_RIGHTS, personId: undefined } }));

/** After a 401, by its `code`. A shared counter that nobody is in at keeps the unpaid orders and the names: in a cut someone goes on from them. */
export const noteSignedOut = (code: unknown): void => (code === NOBODY_IN ? keepWithoutRights() : keepOnlyMenu());

/** Someone came in with a PIN, or went out: nothing here is for whoever was there before. */
export function forgetPerson(): void {
  remove(PICKED_KEY);
  try {
    write(PERSON_KEY, crypto.randomUUID());
  } catch (error) {
    // Blocked storage keeps nobody's rights either.
    if (!(error instanceof StorageError)) throw error;
  }
  keepWithoutRights();
}

/** Another one as soon as someone else is here, or the same person comes back. */
export const visitHere = (): string => JSON.stringify([forgottenMark(), read(PERSON_KEY), readSnapshot()?.personId]);

/** `current`: this device has what we have now. `kept`: we were reached, but there was no room for it, so the old copy stays. */
export type Refreshed = 'current' | 'kept' | 'signed-out' | 'not-allowed' | 'fault' | 'no-answer';

/** Asks for the snapshot again and learns the time. */
export async function refreshSnapshot(): Promise<Refreshed> {
  if (isForgetting()) return 'signed-out';
  const mark = forgottenMark();
  const person = read(PERSON_KEY);
  // A copy this version can't read is asked for whole, or "unchanged" would leave it like that.
  const etag = keptFrom(read(SNAPSHOT_KEY))?.etag;
  const askedAt = performance.now();
  let response: Response;
  let body: (ApiResponse<unknown> & { readonly code?: unknown }) | null;
  try {
    response = await fetch(SALES_API, { cache: 'no-store', redirect: 'error', headers: etag ? { 'If-None-Match': etag } : {}, signal: AbortSignal.timeout(TIMEOUT_MS) });
    // A 401 counts whatever its page says; only ours has a code.
    if (response.status === 401) body = (await response.json().catch(() => null)) as typeof body;
    else body = response.status === 200 ? ((await response.json()) as ApiResponse<unknown>) : null;
  } catch {
    return 'no-answer';
  }
  const isSomeoneElse = (): boolean => read(PERSON_KEY) !== person;
  if (response.status === 401) {
    // Someone came in while this was on its way. It was about nobody, and isn't any more.
    if (isSomeoneElse()) return 'kept';
    noteSignedOut(body?.code);
    return 'signed-out';
  }
  if (response.status === 403) {
    keepWithoutRights();
    return 'not-allowed';
  }
  const time = Date.parse(response.headers.get(SERVER_TIME_HEADER) ?? '');
  const fresh = offlineSnapshotSchema.safeParse(body?.data).data;
  if (Number.isNaN(time) || (response.status !== 304 && !fresh)) return 'fault';
  // Signed out while this was on its way, here or in another tab.
  const isSignedOut = (): boolean => forgottenMark() !== mark;
  if (isSignedOut()) return 'signed-out';
  if (isSomeoneElse()) return 'kept';

  const aheadMs = Math.round(time - (Date.now() - (performance.now() - askedAt) / 2));
  try {
    if (fresh) write(SNAPSHOT_KEY, JSON.stringify({ etag: response.headers.get('etag'), snapshot: fresh }));
    if (isSignedOut()) {
      remove(SNAPSHOT_KEY);
      return 'signed-out';
    }
    if (isSomeoneElse()) {
      keepWithoutRights();
      return 'kept';
    }
    // Someone signed in here as on any device: it isn't a counter any more.
    if (fresh && !fresh.counter) remove(LOCKED_KEY);
    write(CLOCK_KEY, JSON.stringify({ aheadMs, savedAt: new Date(time).toISOString() }));
  } catch (error) {
    if (error instanceof StorageError) return 'kept';
    throw error;
  }
  return 'current';
}
