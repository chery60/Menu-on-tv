import type { ActionState } from '@/app/studio/action-state';
import type { DoneBy } from '@/features/orders/done-by';

/**
 * What the shift pages read and call (MT-118). Types and limits only, safe to import in the browser. One drawer, so one
 * shift at a time. Money is in paise and times are ISO.
 *
 * What the drawer should hold is worked out on the server and is in nothing here before a count: not for an owner either.
 */

export const SHIFT_LIMITS = { reason: 60, why: 120 } as const;
/** After this long, Today says the shift is still open. */
export const LONG_SHIFT_MS = 16 * 60 * 60_000;

/** Null: not recorded. */
export type Who = DoneBy | null;

/** Cash put in or taken out that wasn't a sale. */
export interface CashMove {
  readonly id: string;
  readonly kind: 'in' | 'out';
  readonly paise: number;
  readonly reason: string;
  readonly at: string;
  /** Only for someone who sees every shift. */
  readonly by?: Who;
}

/** `loadDrawer`: the page a shift is started, run and ended on. */
export interface DrawerPage {
  readonly timeZone: string;
  readonly drawer: Drawer;
  /** This person may open the list of every shift. */
  readonly seesAll: boolean;
}

export type Drawer = NoShift | OpenShift | CountedShift;

export interface BeforeStart {
  /** What stayed in the drawer last time. Null when nobody said, or there was no shift yet. */
  readonly leftPaise: number | null;
  /** Cash was taken since the last count. Before the first shift ever: today. */
  readonly cashSince: boolean;
}

export interface NoShift extends BeforeStart {
  readonly status: 'none';
  /** The last shift, when it was this person's or they see every one. */
  readonly last: ShiftResult | null;
}

export interface OpenShift {
  readonly status: 'open';
  readonly shiftId: string;
  readonly startedAt: string;
  readonly startPaise: number;
  /** Oldest first. */
  readonly moves: readonly CashMove[];
  /** Open for longer than `LONG_SHIFT_MS`. */
  readonly isLong: boolean;
  /** It began on an earlier ordering day, which turns over at 4 am: a new one can start over it (`StartShift.over`). */
  readonly isFromBefore: boolean;
  /** Only for someone who sees every shift. */
  readonly startedBy?: Who;
}

/** Counted, and nobody has said yet what stays in the drawer. Anyone who may run a shift can finish it, or start the next one without. */
export interface CountedShift extends BeforeStart {
  readonly status: 'counted';
  readonly shiftId: string;
  readonly startedAt: string;
  readonly countedAt: string;
  /** The count to name in `CountAgain` and `EndShift`. */
  readonly count: 1 | 2;
  readonly startPaise: number;
  readonly countedPaise: number;
  /** The first count can be made again, once. */
  readonly canCountAgain: boolean;
  /** Null when it is someone else's shift and this person doesn't see every one: they can still say what stays. */
  readonly result: ShiftResult | null;
}

/** What a count came to. Only ever sent once there is one. */
export interface ShiftResult {
  readonly shiftId: string;
  readonly startedAt: string;
  /** The last count. Cash taken later isn't in it. */
  readonly endedAt: string;
  readonly startPaise: number;
  /** Cash taken for bills, by anyone, on any device. */
  readonly takenPaise: number;
  readonly putIn: readonly CashMove[];
  readonly givenBackPaise: number;
  readonly takenOut: readonly CashMove[];
  /** Can be below nothing, when more was taken out than we know came in. */
  readonly expectedPaise: number;
  readonly countedPaise: number;
  readonly staysPaise: number | null;
  /** Cash that reached us after the count, less any given back: from the shift, and from between its count and the next start once there is one. It changes nothing above. 0 when there is none. */
  readonly latePaise: number;
  /**
   * What needed a look on the device that counted, at that moment and by its own word, or null. It isn't in anything above.
   * It stays as it was: once somebody sorted the sale out, its cash is in `latePaise` too.
   */
  readonly needsLook: NeedsLook | null;
}

export interface NeedsLook {
  readonly sales: number;
  /** 0 when none of it was cash, or we can't tell. */
  readonly cashPaise: number;
}

/** `loadShift`: one that was counted. `record` only for someone who sees every shift. */
export interface ShiftPage {
  readonly timeZone: string;
  readonly result: ShiftResult;
  readonly record?: ShiftRecord;
}

export interface ShiftRecord {
  readonly startedBy: Who;
  /** Null when nobody said what stays. */
  readonly endedBy: Who;
  /** One or two, in order. The last one is the result. */
  readonly counts: readonly ShiftCount[];
  readonly upiPaise: number;
  readonly cardPaise: number;
  /** Adds up to the cash taken and given back in the result. */
  readonly cashBy: readonly { readonly by: Who; readonly takenPaise: number; readonly givenBackPaise: number }[];
  readonly discounts: readonly (MoneyEvent & { readonly billId: string; readonly billNumber: number; readonly reason: string })[];
  readonly refunds: readonly (MoneyEvent & { readonly billId: string; readonly billNumber: number; readonly method: 'cash' | 'upi' | 'card' })[];
  readonly cancellations: readonly (MoneyEvent & { readonly orderNumber: number })[];
}

export interface MoneyEvent {
  readonly at: string;
  readonly paise: number;
  readonly by: Who;
}

export interface ShiftCount {
  readonly at: string;
  readonly by: Who;
  readonly expectedPaise: number;
  readonly countedPaise: number;
  /** "Do you know why?", in the words of whoever counted. */
  readonly why: string | null;
}

/** `loadShifts`: every shift, newest first, for someone who sees every one. */
export interface ShiftsPage {
  readonly timeZone: string;
  readonly shifts: readonly ShiftRow[];
  /** Ask `loadShifts` for the ones before this number. Null when these are all. */
  readonly before: number | null;
}

export interface ShiftRow {
  readonly shiftId: string;
  readonly startedAt: string;
  readonly startedBy: Who;
  /** A later shift has started, so nothing more is added to this one. With `counted` null, nobody ever counted it. */
  readonly isOver: boolean;
  /** Set when nobody counted it and a later one started over it. */
  readonly passedOver: PassedOver | null;
  /** Null until it is counted: there is nothing to say about its cash before that. */
  readonly counted: { readonly endedAt: string; readonly by: Who; readonly expectedPaise: number; readonly countedPaise: number; readonly latePaise: number } | null;
}

/** A fact, never a result: nobody counted, so nothing here is short or extra. */
export interface PassedOver {
  /** When the next shift started, by whom, and with how much in the drawer. */
  readonly at: string;
  readonly by: Who;
  readonly nextStartPaise: number;
  /** What this drawer should have held at that moment, frozen then. Null when it couldn't be worked out. */
  readonly expectedPaise: number | null;
  /** As in `ShiftResult`: cash from this shift that reached us later. It isn't in `expectedPaise`. */
  readonly latePaise: number;
}

/** `loadPassedOver`: how that figure is made up. Only for someone who sees every shift. */
export interface PassedOverPage {
  readonly timeZone: string;
  readonly startedAt: string;
  readonly startedBy: Who;
  readonly startPaise: number;
  readonly putIn: readonly CashMove[];
  readonly takenOut: readonly CashMove[];
  readonly passedOver: PassedOver;
  /** Frozen with it, and null when `expectedPaise` is. */
  readonly record: (Pick<ShiftResult, 'takenPaise' | 'givenBackPaise'> & Omit<ShiftRecord, 'counts' | 'startedBy' | 'endedBy'>) | null;
}

/* ---- Actions ---- */

/** Every `key` is made by the page for one save, and kept when that save is tried again, so nothing is recorded twice. */
interface Keyed {
  readonly key: string;
}

export interface StartShift extends Keyed {
  readonly cashPaise: number;
  /** The open shift this one starts over, because nobody counted it. Only one that `isFromBefore`, and still the latest. */
  readonly over?: string;
}

export interface MoveCash extends Keyed {
  readonly shiftId: string;
  readonly kind: 'in' | 'out';
  readonly paise: number;
  readonly reason: string;
}

export interface CountShift extends Keyed {
  readonly shiftId: string;
  readonly countedPaise: number;
  /** `onDeviceNow(sales, startedAt)` in `on-device.ts`. `waiting` goes by itself, and refuses the count until it has gone. `needsLook` doesn't: it is kept with the count. */
  readonly onDevice: { readonly waiting: number; readonly needsLook: NeedsLook };
  /** Set to count again: why the first count didn't match, or empty. Without it this is the first count. */
  readonly again?: { readonly why: string };
}

export interface EndShift extends Keyed {
  readonly shiftId: string;
  /** The count the page showed. */
  readonly count: 1 | 2;
  readonly staysPaise: number;
  /** Why that count didn't match, or empty. Not kept when it matched. */
  readonly why: string;
}

export interface ShiftActionState extends ActionState {
  /** Someone else got there first: nothing was saved, and the page should be read again. */
  readonly isStale?: true;
}

/** Each refreshes the page when it worked, so the answer to a count comes as the page's new `drawer`. */
export interface ShiftActions {
  startShiftAction(request: StartShift): Promise<ShiftActionState>;
  moveCashAction(request: MoveCash): Promise<ShiftActionState>;
  countShiftAction(request: CountShift): Promise<ShiftActionState>;
  endShiftAction(request: EndShift): Promise<ShiftActionState>;
}
