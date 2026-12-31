import { describe, expect, it } from 'vitest';
import type { DishName, StockMovement } from '../contract';
import { countedText, inSentence, lowText, makesText, movementText, RECORDS, rowText, setText, someDishes, weThink } from './words';

/** Written as a person reads it: a number and its unit are kept on one line by a space that doesn't break. */
const read = (text: string): string => text.replaceAll('\u00A0', ' ');
const dishes = (...names: readonly string[]): readonly DishName[] => names.map((name) => ({ itemId: name, name }));

describe('what Stock says about an ingredient', () => {
  it('names it as a person would in a sentence', () => {
    expect(['Paneer', 'Amul butter', 'पनीर', 'KFC'].map(inSentence)).toEqual(['paneer', 'Amul butter', 'पनीर', 'KFC']);
  });

  it('asks how much of a weight and how many of a piece', () => {
    expect(RECORDS.counted.titleOne({ name: 'Paneer', unit: 'kg' })).toBe('How much paneer is there now?');
    expect(RECORDS.counted.titleOne({ name: 'Eggs', unit: 'piece' })).toBe('How many eggs are there now?');
    expect(RECORDS.wasted.titleOne({ name: 'Bread', unit: 'piece' })).toBe('How many pieces of bread were wasted?');
  });

  it('says its mark and how many dishes it is in', () => {
    expect(read(rowText({ warnAt: 500, unit: 'kg', dishes: dishes('a', 'b', 'c') }))).toBe('Warns at 500 g, in 3 dishes.');
    expect(rowText({ warnAt: null, unit: 'kg', dishes: dishes('a') })).toBe('In 1 dish.');
    expect(rowText({ warnAt: null, unit: 'kg', dishes: [] })).toBe('');
  });

  it('says it is set, and never says zero for one nobody counted', () => {
    expect(read(setText({ name: 'Paneer', level: 1_200, unit: 'kg', dishes: dishes('a', 'b', 'c') }))).toBe('Paneer is set: 1.2 kg left, in 3 dishes.');
    expect(setText({ name: 'Bread', level: null, unit: 'piece', dishes: [] })).toBe('Bread is set: not counted yet, in no dishes yet.');
    expect(weThink({ level: null, unit: 'kg' })).toBe('Not counted yet');
  });

  it('says how many it makes, to catch 100 kg typed for 100 g', () => {
    expect(read(makesText(1_200, 100, 'kg'))).toBe('1.2 kg makes about 12.');
    expect(read(makesText(1_200, 100_000, 'kg'))).toBe('You have 1.2 kg, which is less than one needs.');
    expect([makesText(null, 100, 'kg'), makesText(-400, 100, 'kg')]).toEqual(['', '']);
  });
});

describe('what the low stock card says', () => {
  it('names two dishes and counts the rest', () => {
    expect([dishes('A'), dishes('A', 'B'), dishes('A', 'B', 'C'), dishes('A', 'B', 'C', 'D')].map(someDishes)).toEqual(['A', 'A and B', 'A, B and C', 'A, B and 2 more']);
  });

  it('says what is left, none, or that it lost track', () => {
    const low = (level: number): string => read(lowText({ name: 'Paneer', level, unit: 'kg', dishes: dishes('Paneer roll') }));
    expect(low(400)).toBe('Paneer is low: 400 g left. Used in Paneer roll.');
    expect(low(0)).toBe('Paneer is low: none left. Used in Paneer roll.');
    expect(low(-400)).toBe('Paneer is low: −400 g, so more was used than we know about. Used in Paneer roll.');
  });
});

it('writes each line of the last 30 days with its plus or minus, and a count as what it found', () => {
  const line = (movement: StockMovement): string => {
    const { what, amount } = movementText(movement, 'kg');
    return read(`${what} ${amount}`);
  };
  const who = { id: 'm', day: '2027-01-01', at: '2027-01-01T04:00:00Z', who: 'You' };
  expect(line({ kind: 'used', day: '2027-01-01', amount: 1_200 })).toBe('Used in dishes −1.2 kg');
  expect(line({ kind: 'used', day: '2027-01-01', amount: -100 })).toBe('Put back from dishes +100 g');
  expect(line({ kind: 'bought', amount: 5_000, ...who })).toBe('Bought +5 kg');
  expect(line({ kind: 'wasted', amount: 300, ...who })).toBe('Wasted −300 g');
  expect(line({ kind: 'counted', amount: 3_000, ...who })).toBe('Counted 3 kg');
});

it('says when someone else counted', () => {
  const now = Date.parse('2027-01-01T10:00:00Z');
  const text = (at: string): string => read(countedText(at, 3_000, 'kg', now));
  expect(text('2027-01-01T09:59:40Z')).toBe('Someone counted this just now: 3 kg.');
  expect(text('2027-01-01T09:58:00Z')).toBe('Someone counted this 2 minutes ago: 3 kg.');
  expect(text('2027-01-01T08:30:00Z')).toBe('Someone counted this 1 hour ago: 3 kg.');
});
