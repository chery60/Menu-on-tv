import type { Restaurant } from '@/features/accounts/schema';
import { businessDay } from '@/features/orders/day';
import type { MoneyDuring, Span } from '@/features/orders/orders-repository';
import type { DoneBy } from '@/features/orders/done-by';
import type { ShiftActionState } from './contract';
import type { Entry, FrozenRecord, Shift } from './schema';

/** What a shift is and what its cash comes to, as pure functions (MT-118). */

/** A refusal in words for whoever is at the drawer. */
export class ShiftError extends Error {
  constructor(message: string, readonly details: Pick<ShiftActionState, 'isStale'> = {}) {
    super(message);
  }
}

export type Move = Extract<Entry, { kind: 'in' | 'out' }>;
export type Count = Extract<Entry, { kind: 'count' }>;
export type End = Extract<Entry, { kind: 'end' }>;

export const movesOf = ({ entries }: Shift): readonly Move[] => entries.filter((entry): entry is Move => entry.kind === 'in' || entry.kind === 'out');
/** In order: the last one is what the shift came to. */
export const countsOf = ({ entries }: Shift): readonly Count[] => entries.filter((entry): entry is Count => entry.kind === 'count');
export const endOf = ({ entries }: Shift): End | null => entries.find((entry): entry is End => entry.kind === 'end') ?? null;

/** What someone said about this count, which is saved with whatever came after it. */
export const whyOf = (shift: Shift, count: Count): string | null => shift.entries.slice(shift.entries.indexOf(count) + 1).find(({ kind }) => kind === 'count' || kind === 'end')?.note ?? null;

const isPerson = (by: DoneBy | undefined, userId: string): boolean => by?.kind === 'person' && by.id === userId;
/** Theirs: they started it or counted it. */
export const isOwn = (shift: Shift, userId: string): boolean => isPerson(shift.by, userId) || countsOf(shift).some(({ by }) => isPerson(by, userId));

export const zoneOf = (restaurant: Restaurant): string => restaurant.outlets[0].timeZone;
/** It began on an earlier ordering day than now. */
export const isFromBefore = ({ startedAt }: Pick<Shift, 'startedAt'>, now: Date, timeZone: string): boolean => businessDay(new Date(startedAt), timeZone) < businessDay(now, timeZone);

/** The shift that started over this one, which nobody counted. */
export const passedOverBy = (shift: Shift | null): Shift['next'] => (shift && countsOf(shift).length === 0 ? shift.next : null);

/** From the start to a count. Cash taken after it isn't in the count. */
export const spanOf = ({ startedAt }: Pick<Shift, 'startedAt'>, until: string): Span => ({ after: startedAt, until });

/** Until when cash that reaches us later goes under this shift: the next start, so none is ever between two shifts. Before that, until the last count. Null while it is open. */
export const coversUntil = (shift: Shift): string | null => shift.next?.startedAt ?? countsOf(shift).at(-1)?.at ?? null;

/** Now, or just as late as what came before it: two servers' clocks can differ a little, and time never runs back in a drawer. */
export const notBefore = (now: Date, last: string | undefined): string => (last && last > now.toISOString() ? last : now.toISOString());

const total = (entries: readonly { readonly paise: number }[]): number => entries.reduce((sum, { paise }) => sum + paise, 0);

/** Someone with another name since the morning is still one person. What isn't confirmed as theirs stays apart. */
const sameHand = (by: DoneBy | undefined): string => JSON.stringify(by?.kind === 'person' ? [by.id, by.sentBy?.id, by.noted?.id, by.isPicked] : (by ?? null));

/** Everything a shift came to at one moment. */
export function recordOf(shift: Shift, happened: MoneyDuring): FrozenRecord {
  const moved = (what: 'payment' | 'refund', method: 'cash' | 'upi' | 'card') => happened.flatMap((entry) => (entry.what === what && entry.method === method ? [entry] : []));
  const [taken, given] = [moved('payment', 'cash'), moved('refund', 'cash')];
  const kept = (method: 'upi' | 'card'): number => total(moved('payment', method)) - total(moved('refund', method));
  const [takenPaise, givenBackPaise] = [total(taken), total(given)];
  const putIn = total(movesOf(shift).filter(({ kind }) => kind === 'in'));
  const takenOut = total(movesOf(shift).filter(({ kind }) => kind === 'out'));
  const hands = Map.groupBy([...taken, ...given], ({ by }) => sameHand(by));
  return {
    takenPaise,
    givenBackPaise,
    expectedPaise: shift.startPaise + takenPaise + putIn - givenBackPaise - takenOut,
    upiPaise: kept('upi'),
    cardPaise: kept('card'),
    cashBy: [...hands.values()].map((entries) => ({ by: entries[0].by, takenPaise: total(entries.filter(({ what }) => what === 'payment')), givenBackPaise: total(entries.filter(({ what }) => what === 'refund')) })),
    discounts: happened.flatMap((entry) => (entry.what === 'discount' ? [{ at: entry.at, paise: entry.paise, by: entry.by, billId: entry.billId, billNumber: entry.billNumber, reason: entry.reason }] : [])),
    refunds: happened.flatMap((entry) => (entry.what === 'refund' ? [{ at: entry.at, paise: entry.paise, by: entry.by, billId: entry.billId, billNumber: entry.billNumber, method: entry.method }] : [])),
    cancellations: happened.flatMap((entry) => (entry.what === 'cancellation' ? [{ at: entry.at, paise: entry.paise, by: entry.by, orderNumber: entry.orderNumber }] : [])),
  };
}
