import { amountText as plainAmount } from '../amounts';
import type { DishName, RecordKind, StockIngredient, StockMovement, StockUnit } from '../contract';

/** What the Stock pages say (MT-116). Pure, so it is tested. */

export const UNIT_NAMES: Readonly<Record<StockUnit, string>> = { kg: 'kg', litre: 'litre', piece: 'pieces' };
/** "For one kg". */
export const ONE: Readonly<Record<StockUnit, string>> = { kg: 'kg', litre: 'litre', piece: 'piece' };

export const dishesText = (count: number): string => `${count.toLocaleString('en-IN')} ${count === 1 ? 'dish' : 'dishes'}`;

/** "1.2 kg" as one word, so a line never ends between the number and its unit. */
export const amountText = (amount: number, unit: StockUnit): string => plainAmount(amount, unit).replace(' ', '\u00A0');

/** In a sentence, "How much paneer is there now?", but "Amul butter" keeps its capital. */
export function inSentence(name: string): string {
  const [first = '', ...rest] = name;
  const isPlainWord = rest.every((letter) => letter === letter.toLocaleLowerCase('en-IN')) && !name.includes(' ');
  return isPlainWord ? first.toLocaleLowerCase('en-IN') + rest.join('') : name;
}

type Named = Pick<StockIngredient, 'name' | 'unit'>;
/** "How much paneer", "How many eggs", "How many pieces of bread". */
function howMuch({ name, unit }: Named): string {
  const what = inSentence(name);
  if (unit !== 'piece') return `How much ${what}`;
  return `How many ${what.endsWith('s') ? what : `pieces of ${what}`}`;
}

/** "Paneer roll, Paneer tikka and 1 more". */
export function someDishes(dishes: readonly DishName[]): string {
  const names = dishes.map(({ name }) => name);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** Under a name in the list: "Warns at 500 g, in 3 dishes." */
export function rowText({ warnAt, unit, dishes }: Pick<StockIngredient, 'warnAt' | 'unit' | 'dishes'>): string {
  if (dishes.length === 0) return warnAt === null ? '' : `Warns at ${amountText(warnAt, unit)}.`;
  return warnAt === null ? `In ${dishesText(dishes.length)}.` : `Warns at ${amountText(warnAt, unit)}, in ${dishesText(dishes.length)}.`;
}

/** The check on a slip of the finger: "1.2 kg makes about 12." Nothing without a count. */
export function makesText(level: number | null, inOne: number, unit: StockUnit): string {
  if (level === null || level <= 0) return '';
  const many = Math.floor(level / inOne);
  return many === 0 ? `You have ${amountText(level, unit)}, which is less than one needs.` : `${amountText(level, unit)} makes about ${many.toLocaleString('en-IN')}.`;
}

/** Above the first question once one is done: "Paneer is set: 1.2 kg left, in 3 dishes." */
export function setText({ name, level, unit, dishes }: Pick<StockIngredient, 'name' | 'level' | 'unit' | 'dishes'>): string {
  const left = level === null ? 'not counted yet' : `${amountText(level, unit)} left`;
  return `${name} is set: ${left}, ${dishes.length === 0 ? 'in no dishes yet' : `in ${dishesText(dishes.length)}`}.`;
}

export const lowText = ({ name, level, unit, dishes }: { readonly name: string; readonly level: number; readonly unit: StockUnit; readonly dishes: readonly DishName[] }): string => {
  const left = level < 0 ? `${amountText(level, unit)}, so more was used than we know about` : level === 0 ? 'none left' : `${amountText(level, unit)} left`;
  return `${name} is low: ${left}.${dishes.length > 0 ? ` Used in ${someDishes(dishes)}.` : ''}`;
};

/** A line of the last 30 days: what happened, and how much with its plus or minus. */
export function movementText(movement: StockMovement, unit: StockUnit): { readonly what: string; readonly amount: string } {
  const amount = amountText(Math.abs(movement.amount), unit);
  switch (movement.kind) {
    case 'used':
      return movement.amount < 0 ? { what: 'Put back from dishes', amount: `+${amount}` } : { what: 'Used in dishes', amount: movement.amount === 0 ? amount : `−${amount}` };
    case 'bought':
      return { what: 'Bought', amount: `+${amount}` };
    case 'wasted':
      return { what: 'Wasted', amount: `−${amount}` };
    case 'counted':
      return { what: 'Counted', amount };
  }
}

/** Bought, Wasted and Count: the button, the question it asks, and what goes in the boxes. */
export const RECORDS: Readonly<Record<RecordKind, { readonly button: string; readonly title: string; readonly titleOne: (one: Named) => string; readonly about: string; readonly saved: string }>> = {
  bought: { button: 'Bought', title: 'What did you buy?', titleOne: (one) => `${howMuch(one)} did you buy?`, about: 'It’s added to what’s there.', saved: 'What you bought is added.' },
  wasted: { button: 'Wasted', title: 'What was wasted?', titleOne: (one) => `${howMuch(one)} ${one.unit === 'piece' ? 'were' : 'was'} wasted?`, about: 'It’s taken off what’s there.', saved: 'What was wasted is taken off.' },
  counted: { button: 'Count', title: 'What’s there now?', titleOne: (one) => `${howMuch(one)} ${one.unit === 'piece' ? 'are' : 'is'} there now?`, about: 'Your count replaces our number.', saved: 'Your count is saved.' },
};

export const isRecordKind = (value: string | null): value is RecordKind => value !== null && value in RECORDS;

/** Under a name while counting: what we expect to find. */
export const weThink = ({ level, unit }: Pick<StockIngredient, 'level' | 'unit'>): string => (level === null ? 'Not counted yet' : level < 0 ? 'We’ve lost track of this one' : `We think ${amountText(level, unit)}`);

/** "Counted 2 minutes ago: 3 kg", for someone else's newer count. */
export function countedText(at: string, amount: number, unit: StockUnit, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  const ago = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago` : minutes < 24 * 60 ? `${Math.floor(minutes / 60)} ${minutes < 120 ? 'hour' : 'hours'} ago` : 'since you opened this';
  return `Someone counted this ${ago}: ${amountText(amount, unit)}.`;
}
