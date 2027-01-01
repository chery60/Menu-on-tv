import { useIsOurFault } from '../../offline';

/** What a page says in a cut (MT-115). When it's our server that fails, it says that: nobody should restart a router that works. */
export interface CutWords {
  readonly what: string;
  /** Only when it's our fault. */
  readonly fine: string | null;
  /** After "once" or "until". */
  readonly isBack: string;
  readonly waitsFor: string;
  readonly carryOn: string;
  readonly sell: string;
  readonly works: string;
  /** After "can't sell". */
  readonly alone: string;
  readonly kitchen: string;
}

const INTERNET: CutWords = {
  what: 'No internet',
  fine: null,
  isBack: 'the internet is back',
  waitsFor: 'the internet',
  carryOn: 'Carry on without internet',
  sell: 'Sell without internet.',
  works: 'What works without internet',
  alone: 'without it yet',
  kitchen: 'Its display can’t hear this device without internet.',
};
const OURS: CutWords = {
  what: 'MenuOnTV is down',
  fine: 'Your internet is fine.',
  isBack: 'MenuOnTV works again',
  waitsFor: 'MenuOnTV',
  // It breaks after "on" when there is little room, never into three lines.
  carryOn: 'Carry\u00a0on here',
  sell: 'Sell from this device.',
  works: 'What works now',
  alone: 'by itself yet',
  kitchen: 'Its display can’t hear this device now.',
};

export const useCutWords = (): CutWords => (useIsOurFault() ? OURS : INTERNET);
