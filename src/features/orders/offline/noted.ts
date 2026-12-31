import { z } from 'zod';
import { offlinePaymentSchema, type OfflinePayment } from '../offline-contract';
import { keepSale, SALE_PREFIX, sendSoon } from './sales';
import { readSnapshot } from './snapshot';
import { keysFrom, parsed, read, remove, StorageError, write } from './storage';

/**
 * A payment on its way to us on a live page (MT-115). It is noted on this device before it goes and until it is
 * answered, so a page that is reloaded, closed or left in between doesn't lose it. The page holds a lock as long as it
 * waits, and the browser lets go of it with the page: a note nobody holds is a payment nobody waits for any more.
 */

export const NOTE_PREFIX = 'menuontv.paying.';

/** Without a reference: most are answered, and use none up. */
const noteSchema = z.object({ restaurantId: z.string(), takenBy: z.enum(['owner', 'staff']), sale: offlinePaymentSchema.omit({ ref: true }) });
type Note = z.infer<typeof noteSchema>;

/** The server did answer, with an error of its own: Next marks those. */
export const isAnswer = (error: unknown): boolean => typeof error === 'object' && error !== null && 'digest' in error;

function note(sale: Omit<OfflinePayment, 'ref'>): void {
  const snapshot = readSnapshot();
  if (!snapshot) return;
  try {
    write(NOTE_PREFIX + sale.key, JSON.stringify({ restaurantId: snapshot.restaurantId, takenBy: snapshot.isOwner ? 'owner' : 'staff', sale } satisfies Note));
  } catch (error) {
    // Without room for the note the payment goes ahead all the same, as it always did.
    if (!(error instanceof StorageError)) throw error;
  }
}

/** Runs `pay` with the payment noted. The note goes with an answer, or once `pay` has kept the payment itself. Without either it stays, and is picked up at once. */
export async function whileNoted<T>(sale: Omit<OfflinePayment, 'ref'>, pay: () => Promise<T>): Promise<T> {
  // An old browser can't tell whether a page still waits. The payment goes ahead without a note.
  if (!navigator.locks) return pay();
  const key = NOTE_PREFIX + sale.key;
  try {
    return await navigator.locks.request(key, async () => {
      note(sale);
      try {
        const done = await pay();
        remove(key);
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

/** Keeps every payment nobody waits for any more as a sale that was tried: we may have it, and its key makes it count once. */
export async function keepLostPayments(): Promise<void> {
  for (const key of keysFrom(NOTE_PREFIX)) {
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      const text = lock && read(key);
      if (!text) return;
      const id = key.slice(NOTE_PREFIX.length);
      const lost = parsed(noteSchema, text);
      try {
        // One this version can't read shows as such, for an owner.
        if (!lost) {
          if (read(SALE_PREFIX + id) === null) write(SALE_PREFIX + id, text);
        } else if (!(await keepSale(lost.sale, { ...lost, tried: true })).ok) return;
        remove(key);
      } catch (error) {
        // No room for both: the note stays, and is asked for again soon.
        if (!(error instanceof StorageError)) throw error;
      }
    });
  }
}
