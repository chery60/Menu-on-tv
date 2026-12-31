import type { OfflinePayment } from '../offline-contract';
import { keepSale, NOTE_PREFIX, noteSchema, SALE_PREFIX, sendSoon, type Note } from './sales';
import { counterNow, readSnapshot } from './snapshot';
import { keysFrom, parsed, read, remove, StorageError, write } from './storage';

/**
 * A payment on its way to us on a live page (MT-115). It is noted on this device before it goes and until it is
 * answered, so a page that is reloaded, closed or left in between doesn't lose it. The page holds a lock as long as it
 * waits, and the browser lets go of it with the page: a note nobody holds is a payment nobody waits for any more.
 * `useSales` has it as `paying`, so no page of this browser takes it again meanwhile.
 */

/** The server did answer, with an error of its own: Next marks those. */
export const isAnswer = (error: unknown): boolean => typeof error === 'object' && error !== null && 'digest' in error;

function note(sale: Omit<OfflinePayment, 'ref'>): void {
  const snapshot = readSnapshot();
  if (!snapshot) return;
  try {
    write(NOTE_PREFIX + sale.key, JSON.stringify({ restaurantId: snapshot.restaurantId, takenBy: snapshot.isOwner ? 'owner' : 'staff', madeById: snapshot.personId, sale } satisfies Note));
  } catch (error) {
    // Without room for the note the payment goes ahead all the same, as it always did.
    if (!(error instanceof StorageError)) throw error;
  }
}

/** We have it, since `recordedAt` by our clock. The orders on other pages, and in the snapshot, are older than that: until they are newer it still counts as paid. */
export function noteRecorded(key: string, recordedAt = counterNow().toISOString()): void {
  const noted = parsed(noteSchema, read(key));
  if (!noted) return;
  // Only its orders matter now. Without the rest it fits where the note did, however full the storage is.
  const sale = { ...noted.sale, key: '-', discount: null, payments: [] };
  try {
    write(key, JSON.stringify({ ...noted, sale, recordedAt } satisfies Note));
  } catch {
    // No room. We have it, so it can go.
    remove(key);
  }
}

/** Runs `pay` with the payment noted. The note goes when it is refused, or once `pay` has kept the payment itself, and says so when it is recorded. Without an answer it stays, and is picked up at once. */
export async function whileNoted<T>(sale: Omit<OfflinePayment, 'ref'>, pay: () => Promise<T>, isRecorded: (done: T) => boolean): Promise<T> {
  // An old browser can't tell whether a page still waits. The payment goes ahead without a note.
  if (!navigator.locks) return pay();
  const key = NOTE_PREFIX + sale.key;
  try {
    return await navigator.locks.request(key, async () => {
      note(sale);
      try {
        const done = await pay();
        if (isRecorded(done)) noteRecorded(key);
        else remove(key);
        return done;
      } catch (error) {
        if (isAnswer(error)) remove(key);
        throw error;
      }
    });
  } catch (error) {
    // Not before the lock is gone.
    if (read(key) !== null) sendSoon();
    throw error;
  }
}

/** Keeps every payment nobody waits for any more as a sale that was tried: we may have it, and its key makes it count once. Gives back those it couldn't keep: someone has to know. */
export async function keepLostPayments(): Promise<readonly string[]> {
  const unkept: string[] = [];
  for (const key of keysFrom(NOTE_PREFIX)) {
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      const text = lock && read(key);
      if (!text) return;
      const id = key.slice(NOTE_PREFIX.length);
      const lost = parsed(noteSchema, text);
      if (lost?.recordedAt) return;
      try {
        // One this version can't read shows as such, for an owner.
        if (!lost) {
          if (read(SALE_PREFIX + id) === null) write(SALE_PREFIX + id, text);
        } else if (!(await keepSale(lost.sale, { ...lost, tried: true })).ok) return void unkept.push(id);
        remove(key);
      } catch (error) {
        // No room for both: the note stays, and is asked for again soon.
        if (!(error instanceof StorageError)) throw error;
      }
    });
  }
  return unkept;
}
