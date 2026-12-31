import type { Pickup } from './on-tv';
import type { ReadyNumber } from './message';

/** Which numbers a TV's strip shows at a moment (MT-40). Pure. Widths are in cqmin, as in screen.css (.scr-ready). */

/** How long a new number stands out. */
export const NEW_MS = 10_000;
/** Every number comes round within this long, until there are so many that a turn would be too short to read. */
const ROUND_MS = 20_000;
/** Longer than a glance needs, and nobody waits for their turn. */
const LONGEST_TURN_MS = 6_000;
const SHORTEST_TURN_MS = 2_500;

const DIGIT = 5.2;
const BLOCK = 3;
const GAP = 1;
/** "New orders take about 12 minutes." with its gap: on two lines, or in two languages on one each. */
export const WAIT = { one: 34, two: 64 } as const;
/** Between the label and the group's count, on a 16:9 TV and on one mounted on its side. */
export const ROOM = { wide: 128, tall: 62 } as const;

const widthOf = ({ number }: ReadyNumber): number => String(number).length * DIGIT + BLOCK + GAP;
const widthOfAll = (numbers: readonly ReadyNumber[]): number => numbers.reduce((sum, number) => sum + widthOf(number), 0);
const isNew = ({ readyAt }: ReadyNumber, now: number): boolean => now - readyAt < NEW_MS;

const turnOf = (round: number, groups: number): number => Math.max(SHORTEST_TURN_MS, Math.min(LONGEST_TURN_MS, Math.floor(round / groups)));

/** `pinned` in every group, then as many of the others as fit. */
function pack(numbers: readonly ReadyNumber[], pinned: readonly ReadyNumber[], room: number): readonly (readonly ReadyNumber[])[] {
  const left = room - widthOfAll(pinned);
  const groups: ReadyNumber[][] = [];
  let used = Infinity;
  for (const number of numbers.filter((entry) => !pinned.includes(entry))) {
    if (used + widthOf(number) > left) {
      groups.push([...pinned]);
      used = 0;
    }
    groups[groups.length - 1].push(number);
    used += widthOf(number);
  }
  return groups;
}

/**
 * In as few groups as fit, in order. A new number is in every group while it stands out, so nobody misses it,
 * when the others can all come round beside it before it stops. When too many are up for that, all take turns alike.
 */
export function groupsOf(numbers: readonly ReadyNumber[], room: number, now: number): { readonly groups: readonly (readonly ReadyNumber[])[]; readonly turn: number } {
  if (widthOfAll(numbers) <= room) return { groups: [numbers], turn: LONGEST_TURN_MS };
  const widest = Math.max(...numbers.map(widthOf));
  const pinned = numbers.filter((number, index) => isNew(number, now) && widthOfAll(numbers.slice(0, index + 1)) + widest <= room);
  const beside = pack(numbers, pinned, room);
  if (pinned.length > 0 && beside.length * SHORTEST_TURN_MS <= NEW_MS) return { groups: beside, turn: turnOf(NEW_MS, beside.length) };
  const groups = pack(numbers, [], room);
  return { groups, turn: turnOf(ROUND_MS, groups.length) };
}

export interface Strip {
  readonly numbers: readonly (ReadyNumber & { readonly isNew: boolean })[];
  /** From 1. */
  readonly group: number;
  readonly groups: number;
  /** Null when there is none, or when the numbers need its room. */
  readonly waitMinutes: number | null;
  /** When this changes by itself; null when it doesn't. */
  readonly until: number | null;
}

/** `now` is this TV's own clock; `sharedNow` is the corrected one, so TVs side by side take turns together. */
export function stripAt({ numbers, waitMinutes }: Pick<Pickup, 'numbers' | 'waitMinutes'>, room: number, waitWidth: number, now: number, sharedNow = now): Strip {
  const { groups, turn } = groupsOf(numbers, room, now);
  const index = Math.floor(sharedNow / turn) % groups.length;
  const ends = [...numbers.filter((number) => isNew(number, now)).map(({ readyAt }) => readyAt + NEW_MS), ...(groups.length > 1 ? [now + turn - (sharedNow % turn)] : [])];
  return {
    numbers: groups[index].map((number) => ({ ...number, isNew: isNew(number, now) })),
    group: index + 1,
    groups: groups.length,
    waitMinutes: numbers.length === 0 || widthOfAll(numbers) + waitWidth <= room ? waitMinutes : null,
    until: ends.length === 0 ? null : Math.min(...ends),
  };
}
