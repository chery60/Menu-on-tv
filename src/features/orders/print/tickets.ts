import type { BoardLine, BoardTicket, KitchenBoard } from '../contract';

/** Which dishes on a kitchen display still have to go on paper (MT-114). Pure. */

const KEPT = 600;

/** A combo that breaks moves some of a dish to a line of its own, `<id>+2`: the same food, already on paper. */
const sourceOf = (lineId: string): string => lineId.replace(/(\+\d+)+$/, '');

const linesOf = (tickets: readonly BoardTicket[]): readonly BoardLine[] => tickets.flatMap((ticket) => ticket.lines);

export interface TicketToPrint {
  readonly ticket: BoardTicket;
  readonly lines: readonly BoardLine[];
  readonly added: boolean;
}

/** Dishes nobody has started and no slip shows yet. Once a cook has started one, they have seen it on the screen. */
export function toPrint(board: KitchenBoard, printed: readonly string[]): readonly TicketToPrint[] {
  const known = new Set(printed);
  const isKnown = (line: BoardLine): boolean => known.has(sourceOf(line.id));
  return board.tickets
    .map((ticket) => ({ ticket, lines: ticket.lines.filter((line) => line.state === 'waiting' && !isKnown(line)), added: ticket.lines.some(isKnown) }))
    .filter(({ lines }) => lines.length > 0);
}

/** The printed list with these dishes on it: the latest 600, and never without one that is still on the board. */
export function withPrinted(printed: readonly string[], lines: readonly BoardLine[], board: KitchenBoard): readonly string[] {
  const onBoard = new Set(linesOf(board.tickets).map((line) => sourceOf(line.id)));
  const all = [...new Set([...printed, ...lines.map((line) => sourceOf(line.id))])];
  return all.filter((id, index) => index >= all.length - KEPT || onBoard.has(id));
}

/** Everything on the board counts as on paper: a printer connected in a rush starts with the next order. */
export const startFrom = (board: KitchenBoard): readonly string[] => withPrinted([], linesOf(board.tickets), board);
