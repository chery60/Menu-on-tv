/**
 * What to cook next (MT-108): puts one kitchen's tickets in order. Pure, so every display agrees.
 *
 * A ticket's place is a moment in time, its start-by, moved by a few fixed credits. Because start-by never changes as
 * new orders arrive and the credits are capped, no ticket can be passed over for long.
 */

const MINUTE = 60_000;
/** A quick ticket may pass a slow one placed at most this much earlier. */
export const QUICK_CREDIT_MS = 5 * MINUTE;
/** A ticket of the dish being made now may move up this much, to share the pan. */
export const SAME_DISH_CREDIT_MS = 4 * MINUTE;
/** The last ticket of an order whose other dishes are done moves up this much: that food is getting cold. */
export const REST_READY_CREDIT_MS = 5 * MINUTE;
/** Together, the credits never move a ticket more than this. */
export const MAX_CREDIT_MS = 5 * MINUTE;
/** How long a dish takes when the owner hasn't said. */
export const DEFAULT_PREP_MINUTES = 8;

export interface SequenceLine {
  /** The same dish in the same size shares a key. */
  readonly dishKey: string;
  readonly prepMinutes: number;
  readonly state: 'waiting' | 'cooking' | 'done';
}

export interface SequenceTicket {
  readonly id: string;
  readonly orderId: string;
  readonly number: number;
  readonly stationId: string;
  readonly queuedAt: number;
  /** When the first dish was started, or null. */
  readonly startedAt: number | null;
  readonly lines: readonly SequenceLine[];
}

export type TicketReason =
  | { readonly kind: 'same-dish'; readonly dishKey: string }
  | { readonly kind: 'rest-ready' }
  | { readonly kind: 'quick'; readonly minutes: number }
  /** Hold it: started at `startAt`, it finishes with the rest of the order. */
  | { readonly kind: 'finish-together'; readonly startAt: number };

export interface SequencedTicket {
  readonly id: string;
  /** When it should be finished. */
  readonly dueAt: number;
  readonly reason: TicketReason | null;
}

const isOpen = (line: SequenceLine): boolean => line.state !== 'done';
/** Dishes on one ticket cook side by side, so the ticket takes as long as its slowest one. */
const minutesFor = (ticket: SequenceTicket): number => Math.max(0, ...ticket.lines.map((line) => line.prepMinutes));

interface Placed {
  readonly ticket: SequenceTicket;
  readonly startBy: number;
  readonly dueAt: number;
  readonly restReady: boolean;
}

/** `tickets` is every open order's tickets at every station: an order's other stations decide when this one should start. */
function place(ticket: SequenceTicket, tickets: readonly SequenceTicket[]): Placed {
  const siblings = tickets.filter((other) => other.orderId === ticket.orderId);
  const others = siblings.filter((other) => other.id !== ticket.id);
  const restReady = others.length > 0 && others.every((other) => !other.lines.some(isOpen));
  const prep = minutesFor(ticket) * MINUTE;
  // Its own start counts, so a dish begun late isn't called late at once. Of the others, only slower tickets are worth waiting for:
  // a chai started late must not push back its order's biryani.
  const waitsFor = siblings.filter((other) => other.id === ticket.id || minutesFor(other) > minutesFor(ticket));
  const target = restReady ? ticket.queuedAt + prep : Math.max(...waitsFor.map((other) => (other.startedAt ?? other.queuedAt) + minutesFor(other) * MINUTE));
  return { ticket, startBy: Math.max(ticket.queuedAt, target - prep), dueAt: Math.max(target, ticket.queuedAt + prep), restReady };
}

/** Quick means quicker than usual: an ordinary dish gets nothing, or it would cancel out the other credits. */
const quickCredit = (minutes: number): number => Math.max(0, 1 - minutes / DEFAULT_PREP_MINUTES) * QUICK_CREDIT_MS;

/** Every ticket with something left to make, in the order to make them: those being cooked, then what to start next. */
export function cookingOrder(tickets: readonly SequenceTicket[], stationIds: ReadonlySet<string>, now: number): readonly SequencedTicket[] {
  const mine = tickets.filter((ticket) => stationIds.has(ticket.stationId) && ticket.lines.some(isOpen)).map((ticket) => place(ticket, tickets));
  const cooking = mine.filter(({ ticket }) => ticket.startedAt !== null).sort((a, b) => (a.ticket.startedAt ?? 0) - (b.ticket.startedAt ?? 0) || a.ticket.number - b.ticket.number);
  const onNow = new Set(cooking.flatMap(({ ticket }) => ticket.lines.filter((line) => line.state === 'cooking').map((line) => line.dishKey)));

  const waiting = mine
    .filter(({ ticket }) => ticket.startedAt === null)
    .map((placed) => {
      const { ticket } = placed;
      const sameDish = ticket.lines.every((line) => onNow.has(line.dishKey));
      const quick = quickCredit(minutesFor(ticket));
      const credit = Math.min(MAX_CREDIT_MS, quick + (sameDish ? SAME_DISH_CREDIT_MS : 0) + (placed.restReady ? REST_READY_CREDIT_MS : 0));
      return { ...placed, sameDish, rank: placed.startBy - credit };
    })
    .sort((a, b) => a.rank - b.rank || a.ticket.queuedAt - b.ticket.queuedAt || a.ticket.number - b.ticket.number);

  return [
    ...cooking.map(({ ticket, dueAt }) => ({ id: ticket.id, dueAt, reason: null })),
    ...waiting.map(({ ticket, dueAt, startBy, restReady, sameDish }, index) => {
      const passed = waiting.slice(index + 1).some((other) => other.ticket.queuedAt < ticket.queuedAt);
      let reason: TicketReason | null = null;
      if (restReady) reason = { kind: 'rest-ready' };
      else if (startBy > now) reason = { kind: 'finish-together', startAt: startBy };
      else if (sameDish) reason = { kind: 'same-dish', dishKey: ticket.lines[0].dishKey };
      else if (passed && quickCredit(minutesFor(ticket)) > 0) reason = { kind: 'quick', minutes: minutesFor(ticket) };
      return { id: ticket.id, dueAt, reason };
    }),
  ];
}
