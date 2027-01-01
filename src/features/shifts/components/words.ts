import { METHOD_NAMES } from '@/features/orders/bill';
import { byText } from '@/features/orders/components/billing/who-words';
import { rupees } from '@/features/orders/components/guest/cart';
import { businessDay, daysOn } from '@/features/orders/day';
import type { Drawer, PassedOver, PassedOverPage, ShiftPage, ShiftRecord, ShiftResult, ShiftRow, Who } from '../contract';

/** Everything the shift pages say with a time or a name in it. Made on the server, so a phone set to another time zone says the same. */

const at = (iso: string): Date => new Date(iso);
const timeText = (iso: string, timeZone: string): string => new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' }).format(at(iso));
/** "Thu 31 Dec", by the ordering day: a shift that starts at 1 am belongs to the night before. */
export const dayText = (iso: string, timeZone: string): string => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(at(businessDay(at(iso), timeZone))).replaceAll(',', '');

/** "10:42 pm", and the day too when it isn't the one everybody has in mind. */
const momentText = (iso: string, near: Date, timeZone: string): string => {
  const time = timeText(iso, timeZone);
  return businessDay(at(iso), timeZone) === businessDay(near, timeZone) ? time : `${time} on ${dayText(iso, timeZone)}`;
};

/** A name to put in a sentence, or null when there is none to put. */
const nameOf = (by: Who | undefined): string | null => (by ? byText(by) : null);

export interface MoveWords {
  readonly id: string;
  readonly says: string;
}

export interface DrawerWords {
  /** It began on an earlier ordering day. Not told by its age: one that opened at 5 pm is only 14 hours old at 7 am. */
  readonly isFromBefore: boolean;
  /** "Yesterday’s shift", "The shift from Tue 29 Dec" */
  readonly shift: string;
  /** "Open since 9:10 am. Ravi started it with ₹500." */
  readonly says: string;
  readonly moves: readonly MoveWords[];
}

function shiftText(startedAt: string, now: Date, timeZone: string): string {
  const [day, today] = [businessDay(at(startedAt), timeZone), businessDay(now, timeZone)];
  if (day === today) return 'The shift';
  return day === daysOn(today, -1) ? 'Yesterday’s shift' : `The shift from ${dayText(startedAt, timeZone)}`;
}

export function drawerWords(drawer: Drawer, timeZone: string, now: Date): DrawerWords {
  if (drawer.status === 'none') {
    const { last } = drawer;
    return { isFromBefore: false, shift: 'The last shift', says: last ? spanText(last, timeZone) : '', moves: [] };
  }
  const { startedAt, startPaise } = drawer;
  const isFromBefore = drawer.status === 'open' ? drawer.isFromBefore : businessDay(at(startedAt), timeZone) !== businessDay(now, timeZone);
  const shift = shiftText(startedAt, now, timeZone);
  if (drawer.status === 'counted') return { isFromBefore, shift, says: `Counted at ${momentText(drawer.countedAt, now, timeZone)}`, moves: [] };
  const name = nameOf(drawer.startedBy);
  return {
    isFromBefore,
    shift,
    says: `Open since ${momentText(startedAt, now, timeZone)}. ${name ? `${name} started it` : 'It started'} with ${rupees(startPaise)}.`,
    moves: drawer.moves.map((move) => ({ id: move.id, says: [nameOf(move.by), momentText(move.at, now, timeZone)].filter(Boolean).join(', ') })),
  };
}

/** "9:10 am to 10:42 pm" */
const spanText = ({ startedAt, endedAt }: Pick<ShiftResult, 'startedAt' | 'endedAt'>, timeZone: string): string => `${timeText(startedAt, timeZone)} to ${momentText(endedAt, at(startedAt), timeZone)}`;

/** One line under the day in the list of every shift. */
export function rowText({ startedAt, startedBy, counted }: ShiftRow, timeZone: string): string {
  if (!counted) return [`Started at ${timeText(startedAt, timeZone)}`, nameOf(startedBy)].filter(Boolean).join(' by ');
  const late = counted.latePaise === 0 ? '' : `. ${lateText(counted.latePaise)}`;
  return `${[spanText({ startedAt, endedAt: counted.endedAt }, timeZone), nameOf(counted.by)].filter(Boolean).join(', counted by ')}${late}`;
}

/** What we know of a shift nobody counted, as facts side by side: with no count there is nothing short or extra. */
export const passedOverText = ({ expectedPaise, nextStartPaise }: PassedOver): string => `${expectedPaise === null ? '' : `There should have been ${rupees(expectedPaise)}. `}The next shift started with ${rupees(nextStartPaise)}.`;

/** What reached us after the count, from a sale made without internet or saved at that very moment. */
export const lateText = (paise: number): string => (paise > 0 ? `${rupees(paise)} cash reached us later` : `${rupees(-paise)} given back reached us later`);

export interface CountWords {
  /** "Ravi counted ₹4,270 at 10:42 pm." */
  readonly says: string;
  readonly why: string | null;
}

export interface MoneyWords {
  readonly what: string;
  readonly says: string;
  /** The bill it is on. */
  readonly billId: string | null;
}

export interface RecordWords extends Pick<ShiftRecord, 'upiPaise' | 'cardPaise'> {
  readonly cashBy: readonly { readonly name: string; readonly paise: number; readonly says: string | null }[];
  readonly events: readonly MoneyWords[];
}

export interface ShiftWords {
  readonly title: string;
  readonly says: string;
  readonly counts: readonly CountWords[];
  /** Null for whoever ran it: they see what it came to, and no more. */
  readonly record: RecordWords | null;
}

export function shiftWords({ timeZone, result, record }: ShiftPage): ShiftWords {
  const start = at(result.startedAt);
  const starter = nameOf(record?.startedBy);
  return {
    title: `${dayText(result.startedAt, timeZone)}.`,
    says: `${spanText(result, timeZone)}.${starter ? ` ${starter} started it.` : ''}`,
    counts: record
      ? record.counts.map((count) => {
          const name = nameOf(count.by);
          const when = momentText(count.at, start, timeZone);
          return { says: name ? `${name} counted ${rupees(count.countedPaise)} at ${when}.` : `${rupees(count.countedPaise)} was counted at ${when}.`, why: count.why };
        })
      : [{ says: `${rupees(result.countedPaise)} was counted at ${momentText(result.endedAt, start, timeZone)}.`, why: null }],
    record: record ? recordWords(record, start, timeZone) : null,
  };
}

export interface PassedOverWords extends Pick<ShiftWords, 'title' | 'says' | 'record'> {
  /** "Meena started it at 7:02 am on Fri 1 Jan." */
  readonly next: string;
}

export function passedOverWords({ timeZone, startedAt, passedOver, record }: PassedOverPage): PassedOverWords {
  const start = at(startedAt);
  return {
    title: `${dayText(startedAt, timeZone)}.`,
    // Without its record we don't have who it was: the list may still say, so never "Someone".
    says: record ? `${nameOf(record.startedBy) ?? 'Someone'} started it at ${timeText(startedAt, timeZone)}.` : `It started at ${timeText(startedAt, timeZone)}.`,
    next: `${nameOf(passedOver.by) ?? 'Someone'} started the next one at ${momentText(passedOver.at, start, timeZone)}.`,
    record: record ? recordWords(record, start, timeZone) : null,
  };
}

type MoneyRecord = Omit<ShiftRecord, 'counts' | 'startedBy' | 'endedBy'>;

const recordWords = (record: MoneyRecord, start: Date, timeZone: string): RecordWords => ({
  upiPaise: record.upiPaise,
  cardPaise: record.cardPaise,
  cashBy: record.cashBy.map(({ by, takenPaise, givenBackPaise }) => ({ name: byText(by), paise: takenPaise - givenBackPaise, says: givenBackPaise > 0 ? `${rupees(takenPaise)} taken, ${rupees(givenBackPaise)} given back` : null })),
  events: eventWords(record, start, timeZone),
});

function eventWords({ discounts, refunds, cancellations }: MoneyRecord, start: Date, timeZone: string): readonly MoneyWords[] {
  const method = (name: string): string => (name === 'UPI' ? name : name.toLowerCase());
  return [
    ...discounts.map((event) => ({ event, billId: event.billId, what: `${rupees(event.paise)} off bill ${event.billNumber}${event.reason ? `, ${event.reason}` : ''}` })),
    ...refunds.map((event) => ({ event, billId: event.billId, what: `${rupees(event.paise)} given back on bill ${event.billNumber}, ${method(METHOD_NAMES[event.method])}` })),
    ...cancellations.map((event) => ({ event, billId: null, what: `Order ${event.orderNumber} cancelled, ${rupees(event.paise)}` })),
  ]
    .toSorted((a, b) => a.event.at.localeCompare(b.event.at))
    .map(({ event, billId, what }) => ({ what, billId, says: `${byText(event.by)}, ${momentText(event.at, start, timeZone)}` }));
}
