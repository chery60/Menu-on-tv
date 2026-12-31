import type { BoardOrder, BoardTicket, BoardTotal, KitchenBoard } from './contract';
import { versionOf } from './guest-view';
import { isAwaitingPayment, refOf } from './lifecycle';
import { isOver, type Order, type OrderLine } from './schema';
import { cookingOrder, type SequencedTicket, type SequenceTicket } from './sequence';
import { prepFor, stationFor, type Device, type Ordering, type Station } from './settings';

/** One kitchen display's board: its tickets in cooking order, what is ready, and what waits for payment. Pure. */

/** Two minutes without a check-in and a display or kiosk counts as off. */
export const DEVICE_ON_WITHIN_MS = 2 * 60_000;
export const RECENT = 5;

/** Each order once: a sweep can save an order between two reads, which then both return it. */
export const onceEach = (orders: readonly Order[]): readonly Order[] => [...new Map(orders.map((order) => [order.id, order])).values()];

/** When each device was last seen, by its id. */
export type CheckIns = Readonly<Record<string, string>>;

const isDeviceOn = (device: Device, checkIns: CheckIns, now: number): boolean => {
  const seenAt = checkIns[device.id];
  return seenAt !== undefined && now - Date.parse(seenAt) <= DEVICE_ON_WITHIN_MS;
};

export const displaysOn = (ordering: Ordering, checkIns: CheckIns, now: number): readonly Device[] => ordering.devices.filter((device) => device.kind === 'kitchen' && isDeviceOn(device, checkIns, now));

export const shows = (device: Device, stationId: string): boolean => device.stationIds === null || device.stationIds.includes(stationId);

const dishKey = (line: OrderLine): string => `${line.itemId}:${line.size}`;
const isToMake = (line: OrderLine): boolean => line.state === 'waiting' || line.state === 'cooking';

/** One order's dishes at one station. */
interface Ticket {
  readonly id: string;
  readonly order: Order;
  readonly station: Station;
  readonly lines: readonly OrderLine[];
}

const queuedAt = ({ queuedAt: queued, placedAt }: Order, line?: OrderLine): string => {
  const at = queued ?? placedAt;
  return line?.addedAt && line.addedAt > at ? line.addedAt : at;
};

/**
 * What the ticket's clock runs on: when its unfinished dishes joined the queue, and when the first of them was started.
 * Dishes added once the rest are done count from when they were added, so they aren't late the moment they arrive.
 */
function timing({ order, lines }: Pick<Ticket, 'order' | 'lines'>): { readonly queuedAt: string; readonly startedAt: string | null } {
  const since = lines.filter(isToMake).map((line) => queuedAt(order, line)).sort()[0] ?? queuedAt(order);
  const started = lines.filter((line) => queuedAt(order, line) >= since).flatMap((line) => line.startedAt ?? []).sort();
  return { queuedAt: since, startedAt: started[0] ?? null };
}

/** An order's dishes split by station, from the settings as they are now, so a dish never belongs to a station that is gone. */
function ticketsOf(order: Order, ordering: Ordering): readonly Ticket[] {
  const lines = order.lines.filter((line) => line.state !== 'unavailable');
  return ordering.stations
    .map((station) => ({ id: `${order.id}:${station.id}`, order, station, lines: lines.filter((line) => stationFor(ordering, line.categoryId).id === station.id) }))
    .filter((ticket) => ticket.lines.length > 0);
}

function toSequence({ id, order, station, lines }: Ticket, ordering: Ordering): SequenceTicket {
  const { queuedAt: since, startedAt } = timing({ order, lines });
  return {
    id,
    orderId: order.id,
    number: order.number,
    stationId: station.id,
    queuedAt: Date.parse(since),
    startedAt: startedAt ? Date.parse(startedAt) : null,
    lines: lines.map((line) => ({ dishKey: dishKey(line), prepMinutes: prepFor(ordering, line.categoryId), state: line.state === 'waiting' || line.state === 'cooking' ? line.state : 'done' })),
  };
}

/** Each dish still to make, most first. */
function totalsOf(tickets: readonly Ticket[]): readonly BoardTotal[] {
  const totals = tickets
    .flatMap((ticket) => ticket.lines)
    .filter(isToMake)
    .reduce((sums, line) => {
      const key = dishKey(line);
      const sum = sums.get(key) ?? { key, name: line.name, size: line.size, quantity: 0, waitingLineIds: [] };
      return sums.set(key, { ...sum, quantity: sum.quantity + line.quantity, waitingLineIds: line.state === 'waiting' ? [...sum.waitingLineIds, line.id] : sum.waitingLineIds });
    }, new Map<string, BoardTotal>());
  return [...totals.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}

function toBoardTicket({ order, station, lines, id }: Ticket, { dueAt, reason }: SequencedTicket, covering: boolean, siblings: readonly Ticket[]): BoardTicket {
  const { queuedAt: since, startedAt: begunAt } = timing({ order, lines });
  return {
    id,
    orderId: order.id,
    number: order.number,
    ref: refOf(order),
    service: order.service,
    source: order.source,
    table: order.table?.name ?? null,
    firstTable: order.firstTable?.name,
    pickupName: order.pickupName,
    station: station.name,
    covering,
    test: order.test,
    lines: lines.map(({ id: lineId, itemId, name, nameHi, size, diet, quantity, note, state, startedAt }) => ({ id: lineId, itemId, name, nameHi, size, diet, quantity, note, state, startedAt })),
    cooking: begunAt !== null,
    queuedAt: since,
    dueAt: new Date(dueAt).toISOString(),
    reason,
    waitingOn: siblings.filter((other) => other.id !== id && other.lines.some(isToMake)).map((other) => other.station.name),
  };
}

export interface BoardParts {
  readonly restaurant: string;
  readonly ordering: Ordering;
  readonly device: Device;
  readonly checkIns: CheckIns;
  /** Open orders and the latest finished ones, as the clock leaves them at `now`. */
  readonly orders: readonly Order[];
  readonly now: number;
}

export function kitchenBoard({ restaurant, ordering, device, checkIns, orders, now }: BoardParts): KitchenBoard {
  const on = displaysOn(ordering, checkIns, now);
  const own = ordering.stations.filter((station) => shows(device, station.id));
  const covered = ordering.stations.filter((station) => !own.includes(station) && !on.some((other) => shows(other, station.id)));
  const mine = new Set([...own, ...covered].map((station) => station.id));

  // Every station's tickets decide the cooking order, even the ones this display doesn't show.
  const making = orders.filter((order) => (order.state === 'placed' || order.state === 'preparing') && !isAwaitingPayment(order)).flatMap((order) => ticketsOf(order, ordering));
  const sequenced = cookingOrder(making.map((ticket) => toSequence(ticket, ordering)), mine, now).flatMap((place) => {
    const ticket = making.find((entry) => entry.id === place.id);
    return ticket ? [{ ticket, place }] : [];
  });

  const list = (wanted: (order: Order) => boolean, since: (order: Order) => string): readonly BoardOrder[] =>
    orders
      .filter(wanted)
      .map((order) => ({
        orderId: order.id,
        number: order.number,
        ref: refOf(order),
        service: order.service,
        table: order.table?.name ?? null,
        firstTable: isOver(order.state) ? undefined : order.firstTable?.name,
        pickupName: order.pickupName,
        totalPaise: order.totalPaise,
        paid: order.paidAt !== null,
        test: order.test,
        since: since(order),
        lineIds: order.lines.filter((line) => line.state !== 'unavailable' && mine.has(stationFor(ordering, line.categoryId).id)).map((line) => line.id),
      }))
      .sort((a, b) => a.since.localeCompare(b.since) || a.number - b.number);

  const content = {
    restaurant,
    display: device.name,
    stations: own.map((station) => station.name),
    tickets: sequenced.map(({ ticket, place }) => toBoardTicket(ticket, place, covered.includes(ticket.station), making.filter((other) => other.order.id === ticket.order.id))),
    totals: totalsOf(sequenced.map(({ ticket }) => ticket)),
    ready: list((order) => order.state === 'ready', (order) => order.readyAt ?? order.updatedAt),
    awaitingPayment: list(isAwaitingPayment, (order) => order.placedAt),
    recent: list((order) => order.state === 'completed', (order) => order.endedAt ?? order.updatedAt)
      .slice(-RECENT)
      .reverse(),
  };
  return { version: versionOf(content), now, ...content };
}
