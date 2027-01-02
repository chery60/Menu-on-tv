import type { BoardLine, BoardOrder, BoardTicket, KitchenBoard } from '../../contract';
import type { KitchenMove, OrderService } from '../../schema';

/**
 * What a kitchen display works out for itself (MT-107 slice 3), kept pure: how a tap looks before the server answers,
 * how to take it back, and where each ticket sits so nothing slides under a finger.
 */

const MINUTE = 60_000;
/** In minutes. */
const HOUR = 60;
const DAY = 24 * HOUR;

const isOpen = (line: BoardLine): boolean => line.state === 'waiting' || line.state === 'cooking';
export const openLines = (ticket: BoardTicket): readonly BoardLine[] => ticket.lines.filter(isOpen);
const idsOf = (lines: readonly BoardLine[]): readonly string[] => lines.map((line) => line.id);

/* ---------- Words ---------- */

export const minutesSince = (time: string, now: number): number => Math.max(0, Math.floor((now - Date.parse(time)) / MINUTE));
export function agoText(time: string, now: number): string {
  const minutes = minutesSince(time, now);
  if (minutes === 0) return 'just now';
  if (minutes < HOUR) return `${minutes} min ago`;
  if (minutes < DAY) return `${[`${Math.floor(minutes / HOUR)} h`, minutes % HOUR === 0 ? '' : `${minutes % HOUR} min`].filter(Boolean).join(' ')} ago`;
  const days = Math.floor(minutes / DAY);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}
export const minutesLate = (ticket: BoardTicket, now: number): number => Math.floor((now - Date.parse(ticket.dueAt)) / MINUTE);

export function where(order: { readonly service: OrderService; readonly table: string | null }): string {
  return order.table ?? (order.service === 'takeaway' ? 'Takeaway' : 'Eat here');
}

const clock = (time: number): string => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(time).replace(/ ?[ap]m$/i, '');

/** The moment this ticket should start, when it is better held for now. */
export function heldUntil(ticket: BoardTicket, now: number): number | null {
  return ticket.reason?.kind === 'finish-together' && ticket.reason.startAt > now ? ticket.reason.startAt : null;
}

/** Why a ticket is where it is, in a few words. */
export function reasonText(ticket: BoardTicket, board: KitchenBoard, now: number): string | null {
  const { reason } = ticket;
  if (!reason) return null;
  switch (reason.kind) {
    case 'rest-ready':
      return 'Rest of the order is ready';
    case 'quick':
      return `Quick, ${reason.minutes} min`;
    case 'same-dish': {
      const dish = board.totals.find((total) => total.key === reason.dishKey)?.name ?? ticket.lines[0]?.name;
      return dish ? `Same as the ${dish} on now` : 'Same dish as on now';
    }
    case 'finish-together':
      return reason.startAt > now ? `Start at ${clock(reason.startAt)} to finish together` : null;
  }
}

/** Written for the guest, who reads the one the cook picks. */
export const CANCEL_REASONS = ['Sorry, we’ve run out of what you ordered.', 'Sorry, the kitchen is closing.', 'Sorry, we’re too busy to make this now.', 'Cancelled at the counter.'] as const;

/* ---------- Taps ---------- */

const advance = (board: KitchenBoard, ids: ReadonlySet<string>, change: (line: BoardLine) => BoardLine): readonly BoardTicket[] =>
  board.tickets.map((ticket) => {
    if (!ticket.lines.some((line) => ids.has(line.id))) return ticket;
    const lines = ticket.lines.map((line) => (ids.has(line.id) ? change(line) : line));
    return { ...ticket, lines, cooking: lines.some((line) => line.state === 'cooking' || line.state === 'done') };
  });

/** Totals count what is still to make, so they follow the lines that just left. */
function lowerTotals(board: KitchenBoard, gone: readonly BoardLine[], started: ReadonlySet<string>): KitchenBoard['totals'] {
  return board.totals
    .map((total) => ({
      ...total,
      quantity: total.quantity - gone.filter((line) => line.name === total.name && line.size === total.size).reduce((sum, line) => sum + line.quantity, 0),
      waitingLineIds: total.waitingLineIds.filter((id) => !started.has(id)),
    }))
    .filter((total) => total.quantity > 0);
}

const without = (orders: readonly BoardOrder[], orderId: string): readonly BoardOrder[] => orders.filter((order) => order.orderId !== orderId);

/** The board as it will be once the server has this tap, shown at once so the screen never feels slow. */
export function applyMove(board: KitchenBoard, move: KitchenMove): KitchenBoard {
  switch (move.type) {
    case 'start': {
      const ids = new Set(move.lineIds);
      const startedAt = new Date(board.now).toISOString();
      return { ...board, tickets: advance(board, ids, (line) => (line.state === 'waiting' ? { ...line, state: 'cooking', startedAt } : line)), totals: lowerTotals(board, [], ids) };
    }
    case 'done':
    case 'unavailable': {
      const ids = new Set(move.type === 'done' ? move.lineIds : [move.lineId]);
      const gone = board.tickets.flatMap((ticket) => ticket.lines).filter((line) => ids.has(line.id) && isOpen(line));
      const state = move.type === 'done' ? 'done' : 'unavailable';
      const tickets = advance(board, ids, (line) => (isOpen(line) ? { ...line, state } : line)).filter((ticket) => ticket.lines.some(isOpen));
      return { ...board, tickets, totals: lowerTotals(board, gone, ids) };
    }
    case 'undo':
      return { ...board, tickets: advance(board, new Set(move.lineIds), (line) => (line.state === 'done' ? { ...line, state: 'cooking' } : line.state === 'cooking' ? { ...line, state: 'waiting', startedAt: null } : line)) };
    case 'complete': {
      const order = board.ready.find((entry) => entry.orderId === move.orderId);
      return { ...board, ready: without(board.ready, move.orderId), recent: order ? [order, ...board.recent] : board.recent };
    }
    case 'reopen': {
      const order = board.recent.find((entry) => entry.orderId === move.orderId);
      return { ...board, recent: without(board.recent, move.orderId), ready: order ? [...board.ready, order] : board.ready };
    }
    case 'paid':
      return { ...board, awaitingPayment: without(board.awaitingPayment, move.orderId) };
    case 'cancel':
      return { ...board, tickets: board.tickets.filter((ticket) => ticket.orderId !== move.orderId), ready: without(board.ready, move.orderId), awaitingPayment: without(board.awaitingPayment, move.orderId) };
    case 'refunded':
      return board;
  }
}

/** The moves that take `move` back, or none when it can't be. Only lines the tap changed, one step at a time. */
export function reverse(board: KitchenBoard, move: KitchenMove): readonly KitchenMove[] {
  if (move.type === 'complete') return [{ type: 'reopen', orderId: move.orderId }];
  if (move.type === 'reopen') return [{ type: 'complete', orderId: move.orderId }];
  if (move.type !== 'start' && move.type !== 'done') return [];
  const lines = board.tickets.flatMap((ticket) => ticket.lines).filter((line) => move.lineIds.includes(line.id));
  const waiting = idsOf(lines.filter((line) => line.state === 'waiting'));
  if (move.type === 'start') return waiting.length > 0 ? [{ type: 'undo', lineIds: [...waiting] }] : [];
  const open = idsOf(lines.filter(isOpen));
  return [open, waiting].filter((ids) => ids.length > 0).map((ids) => ({ type: 'undo', lineIds: [...ids] }));
}

export const lineIdsOn = (board: KitchenBoard): readonly string[] => board.tickets.flatMap((ticket) => ticket.lines.map((line) => line.id));

/** Dishes this display hasn't shown before, in a new order or added to one: what the chime is for. */
export const arrivals = (seen: ReadonlySet<string>, board: KitchenBoard): readonly string[] => lineIdsOn(board).filter((id) => !seen.has(id));

/* ---------- Places ---------- */

export interface Layout {
  /** Tickets to start, in order. The first is what to make next. */
  readonly waiting: readonly string[];
  /** Tickets being cooked. Each keeps its column until it leaves. */
  readonly columns: readonly (readonly string[])[];
  /** Each ticket as last placed, for one that leaves the board while a finger is down. */
  readonly tickets: Readonly<Record<string, BoardTicket>>;
  /** Tickets already on screen that this change moved: a tap aimed at one may have been meant for another. */
  readonly moved: readonly string[];
}

export const EMPTY_LAYOUT: Layout = { waiting: [], columns: [[]], tickets: {}, moved: [] };

const HEADER_WEIGHT = 2;
const weight = (ticket: BoardTicket | undefined): number => (ticket ? HEADER_WEIGHT + ticket.lines.reduce((sum, line) => sum + (line.note ? 2 : 1), 0) : 0);

const spot = (layout: Layout): ReadonlyMap<string, string> =>
  new Map([...layout.waiting.map((id, index) => [id, `w${index}`] as const), ...layout.columns.flatMap((column, at) => column.map((id, index) => [id, `${at}:${index}`] as const))]);

/** Gives every ticket its place. `leaving` are just finished: they hold their slot for a moment, so nothing moves up under a second tap. */
export function settle(previous: Layout, board: KitchenBoard, columnCount: number, leaving: readonly BoardTicket[]): Layout {
  const onBoard = new Set(board.tickets.map((ticket) => ticket.id));
  const shown = [...board.tickets, ...leaving.filter((ticket) => !onBoard.has(ticket.id))];
  const tickets = Object.fromEntries(shown.map((ticket) => [ticket.id, ticket]));
  const cooking = shown.filter((ticket) => ticket.cooking).map((ticket) => ticket.id);
  const kept = previous.columns.length === columnCount ? previous.columns.map((column) => column.filter((id) => cooking.includes(id))) : Array.from({ length: columnCount }, (): string[] => []);
  const columns = cooking
    .filter((id) => !kept.some((column) => column.includes(id)))
    .reduce((current: readonly (readonly string[])[], id) => {
      const heights = current.map((column) => column.reduce((sum, entry) => sum + weight(tickets[entry]), 0));
      const lightest = heights.indexOf(Math.min(...heights));
      return current.map((column, index) => (index === lightest ? [...column, id] : column));
    }, kept);
  const next: Layout = { waiting: shown.filter((ticket) => !ticket.cooking).map((ticket) => ticket.id), columns, tickets, moved: [] };
  const before = spot(previous);
  return { ...next, moved: [...spot(next)].filter(([id, place]) => before.has(id) && before.get(id) !== place).map(([id]) => id) };
}
