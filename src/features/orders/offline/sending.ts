import { z } from 'zod';
import { MOST_CUT_DISCOUNTS, type CutDiscount, type VisitRequest } from '@/features/counter/contract';
import { NOT_ALLOWED, offPaise, saleRefusalSchema, sentOrderSchema, sentPaymentSchema, SERVER_TIME_HEADER, type OfflineSend } from '../offline-contract';
import { checkInternet, hasInternet, pause, setInternet } from './internet';
import { keepLostPayments, noteRecorded } from './noted';
import { allowedHere, changeSale, forgetSent, isStuck, markSent, NOTE_PREFIX, readSales, rememberNoted, saleFromNote, type KeptSale, type SaleDraft, type Sales } from './sales';
import { counterNow, forgetOldNotes, forgetPerson, isPicked, noteSignedOut, readSnapshot, refreshSnapshot, SALES_API } from './snapshot';
import { StorageError } from './storage';

/** Sends what this device sold without internet, one tab at a time and each sale once (MT-115). What an answer means is in `offline-contract.ts`. */

const POST_MS = 20_000;
const FIRST_WAIT_MS = 5_000;
const LONGEST_WAIT_MS = 5 * 60_000;
/** Every device in the room hears the internet come back at the same moment. */
const SPREAD_MS = 4_000;
/** The snapshot may take a while on a slow line. After this long we look whether there is one at all. */
const SLOW_MS = 3_000;
const NO_REASON = 'We couldn’t record this.';

export interface Arrival {
  readonly id: string;
  readonly kind: 'order' | 'payment';
  readonly ref: string;
  /** The order's number, or the bill's. */
  readonly number: number;
}

type Kind = KeptSale['sale']['kind'];

export interface Sending {
  readonly isSending: boolean;
  /** How many this tab is sending, or last sent in one go. */
  readonly total: number;
  /** What arrived of them. */
  readonly arrived: readonly Arrival[];
  /** We were reached, but nobody is signed in here: ask someone to, and it goes on by itself. */
  readonly isSignedOut: boolean;
  /** Someone is signed in whose job doesn't sell (MT-118). What is here stays, and goes once someone signs in whose job does. */
  readonly isNotAllowed: boolean;
  /** The kinds of sale whoever is signed in may not send. Those stay, and the others go. */
  readonly notAllowed: readonly Kind[];
  /** The keys of payments in `useSales().paying` that nobody waits for any more and there is no room to keep: say so. They are sent all the same. */
  readonly unkept: readonly string[];
}

export const NOTHING_SENT: Sending = { isSending: false, total: 0, arrived: [], isSignedOut: false, isNotAllowed: false, notAllowed: [], unkept: [] };
const CHANGED = 'menuontv-sending';
let sending = NOTHING_SENT;

export const readSending = (): Sending => sending;
export function followSending(changed: () => void): () => void {
  window.addEventListener(CHANGED, changed);
  return () => window.removeEventListener(CHANGED, changed);
}
function report(changes: Partial<Sending>): void {
  if (Object.entries(changes).every(([key, value]) => sending[key as keyof Sending] === value)) return;
  sending = { ...sending, ...changes };
  window.dispatchEvent(new Event(CHANGED));
}

/** Someone came in with a PIN, before we have asked again. */
export const noteCameIn = (): void => report({ isSignedOut: false });

type Answer =
  /** `at`: when, by the server's clock. */
  | { readonly kind: 'sent'; readonly serverId: string; readonly number: number; readonly untold: readonly number[]; readonly at: string }
  | { readonly kind: 'look'; readonly message: string; readonly refusal: z.infer<typeof saleRefusalSchema> | null; readonly isStopped?: true }
  | { readonly kind: 'signed-out'; readonly code: unknown }
  | { readonly kind: 'not-allowed' | 'elsewhere' | 'fault' | 'no-answer' }
  | { readonly kind: 'busy'; readonly waitMs: number };

const envelopeSchema = z.object({ success: z.boolean(), data: z.unknown().optional(), error: z.string().optional(), refusal: z.unknown().optional(), code: z.unknown().optional() });

function sentAnswer(sale: KeptSale['sale'], data: unknown, at: string): Answer {
  if (sale.kind === 'order') {
    const order = sentOrderSchema.safeParse(data).data;
    return order ? { kind: 'sent', serverId: order.orderId, number: order.number, untold: order.servedUntold ? [order.number] : [], at } : { kind: 'fault' };
  }
  const bill = sentPaymentSchema.safeParse(data).data;
  return bill ? { kind: 'sent', serverId: bill.billId, number: bill.number, untold: bill.servedUntold, at } : { kind: 'fault' };
}

const lookAnswer = (message: string, refusal: z.infer<typeof saleRefusalSchema> | null): Answer => (refusal?.kind === 'stopped-counter' ? { kind: 'look', message, refusal: null, isStopped: true } : { kind: 'look', message, refusal });

function waitFrom(retryAfter: string | null): number {
  const seconds = retryAfter ? Number(retryAfter) : NaN;
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? '') - Date.now();
  return Math.min(Math.max(ms || FIRST_WAIT_MS, 1_000), LONGEST_WAIT_MS);
}

async function post(kept: KeptSale): Promise<Answer> {
  const { restaurantId, sale, takenBy, madeById, cancelledById, pickedAfter, isCancelPicked, counterId } = kept;
  const yes = allowedHere(kept);
  const send: OfflineSend = { version: 1, restaurantId, sentAt: counterNow().toISOString(), discountByStaff: takenBy === 'staff' && !yes, madeById, cancelledById, pickedAfter, isCancelPicked, counterId, allowedById: yes?.personId, sale };
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(SALES_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(send), redirect: 'error', signal: AbortSignal.timeout(POST_MS) });
    body = await response.json().catch(() => null);
  } catch {
    return { kind: 'no-answer' };
  }
  const envelope = envelopeSchema.safeParse(body).data;
  switch (response.status) {
    case 200:
      return envelope?.success ? sentAnswer(sale, envelope.data, response.headers.get(SERVER_TIME_HEADER) ?? counterNow().toISOString()) : { kind: 'fault' };
    case 409:
    case 422:
      // Without our envelope it isn't our answer.
      return envelope ? lookAnswer(envelope.error ?? NO_REASON, saleRefusalSchema.safeParse(envelope.refusal).data ?? null) : { kind: 'fault' };
    case 401:
      return { kind: 'signed-out', code: envelope?.code };
    case 403:
      return { kind: envelope?.code === NOT_ALLOWED ? 'not-allowed' : 'elsewhere' };
    case 429:
    case 503:
      return { kind: 'busy', waitMs: waitFrom(response.headers.get('retry-after')) };
    default:
      return { kind: 'fault' };
  }
}

interface Unsent {
  readonly id: string;
  readonly sale: SaleDraft;
}

/** The orders of a payment that haven't arrived. It waits for each to arrive, or for an owner to sort it out. */
function missingOrders({ sale }: Unsent, sales: Sales): readonly ('waiting' | 'stuck')[] {
  if (sale.kind === 'order') return [];
  return sale.orders.flatMap((order): readonly ('waiting' | 'stuck')[] => {
    if (!('secret' in order)) return [];
    if (sales.waiting.some(({ id }) => id === order.secret)) return ['waiting'];
    return isStuck(order.secret, sales) ? ['stuck'] : [];
  });
}

/** What can go in one go: also a payment without room to be kept, but not one whose order is stuck, nor a kind this person may not send. */
const canGo = (sales: Sales, held: readonly Kind[]): readonly Unsent[] =>
  [...sales.waiting, ...sales.paying.filter(({ id }) => sending.unkept.includes(id))].filter((unsent) => !held.includes(unsent.sale.kind) && !missingOrders(unsent, sales).includes('stuck'));
/** The next to go. Orders first; a payment follows once its orders have arrived. */
const nextToGo = (sales: Sales, gone: ReadonlySet<string>, held: readonly Kind[]): Unsent | undefined => {
  const left = canGo(sales, held).filter((unsent) => !gone.has(unsent.id) && missingOrders(unsent, sales).length === 0);
  return left.find(({ sale }) => sale.kind === 'order') ?? left[0];
};

/** Nothing goes before this: after a fault, or when we asked for a pause. By `performance`, as a device may put its clock hours back when the internet returns. */
let notBefore = 0;
let faults = 0;

function wait(ms: number): void {
  notBefore = Math.max(notBefore, performance.now() + ms);
}

/** Longer each time, and apart from the other devices. */
function waitAfterFault(): void {
  wait(Math.min(FIRST_WAIT_MS * 2 ** faults, LONGEST_WAIT_MS) * (0.75 + Math.random() / 2));
  faults += 1;
}

/** `fault`: this one may be the trouble, so the others still get their turn. `not-allowed`: so does the other kind. `stop`: they have to wait too. */
type Outcome = 'done' | 'fault' | 'not-allowed' | 'stop';
type Sent = Extract<Answer, { readonly kind: 'sent' }>;
type Look = Extract<Answer, { readonly kind: 'look' }>;

const arrived = ({ id, sale }: KeptSale, { number }: Sent): void => report({ arrived: [...sending.arrived, { id, kind: sale.kind, ref: sale.ref, number }] });

/** Sends one that is kept, and notes what became of it. */
async function sendKept(id: string): Promise<Outcome> {
  // Noted down before it leaves: from here on it may have reached us.
  const kept = await changeSale(id, (before) => (before.state.kind === 'waiting' ? { ...before, tried: true } : null));
  if (!kept) return 'done';
  return sendAs(kept, {
    onSent: async (answer) => {
      if (await markSent(kept, answer.serverId, answer.number, answer.untold, answer.at)) arrived(kept, answer);
    },
    onLook: async (state) => void (await changeSale(id, (now) => ({ ...now, state }))),
  });
}

/** Sends a payment from its note. The note is held meanwhile: no page of this browser takes it up again and no tab keeps it as a sale. */
const sendNoted = async (id: string): Promise<Outcome> =>
  navigator.locks.request(NOTE_PREFIX + id, { ifAvailable: true }, async (lock): Promise<Outcome> => {
    const kept = lock && saleFromNote(id);
    if (!kept) return 'done';
    return sendAs(kept, {
      // shortcut: `untold` has nowhere to go without room, so nobody is asked to check that order. Room for it needs a place outside the note.
      onSent: (answer) => {
        noteRecorded(NOTE_PREFIX + id, answer.at);
        arrived(kept, answer);
      },
      onLook: (state) => rememberNoted({ ...kept, state }),
    });
  });

/** Posts one and does what its answer asks for. */
async function sendAs(kept: KeptSale, { onSent, onLook }: { readonly onSent: (answer: Sent) => void | Promise<void>; readonly onLook: (state: Look) => void | Promise<void> }): Promise<Outcome> {
  // It may have been taken since we last told.
  const isHeard = toTell(kept).every(({ key }) => told.has(key)) || (await tellCut());
  const answer: Answer = isHeard ? await post(kept) : { kind: 'no-answer' };
  switch (answer.kind) {
    case 'sent':
      await onSent(answer);
      return 'done';
    case 'look':
      await onLook(answer);
      return 'done';
    case 'fault':
      return 'fault';
    case 'busy':
      wait(answer.waitMs * (1 + Math.random() / 2));
      return 'stop';
    case 'signed-out':
      noteSignedOut(answer.code);
      report({ isSignedOut: true });
      return 'stop';
    case 'not-allowed':
      return 'not-allowed';
    case 'elsewhere':
      waitAfterFault();
      return 'stop';
    case 'no-answer':
      waitAfterFault();
      void checkInternet();
      return 'stop';
  }
}

const noteHeld = (held: readonly Kind[]): void => void (held.join() !== sending.notAllowed.join() && report({ notAllowed: held }));

/** One go at everything that is waiting, each once. True when something arrived. */
async function sendAll(): Promise<boolean> {
  const gone = new Set<string>();
  let hadFault = false;
  // Asked again each time: someone else may be signed in, or their job may have changed.
  let held: readonly Kind[] = [];
  // Read once for each one that goes: another tab may have saved more meanwhile.
  let sales = readSales();
  let next = nextToGo(sales, gone, held);
  if (!next) {
    noteHeld(held);
    return false;
  }
  report({ isSending: true, total: 0, arrived: [] });
  try {
    while (next) {
      report({ total: gone.size + canGo(sales, held).filter((unsent) => !gone.has(unsent.id)).length });
      const { id, sale } = next;
      gone.add(id);
      const isKept = sales.waiting.some((kept) => kept.id === id);
      const outcome = await (isKept ? sendKept(id) : sendNoted(id)).catch((error: unknown): Outcome => {
        if (!(error instanceof StorageError)) throw error;
        // No room to note what became of this one. It is still here as it was, and goes again later.
        return 'fault';
      });
      if (outcome === 'stop') return sending.arrived.length > 0;
      if (outcome === 'fault') hadFault = true;
      if (outcome === 'not-allowed') held = [...held, sale.kind];
      sales = readSales();
      next = nextToGo(sales, gone, held);
    }
    if (hadFault) waitAfterFault();
    else faults = 0;
    return sending.arrived.length > 0;
  } finally {
    noteHeld(held);
    report({ isSending: false });
  }
}

/** In this tab, unless another one is at it. */
const sendInTurn = async (): Promise<boolean> =>
  navigator.locks.request('menuontv.counter.send', { ifAvailable: true }, async (lock) => {
    if (lock) return sendAll();
    wait(FIRST_WAIT_MS);
    return false;
  });

/** `no-answer` when we weren't reached or had a fault: a café's Wi-Fi page says 200 as well. A 401 is ours too: an owner stopped this counter. */
async function visitCounter(asked: VisitRequest): Promise<'done' | 'refused' | 'no-answer'> {
  try {
    const response = await fetch('/api/studio/counter/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(asked), redirect: 'error', signal: AbortSignal.timeout(POST_MS) });
    if (response.status === 401) return 'done';
    // It wasn't noted, and the next try may work. What we can't read never will, and must not keep everyone out.
    if (response.status >= 500) return 'no-answer';
    const isDone = envelopeSchema.safeParse(await response.json()).data?.success;
    return isDone === undefined ? 'no-answer' : isDone ? 'done' : 'refused';
  } catch {
    return 'no-answer';
  }
}

/** What the server knows of, by its key. After a reload it is told again, which changes nothing. */
const told = new Set<string>();

/**
 * At a shared counter, before anyone comes in or goes out and before anything is asked or sent: the payments taken and the
 * orders cancelled in the cut, and a live payment whose answer was lost. The server notes who was in. Only that counts for
 * a discount, and without it the name isn't confirmed. False when we weren't reached for all of it: ask for nothing and let nobody in
 * yet, or it would be put to the wrong person or to nobody.
 */
export async function tellCut(): Promise<boolean> {
  const counterId = readSnapshot()?.counter?.id;
  if (!counterId) return true;
  const { waiting, needsLook, paying } = readSales();
  const untold = [...waiting, ...needsLook, ...paying]
    .flatMap((kept) => (kept.counterId === counterId ? toTell(kept) : []))
    .filter(({ key }) => !told.has(key))
    .sort((a, b) => b.offPaise - a.offPaise);
  for (let from = 0; from < untold.length; from += MOST_CUT_DISCOUNTS) {
    const discounts = untold.slice(from, from + MOST_CUT_DISCOUNTS);
    const answer = await visitCounter({ what: 'back', discounts });
    // What was heard stays noted. The rest goes with the next try.
    if (answer === 'no-answer') return false;
    if (answer === 'done') discounts.forEach(({ key }) => told.add(key));
  }
  return true;
}

/** An order goes by its hash: nobody may learn its secret from what is noted. */
function toTell({ sale, secretHash }: { readonly sale: SaleDraft; readonly secretHash?: string }): readonly CutDiscount[] {
  if (sale.kind === 'payment') return [{ key: sale.key, offPaise: offPaise(sale) }];
  return sale.cancelled && secretHash ? [{ key: secretHash, offPaise: 0 }] : [];
}

/** Whoever was picked by name in a cut has to come in with their PIN now. Until then nobody is in, also not the one who was before. */
async function endPick(): Promise<void> {
  if (isPicked() && (await visitCounter({ what: 'leave' })) === 'done') forgetPerson();
}

/** False when we weren't reached. */
async function refresh(): Promise<boolean> {
  const slow = setTimeout(checkInternet, SLOW_MS);
  const answer = await tellCut()
    .then(async (isHeard) => {
      if (!isHeard) return 'no-answer';
      await endPick();
      return refreshSnapshot();
    })
    .finally(() => clearTimeout(slow));
  if (answer === 'no-answer') {
    wait(FIRST_WAIT_MS);
    await checkInternet();
    return false;
  }
  setInternet(true);
  report({ isSignedOut: answer === 'signed-out', isNotAllowed: answer === 'not-allowed' });
  if (answer === 'current') await forgetSent();
  return true;
}

/** Nobody here may send, so asking for the menu now and then is all there is to do. */
const isHeld = (): boolean => sending.isSignedOut || sending.isNotAllowed;

async function catchUpNow(): Promise<void> {
  forgetOldNotes();
  // Also in a cut: it must show as taken, or the guest is asked to pay twice.
  const unkept = await keepLostPayments();
  if (unkept.join() !== sending.unkept.join()) report({ unkept });
  if (hasInternet() === false) {
    if (!(await checkInternet())) return;
    await pause(Math.random() * SPREAD_MS);
  }
  // The clock is learned again before anything goes: devices put theirs right when the internet returns.
  if (!(await refresh()) || isHeld() || performance.now() < notBefore) return;
  if (readSnapshot() && (await sendInTurn())) await refresh();
}

let catching: Promise<void> | null = null;
/** Takes the latest menu and unpaid orders along, and sends what is waiting. Asked twice at once, it does it once. */
export const catchUp = (): Promise<void> =>
  (catching ??= catchUpNow().finally(() => {
    catching = null;
  }));

/** How long until there is something to do again, at most `ms`. */
export const nextIn = (ms: number): number => (nextToGo(readSales(), new Set(), sending.notAllowed) && !isHeld() ? Math.min(Math.max(notBefore - performance.now(), 1_000), ms) : ms);
