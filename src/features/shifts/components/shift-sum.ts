import type { NeedsLook, ShiftResult } from '../contract';

export interface SumRow {
  readonly name: string;
  readonly paise: number;
}

/** What the expected cash is made of. */
export type Sum = Pick<ShiftResult, 'startPaise' | 'takenPaise' | 'putIn' | 'givenBackPaise' | 'takenOut' | 'expectedPaise'>;

/** How the expected cash is made up, so whoever counted can check it. A line that is nothing is left out. */
export function sumRows({ startPaise, takenPaise, putIn, givenBackPaise, takenOut }: Sum): readonly SumRow[] {
  return [
    { name: 'At the start', paise: startPaise },
    { name: 'Cash taken', paise: takenPaise },
    ...putIn.map(({ reason, paise }) => ({ name: `Put in: ${reason}`, paise })),
    ...(givenBackPaise > 0 ? [{ name: 'Given back', paise: -givenBackPaise }] : []),
    ...takenOut.map(({ reason, paise }) => ({ name: `Taken out: ${reason}`, paise: -paise })),
  ];
}

/** "₹50 short.", "₹30 extra." or "It matches." The same calm words whichever way it goes. */
export function differenceText({ expectedPaise, countedPaise }: Pick<ShiftResult, 'expectedPaise' | 'countedPaise'>, rupees: (paise: number) => string): string {
  const difference = countedPaise - expectedPaise;
  if (difference === 0) return 'It matches.';
  return difference < 0 ? `${rupees(-difference)} short.` : `${rupees(difference)} extra.`;
}

/** The cash is left out when there is none, or it can't be read. */
export function needsLookText({ sales, cashPaise }: NeedsLook, rupees: (paise: number) => string): string {
  const sale = sales === 1 ? '1 sale needed' : `${sales} sales needed`;
  return `${sale} a look when this was counted${cashPaise > 0 ? `: ${rupees(cashPaise)} in cash` : ''}. ${sales === 1 ? 'It isn’t' : 'They aren’t'} in this count.`;
}

const SMALL_PAISE = 10_000;
/** Up to ₹100 either way, where a kind word is true. Above that it would be wrong, so nothing is said. */
export const isSmall = ({ expectedPaise, countedPaise }: Pick<ShiftResult, 'expectedPaise' | 'countedPaise'>): boolean => countedPaise !== expectedPaise && Math.abs(countedPaise - expectedPaise) <= SMALL_PAISE;
