/** What a shift came to, once it is counted (MT-118). It is sent only with the answer to a count, never before. */
export interface ShiftResult {
  readonly startPaise: number;
  readonly takenPaise: number;
  readonly putIn: readonly CashMove[];
  readonly givenBackPaise: number;
  readonly takenOut: readonly CashMove[];
  readonly expectedPaise: number;
  readonly countedPaise: number;
  /** Sales on that device that waited for someone to look at them when it was counted. It says how things were then, and stays. */
  readonly needsLook: { readonly sales: number; readonly cashPaise: number } | null;
}
export interface CashMove {
  readonly reason: string;
  readonly paise: number;
}

export interface SumRow {
  readonly name: string;
  readonly paise: number;
}

/** How the expected cash is made up, so whoever counted can check it. A line that is nothing is left out. */
export function sumRows({ startPaise, takenPaise, putIn, givenBackPaise, takenOut }: ShiftResult): readonly SumRow[] {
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
export function needsLookText({ sales, cashPaise }: NonNullable<ShiftResult['needsLook']>, rupees: (paise: number) => string): string {
  const sale = sales === 1 ? '1 sale needed' : `${sales} sales needed`;
  return `${sale} a look when this was counted${cashPaise > 0 ? `: ${rupees(cashPaise)} in cash` : ''}. ${sales === 1 ? 'It isn’t' : 'They aren’t'} in this count.`;
}

/** The longest answer to "Do you know why?". */
export const WHY_MAX = 120;

const SMALL_PAISE = 10_000;
/** Up to ₹100 either way, where a kind word is true. Above that it would be wrong, so nothing is said. */
export const isSmall = ({ expectedPaise, countedPaise }: Pick<ShiftResult, 'expectedPaise' | 'countedPaise'>): boolean => countedPaise !== expectedPaise && Math.abs(countedPaise - expectedPaise) <= SMALL_PAISE;
