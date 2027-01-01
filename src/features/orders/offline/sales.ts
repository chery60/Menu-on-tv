import { z } from 'zod';
import { slipRefSchema } from '../bill';
import { offlinePaymentSchema, offlineSaleSchema, offlineSendSchema, saleRefusalSchema, type OfflineOrder, type OfflinePayment, type OfflineSale } from '../offline-contract';
import { canSortOut, counterNow, maySortOut, readSnapshot, soldBy, visitHere } from './snapshot';
import { alone, announce, keysFrom, parsed, read, remembering, remove, StorageError, write } from './storage';

/** The sales this device made without internet, each under its own key until it is sent or an owner sorts it out (MT-115). */

export const SALE_PREFIX = 'menuontv.sale.';
/** A payment on its way to us on a live page: `noted.ts` writes these. */
export const NOTE_PREFIX = 'menuontv.paying.';
export const REF_KEY = 'menuontv.counter.ref';
/** Heard by the keeper: something here can go out now. */
export const SEND_SOON = 'menuontv-counter-send';

const stateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('waiting') }),
  /** We refused it: staff see why, and nothing sends it again by itself. */
  z.object({
    kind: z.literal('look'),
    message: z.string(),
    refusal: saleRefusalSchema.nullable(),
    /** An owner stopped the counter it was made at (MT-118). Beside the refusal, which is null then: an older version can't read a sale with a refusal it doesn't know. */
    isStopped: z.boolean().optional().catch(undefined),
  }),
  /** We have it. It stays until the unpaid orders here are newer than it, and until staff have seen `untold`. */
  z.object({
    kind: z.literal('sent'),
    number: z.number().int(),
    /** Orders that arrived as served though nobody said the kitchen was told. */
    untold: z.array(z.number().int()),
    /** By our clock, like a snapshot's `savedAt`. */
    sentAt: z.string(),
  }),
]);

/** Sent beside a sale made at a shared counter (MT-118): see `offlineSendSchema`. */
const beside = offlineSendSchema.shape;

const keptSchema = z.object({
  restaurantId: z.string(),
  sale: offlineSaleSchema,
  /** It may have reached us, so it can't be cancelled here any more. */
  tried: z.boolean(),
  /** Who was signed in when it was taken. Not set for one kept before we noted it. */
  takenBy: z.enum(['owner', 'staff']).optional(),
  /** The user ids of who made it, and who cancelled it here (MT-118). They are sent beside the sale, and stay with it whoever is signed in by then. */
  madeById: z.string().optional().catch(undefined),
  cancelledById: z.string().optional().catch(undefined),
  pickedAfter: beside.pickedAfter,
  isCancelPicked: beside.isCancelPicked,
  counterId: beside.counterId,
  /** Our id for the order or the bill, once we have it. */
  serverId: z.string().optional(),
  /** For an order: its secret's hash, which the snapshot's unpaid orders carry too. That is how one we have already is told from a new one. */
  secretHash: z.string().optional(),
  state: stateSchema,
});
export type KeptSale = z.infer<typeof keptSchema> & { readonly id: string };

/** Without a reference: most are answered, and use none up. */
export const noteSchema = z.object({
  restaurantId: z.string(),
  takenBy: z.enum(['owner', 'staff']),
  madeById: z.string().optional().catch(undefined),
  pickedAfter: beside.pickedAfter,
  counterId: beside.counterId,
  sale: offlinePaymentSchema.omit({ ref: true }),
  /** We said it is recorded, at this time by our clock. It stays until the unpaid orders here are newer, as a sent sale does. */
  recordedAt: z.string().optional(),
});
export type Note = z.infer<typeof noteSchema>;
export type Noted = Note & { readonly id: string };

/** A sale before it is kept. Its reference comes with keeping it, so none is used up for nothing. */
export type SaleDraft = Omit<OfflineOrder, 'ref'> | Omit<OfflinePayment, 'ref'>;

export interface Unreadable {
  readonly id: string;
  readonly text: string;
}

export interface Sales {
  /** Everything of this restaurant, sent ones too, oldest first. */
  readonly all: readonly KeptSale[];
  readonly waiting: readonly KeptSale[];
  readonly needsLook: readonly KeptSale[];
  /** Payments a live page of this browser waits for an answer to. They have no slip, but nobody should take them again. */
  readonly paying: readonly Noted[];
  /** Those we answered, until this device has newer orders. */
  readonly recorded: readonly Noted[];
  /** How many unsent sales belong to a restaurant that isn't the one signed in here. */
  readonly elsewhere: number;
  /** Kept as they are: this version can't read them. */
  readonly unreadable: readonly Unreadable[];
}

const keyOf = (id: string): string => `${SALE_PREFIX}${id}`;
export const idOf = (sale: SaleDraft): string => (sale.kind === 'order' ? sale.secret : sale.key);

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const restaurantOf = (value: unknown): unknown => (typeof value === 'object' && value !== null && 'restaurantId' in value ? value.restaurantId : null);

/** Payments sent from their note, by key, with what the note said then: there is no room to keep them, or what became of them. Only this tab knows, and after a reload we are asked once more. */
const fromNotes = new Map<string, { readonly noted: string; readonly kept: KeptSale }>();

/** Not once the note is another one, settled or gone, or there was room after all. */
function fromNote(id: string): KeptSale | null {
  const known = fromNotes.get(id);
  return known && known.noted === read(NOTE_PREFIX + id) && read(keyOf(id)) === null ? known.kept : null;
}

/** Holds on to what became of a payment that there is only a note of. */
export function rememberNoted(kept: KeptSale): void {
  const noted = read(NOTE_PREFIX + kept.id);
  if (noted === null) return;
  fromNotes.set(kept.id, { noted, kept });
  announce();
}

/** All of them as one text, so a page can tell whether anything changed. One refused from its note counts as kept. */
export const salesText = (): string =>
  JSON.stringify([
    ...[...keysFrom(SALE_PREFIX), ...keysFrom(NOTE_PREFIX)].toSorted().map((key) => [key, read(key)]),
    ...[...fromNotes.keys()].flatMap((id) => {
      const kept = fromNote(id);
      return kept?.state.kind === 'look' ? [[keyOf(id), JSON.stringify(kept)]] : [];
    }),
  ]);

const entriesFrom = remembering((text: string) =>
  (JSON.parse(text) as readonly (readonly [string, string | null])[]).flatMap(([key, saved]) => {
    if (saved === null) return [];
    const value = json(saved);
    const isNote = key.startsWith(NOTE_PREFIX);
    return [{ id: key.slice((isNote ? NOTE_PREFIX : SALE_PREFIX).length), isNote, text: saved, value, kept: isNote ? undefined : keptSchema.safeParse(value).data, note: isNote ? noteSchema.safeParse(value).data : undefined }];
  }),
);

export function salesFrom(text: string, restaurantId: string | null): Sales {
  const entries = entriesFrom(text);
  // A payment that is kept as a sale and still noted is one payment.
  const found = entries.filter(({ id, isNote }) => !isNote || !entries.some((other) => !other.isNote && other.id === id));
  const mine = (id: unknown): boolean => id === restaurantId;
  const all = found
    .flatMap(({ id, kept }): KeptSale[] => (kept && mine(kept.restaurantId) ? [{ ...kept, id }] : []))
    .sort((a, b) => a.sale.at.localeCompare(b.sale.at) || a.id.localeCompare(b.id));
  // One that doesn't say whose it is shows to whoever is signed in.
  const lost = found.filter(({ kept, note }) => !kept && !note);
  const noted = found.flatMap(({ id, note }): Noted[] => (note ? [{ ...note, id }] : []));
  const notedHere = noted.filter(({ restaurantId: id }) => mine(id));
  const isElsewhere = (value: unknown): boolean => typeof restaurantOf(value) === 'string' && !mine(restaurantOf(value));
  return {
    all,
    waiting: all.filter(({ state }) => state.kind === 'waiting'),
    needsLook: all.filter(({ state }) => state.kind === 'look'),
    paying: notedHere.filter(({ recordedAt }) => !recordedAt),
    recorded: notedHere.filter(({ recordedAt }) => recordedAt),
    elsewhere: found.filter(({ kept, note, value }) => !(kept?.state.kind === 'sent' || note?.recordedAt) && isElsewhere(kept ?? value)).length,
    unreadable: lost.filter(({ value }) => !isElsewhere(value)).map(({ id, text: saved }) => ({ id, text: saved })),
  };
}

export const readSales = (): Sales => salesFrom(salesText(), readSnapshot()?.restaurantId ?? null);

/** No I or O: on paper they look like 1 and 0. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const newLetters = (): string => Array.from(crypto.getRandomValues(new Uint32Array(3)), (value) => LETTERS[value % LETTERS.length]).join('');

/** The next reference, noted down before it is used. If the last one is lost, the letters change, so no number comes twice under the same ones. */
function nextRef(): string {
  const [letters, number] = (read(REF_KEY) ?? '').split('-');
  const following = `${letters}-${Number(number) + 1}`;
  const ref = slipRefSchema.safeParse(following).success ? following : `${newLetters()}-1`;
  write(REF_KEY, ref);
  return ref;
}

const LOOSE_FROM = 1_000_000;
/** A reference without room to note the last one: by chance, and far above any number `nextRef` gets to. */
const looseRef = (): string => `${newLetters()}-${LOOSE_FROM + (crypto.getRandomValues(new Uint32Array(1))[0] % (10_000_000 - LOOSE_FROM))}`;
/** Only because sending needs one: no paper has it, and another tab gives the same payment another. This device doesn't show it; once recorded, the bill does. */
export const isLoose = (ref: string): boolean => Number(ref.split('-')[1]) >= LOOSE_FROM;

/** The payment in a note, ready to be sent without being kept. Null when it is settled, refused, or kept after all. */
export function saleFromNote(id: string): KeptSale | null {
  const noted = parsed(noteSchema, read(NOTE_PREFIX + id));
  if (!noted || noted.recordedAt || read(keyOf(id)) !== null) return null;
  const known = fromNote(id);
  if (known) return known.state.kind === 'waiting' ? known : null;
  return { id, ...noted, tried: true, sale: { ...noted.sale, ref: looseRef() }, state: { kind: 'waiting' } };
}

const put = (id: string, { restaurantId, sale, tried, takenBy, madeById, cancelledById, pickedAfter, isCancelPicked, counterId, serverId, secretHash, state }: Omit<KeptSale, 'id'>): KeptSale => {
  const kept = { restaurantId, sale, tried, takenBy, madeById, cancelledById, pickedAfter, isCancelPicked, counterId, serverId, secretHash, state };
  write(keyOf(id), JSON.stringify(kept));
  return { id, ...kept };
};

function get(id: string): KeptSale | null {
  const kept = keptSchema.safeParse(json(read(keyOf(id)) ?? '')).data;
  return kept ? { ...kept, id } : null;
}

/** What was sold and for whom, without what may still change here. */
const contentOf = (sale: SaleDraft): string => JSON.stringify(offlineSaleSchema.parse({ ...sale, ref: 'AAA-1', at: '2000-01-01T00:00:00.000Z', told: true }));

let askedToPersist = false;
/** So the browser doesn't clear it to make room. It may say no. */
function askToPersist(): void {
  if (askedToPersist) return;
  askedToPersist = true;
  void navigator.storage?.persist?.().catch(() => false);
}

export const sendSoon = (): boolean => window.dispatchEvent(new Event(SEND_SOON));

/** As `hashSecret` makes it on the server. Without one the order is kept all the same, and stands by itself until it is sent. */
async function hashOf(secret: string): Promise<string | undefined> {
  try {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}

export type Saved = { readonly ok: true; readonly sale: KeptSale } | { readonly ok: false; readonly message: string };

const notSaved = (draft: SaleDraft, message: string): Saved => ({ ok: false, message: `This ${draft.kind} isn’t saved. ${message}` });

/** Keeps a sale. `ok` only once the device really has it. Keeping the same sale again gives back the first. */
export async function saveSale(draft: SaleDraft, { tried = false }: { readonly tried?: boolean } = {}): Promise<Saved> {
  const snapshot = readSnapshot();
  if (!snapshot) return notSaved(draft, 'This device hasn’t got the menu. Open Orders once with internet.');
  const saved = await keepSale(draft, { ...soldBy(snapshot), tried });
  if (saved.ok) {
    askToPersist();
    sendSoon();
  }
  return saved;
}

/** Keeps a sale for whoever took it, which may not be who is signed in here now. */
export async function keepSale(draft: SaleDraft, { restaurantId, takenBy, madeById, pickedAfter, counterId, tried }: Pick<KeptSale, 'restaurantId' | 'takenBy' | 'madeById' | 'pickedAfter' | 'counterId' | 'tried'>): Promise<Saved> {
  const failed = (message: string): Saved => notSaved(draft, message);
  if (!offlineSaleSchema.safeParse({ ...draft, ref: 'AAA-1' }).success) return failed('Something in it doesn’t add up. Check it and try again.');
  const secretHash = draft.kind === 'order' ? await hashOf(draft.secret) : undefined;
  try {
    return await alone((): Saved => {
      const id = idOf(draft);
      if (read(keyOf(id)) !== null) {
        const before = get(id);
        if (!before || contentOf(before.sale) !== contentOf(draft)) return failed('An earlier one is kept in its place. Start a new one.');
        return { ok: true, sale: tried && !before.tried ? put(id, { ...before, tried }) : before };
      }
      const sale: OfflineSale = offlineSaleSchema.parse({ ...draft, ref: nextRef() });
      return { ok: true, sale: put(id, { restaurantId, sale, tried, takenBy, madeById, pickedAfter, counterId, secretHash, state: { kind: 'waiting' } }) };
    });
  } catch (error) {
    return failed(error instanceof StorageError ? error.message : 'Try again.');
  }
}

/** Changes one as it is now, or leaves it when `change` gives null. Null when it isn't here or wasn't changed. */
export const changeSale = (id: string, change: (kept: KeptSale) => Omit<KeptSale, 'id'> | null): Promise<KeptSale | null> =>
  alone(() => {
    const kept = get(id);
    const next = kept && change(kept);
    return next ? put(id, next) : null;
  });

/** Whether a payment here is for this order. */
export const isPaidHere = (id: string, all: readonly KeptSale[]): boolean => all.some(({ sale }) => sale.kind === 'payment' && sale.orders.some((order) => 'secret' in order && order.secret === id));

/** Refused, or this version can't read it, so a payment for it waits. One we have with other dishes isn't: we find it by its secret. */
export const isStuck = (id: string, { needsLook, unreadable }: Pick<Sales, 'needsLook' | 'unreadable'>): boolean =>
  unreadable.some((entry) => entry.id === id) || needsLook.some(({ id: other, state }) => other === id && state.kind === 'look' && state.refusal?.kind !== 'other-dishes');

/** The payments that can't go before this order is sorted out. Then they go, and we record them or they need a look themselves. */
export const paymentsBehind = (id: string, sales: Pick<Sales, 'waiting' | 'needsLook' | 'unreadable'>): readonly KeptSale[] => (isStuck(id, sales) ? sales.waiting.filter((kept) => isPaidHere(id, [kept])) : []);

/**
 * The kitchen has it: its ticket went to the printer, or staff said so. An order that has just gone is sent again, so
 * we hear it and it isn't cooked twice. False: too late to say it here, the kitchen display has it.
 */
export async function markTold(id: string): Promise<boolean> {
  const changed = await changeSale(id, (kept) => (kept.state.kind === 'sent' && kept.sale.kind === 'payment' ? null : { ...kept, sale: { ...kept.sale, told: true }, state: kept.state.kind === 'sent' ? { kind: 'waiting' } : kept.state }));
  if (changed) sendSoon();
  return changed !== null;
}

/** Only an order we never tried to send, and that no payment here is for. It still goes to us, as cancelled. False: it can't be cancelled here. */
export async function cancelSale(id: string): Promise<boolean> {
  const by = readSnapshot();
  const changed = await changeSale(id, (kept) => (kept.sale.kind !== 'order' || kept.tried || kept.state.kind !== 'waiting' || isPaidHere(id, readSales().all) ? null : { ...kept, cancelledById: by?.personId, isCancelPicked: by?.pickedAfter && true, sale: { ...kept.sale, cancelled: true } }));
  if (changed) sendSoon();
  return changed !== null;
}

/**
 * Who allowed a sale with "Try again", and the visit they did it in (MT-118). Only in this page's memory: whoever is at the
 * device could have written what is kept there. Gone after a reload or once they go out, and another tab doesn't know it:
 * the sale is refused again then, and asks again.
 */
const allowed = new Map<string, { readonly visit: string; readonly content: string; readonly personId: string | undefined }>();

/** Null when nobody who is here now allowed it, as it is. */
export function allowedHere({ id, sale }: Pick<KeptSale, 'id' | 'sale'>): { readonly personId: string | undefined } | null {
  const yes = allowed.get(id);
  return yes?.visit === visitHere() && yes.content === contentOf(sale) ? yes : null;
}

/** Sends one that needs a look again. When it was for a discount, or came from a counter that was stopped, someone who may allow it does so with this, for this once. */
export async function trySaleAgain(id: string): Promise<void> {
  const again = (kept: KeptSale): KeptSale | null => {
    if (kept.state.kind !== 'look') return null;
    const isAllowed = (kept.state.refusal?.kind === 'discount' || kept.state.isStopped === true) && canSortOut();
    if (isAllowed) allowed.set(id, { visit: visitHere(), content: contentOf(kept.sale), personId: readSnapshot()?.personId });
    else allowed.delete(id);
    return { ...kept, state: { kind: 'waiting' } };
  };
  const noted = fromNote(id);
  const next = noted ? again(noted) : await changeSale(id, again);
  if (!next) return;
  if (noted) rememberNoted(next);
  sendSoon();
}

/**
 * The only way a sale leaves without being recorded: an owner or a manager says it is sorted out. Ask twice first. The
 * server has to say they may, so it takes internet. False: it didn't, or the sale doesn't need a look.
 */
export async function sortOutSale(id: string): Promise<boolean> {
  const needsIt = (): boolean => {
    const { needsLook, unreadable } = readSales();
    return canSortOut() && [...needsLook, ...unreadable].some((entry) => entry.id === id);
  };
  if (!needsIt() || !(await maySortOut())) return false;
  return alone(() => {
    // Another tab may have tried it again meanwhile.
    if (!needsIt()) return false;
    // One that only ever was a note, and that there was no room to copy.
    if (fromNote(id) || readSales().unreadable.some((entry) => entry.id === id)) remove(NOTE_PREFIX + id);
    remove(keyOf(id));
    return true;
  });
}

/** The staff have read which orders to check. */
export const seenUntold = (id: string): Promise<KeptSale | null> => changeSale(id, (kept) => (kept.state.kind === 'sent' ? { ...kept, state: { ...kept.state, untold: [] } } : null));

/** Notes that we have it. False when staff told the kitchen while it was on its way: it has to go again. */
export const markSent = (sent: KeptSale, serverId: string, number: number, untold: readonly number[], sentAt = counterNow().toISOString()): Promise<boolean> =>
  alone(() => {
    const kept = get(sent.id);
    if (!kept) return true;
    if (kept.sale.told !== sent.sale.told) return false;
    // A guest's name and notes have no more use here.
    const sale: OfflineSale = kept.sale.kind === 'order' ? { ...kept.sale, pickupName: '', lines: kept.sale.lines.map((line) => ({ ...line, note: '' })) } : kept.sale;
    try {
      put(sent.id, { ...kept, sale, serverId, state: { kind: 'sent', number, untold: [...untold], sentAt } });
    } catch {
      // No room for the note. We have the sale, so it can go.
      remove(keyOf(sent.id));
    }
    return true;
  });

/** Forgets what we have, once the unpaid orders here are newer. An order a payment here still names stays, to tell the two apart. */
export const forgetSent = (): Promise<void> =>
  alone(() => {
    const { all, recorded } = readSales();
    const savedAt = readSnapshot()?.savedAt ?? '';
    const unsent = all.filter(({ state }) => state.kind !== 'sent');
    for (const { id, state } of all) if (state.kind === 'sent' && state.untold.length === 0 && state.sentAt <= savedAt && !isPaidHere(id, unsent)) remove(keyOf(id));
    for (const { id, recordedAt = '' } of recorded) if (recordedAt <= savedAt) remove(NOTE_PREFIX + id);
  });
