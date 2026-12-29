import type { BoardLine, BoardOrder, BoardTicket, KitchenBoard } from '../../contract';
import { cookingOrder, type SequenceTicket } from '../../sequence';

/** Boards for tests, put in order by the real cooking order (MT-108). */

const MINUTE = 60_000;
export const NOW = Date.parse('2026-12-29T07:35:00.000Z');

export interface OrderSpec {
  readonly number: number;
  readonly minutesAgo: number;
  readonly table?: string;
  readonly pickupName?: string;
  readonly station?: string;
  readonly test?: boolean;
  readonly startedMinutesAgo?: number;
  readonly dishes: readonly { readonly name: string; readonly nameHi?: string; readonly quantity?: number; readonly note?: string; readonly prep?: number; readonly nonveg?: boolean; readonly size?: string; readonly station?: string }[];
}

const iso = (time: number): string => new Date(time).toISOString();
const keyOf = (line: { readonly itemId: string; readonly size: string }): string => `${line.itemId}|${line.size}`;

export function makeBoard(orders: readonly OrderSpec[], options: { readonly stations?: readonly string[]; readonly now?: number } = {}): KitchenBoard {
  const now = options.now ?? NOW;
  const built = orders.flatMap((order) => {
    const stations = [...new Set(order.dishes.map((dish) => dish.station ?? order.station ?? 'Kitchen'))];
    const startedAt = order.startedMinutesAgo === undefined ? null : now - order.startedMinutesAgo * MINUTE;
    return stations.map((station) => {
      const dishes = order.dishes.filter((dish) => (dish.station ?? order.station ?? 'Kitchen') === station);
      const lines: readonly BoardLine[] = dishes.map((dish, index) => ({
        id: `o${order.number}-${station}-${index}`,
        itemId: dish.name.toLowerCase().replace(/\W+/g, '-'),
        name: dish.name,
        nameHi: dish.nameHi ?? '',
        size: dish.size ?? '',
        diet: dish.nonveg ? 'nonveg' : 'veg',
        quantity: dish.quantity ?? 1,
        note: dish.note ?? '',
        state: startedAt ? 'cooking' : 'waiting',
        startedAt: startedAt ? iso(startedAt) : null,
      }));
      const id = `o${order.number}:${station}`;
      const sequence: SequenceTicket = {
        id,
        orderId: `o${order.number}`,
        number: order.number,
        stationId: station,
        queuedAt: now - order.minutesAgo * MINUTE,
        startedAt,
        lines: lines.map((line, index) => ({ dishKey: keyOf(line), prepMinutes: dishes[index].prep ?? 8, state: startedAt ? 'cooking' : 'waiting' })),
      };
      return { order, station, id, lines, sequence, waitingOn: stations.filter((other) => other !== station) };
    });
  });
  const stations = options.stations ?? [...new Set(built.map((entry) => entry.station))];
  const tickets = cookingOrder(built.map((entry) => entry.sequence), new Set(stations), now).map(({ id, dueAt, reason }): BoardTicket => {
    const { order, station, lines, sequence, waitingOn } = built.find((entry) => entry.id === id)!;
    return {
      id,
      orderId: sequence.orderId,
      number: order.number,
      service: order.table ? 'dine-in' : 'takeaway',
      source: order.table ? 'table' : 'reception',
      table: order.table ?? null,
      pickupName: order.pickupName ?? '',
      station,
      covering: false,
      test: order.test ?? false,
      lines,
      cooking: sequence.startedAt !== null,
      queuedAt: iso(sequence.queuedAt),
      dueAt: iso(dueAt),
      reason,
      waitingOn,
    };
  });
  const lines = tickets.flatMap((ticket) => ticket.lines);
  const totals = [...new Set(lines.map(keyOf))]
    .map((key) => {
      const same = lines.filter((line) => keyOf(line) === key);
      return { key, name: same[0].name, size: same[0].size, quantity: same.reduce((sum, line) => sum + line.quantity, 0), waitingLineIds: same.filter((line) => line.state === 'waiting').map((line) => line.id) };
    })
    .sort((a, b) => b.quantity - a.quantity);
  return { version: `v${now}-${orders.length}`, restaurant: 'Chai Point Corner', display: 'Kitchen', stations, now, tickets, totals, ready: [], awaitingPayment: [], recent: [] };
}

export const boardOrder = (number: number, more: Partial<BoardOrder> = {}): BoardOrder => ({
  orderId: `o${number}`,
  number,
  service: 'takeaway',
  table: null,
  pickupName: '',
  totalPaise: 24_000,
  paid: false,
  test: false,
  since: iso(NOW - 3 * MINUTE),
  lineIds: [`o${number}-Kitchen-0`],
  ...more,
});
