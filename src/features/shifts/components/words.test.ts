import { describe, expect, it } from 'vitest';
import type { OpenShift, ShiftPage, ShiftRow } from '../contract';
import { drawerWords, passedOverText, passedOverWords, rowText, shiftWords } from './words';

const ZONE = 'Asia/Kolkata';
const ravi = { kind: 'person', id: 'r', name: 'Ravi' } as const;
/** Intl puts a narrow space before "am" in some versions. */
const plain = (text: string): string => text.replace(/\u202f|\u00a0/g, ' ');
/** 5:10 pm on Thursday 31 December. */
const open: OpenShift = { status: 'open', shiftId: 's', startedAt: '2026-12-31T11:40:00.000Z', startPaise: 50_000, moves: [], isLong: false, isFromBefore: false, startedBy: ravi };
const says = (now: string, drawer = open) => {
  const words = drawerWords(drawer, ZONE, new Date(now));
  return { ...words, says: plain(words.says) };
};

describe('what the drawer says', () => {
  it('names a shift from an earlier ordering day', () => {
    expect(says('2026-12-31T21:30:00.000Z')).toMatchObject({ isFromBefore: false, shift: 'The shift', says: 'Open since 5:10 pm. Ravi started it with ₹500.' });
    expect(says('2027-01-01T01:30:00.000Z', { ...open, isFromBefore: true })).toMatchObject({ isFromBefore: true, shift: 'Yesterday’s shift', says: 'Open since 5:10 pm on Thu 31 Dec. Ravi started it with ₹500.' });
    expect(says('2027-01-02T01:30:00.000Z', { ...open, isFromBefore: true })).toMatchObject({ isFromBefore: true, shift: 'The shift from Thu 31 Dec' });
  });

  it('leaves the name out where it wasn’t sent', () => {
    expect(says('2026-12-31T12:00:00.000Z', { ...open, startedBy: undefined }).says).toBe('Open since 5:10 pm. It started with ₹500.');
  });
});

const row: ShiftRow = { shiftId: 's', startedAt: open.startedAt, startedBy: ravi, isOver: true, passedOver: null, counted: { endedAt: '2027-01-01T01:32:00.000Z', by: { ...ravi, name: 'Meena' }, expectedPaise: 0, countedPaise: 0, latePaise: 12_000 } };

describe('the list of every shift', () => {
  it('says when, who counted, and cash that came later', () => {
    expect(plain(rowText(row, ZONE))).toBe('5:10 pm to 7:02 am on Fri 1 Jan, counted by Meena. ₹120 cash reached us later');
    expect(plain(rowText({ ...row, counted: null }, ZONE))).toBe('Started at 5:10 pm by Ravi');
  });
});

describe('a shift nobody counted', () => {
  const passedOver = { at: '2027-01-01T01:32:00.000Z', by: { ...ravi, name: 'Meena' }, nextStartPaise: 390_000, expectedPaise: 432_000, latePaise: 0 };

  it('puts what should have been there beside the next start, and never calls it short', () => {
    expect(passedOverText(passedOver)).toBe('There should have been ₹4,320. The next shift started with ₹3,900.');
    expect(passedOverText({ ...passedOver, expectedPaise: null })).toBe('The next shift started with ₹3,900.');
  });

  it('says who started the next one, also when the sum couldn’t be worked out', () => {
    const { next, says: started, record } = passedOverWords({ timeZone: ZONE, startedAt: open.startedAt, startedBy: ravi, startPaise: 0, putIn: [], takenOut: [], passedOver, record: null });
    expect([plain(started), plain(next), record]).toEqual(['Ravi started it at 5:10 pm.', 'Meena started the next one at 7:02 am on Fri 1 Jan.', null]);
  });
});

describe('one shift', () => {
  const result = { shiftId: 's', startedAt: open.startedAt, endedAt: '2026-12-31T17:12:00.000Z', startPaise: 0, takenPaise: 0, putIn: [], givenBackPaise: 0, takenOut: [], expectedPaise: 0, countedPaise: 42_000, staysPaise: null, latePaise: 0, needsLook: null };
  const at = (time: string) => ({ at: `2026-12-31T${time}:00.000Z`, by: ravi });
  const page: ShiftPage = {
    timeZone: ZONE,
    result,
    record: {
      startedBy: ravi,
      endedBy: null,
      counts: [
        { ...at('17:00'), expectedPaise: 0, countedPaise: 24_000, why: 'I mistyped' },
        { ...at('17:12'), expectedPaise: 0, countedPaise: 42_000, why: null },
      ],
      upiPaise: 0,
      cardPaise: 0,
      cashBy: [{ by: ravi, takenPaise: 40_000, givenBackPaise: 5_000 }],
      discounts: [{ ...at('15:00'), paise: 5_000, billId: 'b', billNumber: 12, reason: 'Regular' }],
      refunds: [],
      cancellations: [{ ...at('14:00'), by: { kind: 'clock' }, paise: 30_500, orderNumber: 14 }],
    },
  };

  it('keeps each count’s own reason, and puts what happened in order', () => {
    const { counts, record } = shiftWords(page);
    expect(counts.map((count) => [plain(count.says), count.why])).toEqual([
      ['Ravi counted ₹240 at 10:30 pm.', 'I mistyped'],
      ['Ravi counted ₹420 at 10:42 pm.', null],
    ]);
    expect(record?.cashBy).toEqual([{ name: 'Ravi', paise: 35_000, says: '₹400 taken, ₹50 given back' }]);
    expect(record?.events.map(({ what, says: who }) => [what, plain(who)])).toEqual([
      ['Order 14 cancelled, ₹305', 'Closed by the clock, 7:30 pm'],
      ['₹50 off bill 12, Regular', 'Ravi, 8:30 pm'],
    ]);
  });

  it('gives whoever ran it no more than the result', () => {
    const { counts, record } = shiftWords({ timeZone: ZONE, result });
    expect(counts.map((count) => plain(count.says))).toEqual(['₹420 was counted at 10:42 pm.']);
    expect(record).toBeNull();
  });
});
