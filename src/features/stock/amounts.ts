import type { StockUnit } from './contract';

/** Amounts as people type and read them. Safe to import in the browser. */

interface Scale {
  readonly big: string;
  readonly small: string;
  /** How many of the small unit make one big one. */
  readonly per: number;
  readonly bigNames: RegExp;
  readonly smallNames: RegExp;
  readonly whole: string;
  readonly example: string;
}

/** Pieces have nothing smaller. */
const NO_NAME = /(?!)/;

const SCALES: Readonly<Record<StockUnit, Scale>> = {
  kg: { big: 'kg', small: 'g', per: 1000, bigNames: /^(kgs?|kilos?|kilograms?)$/, smallNames: /^(g|gms?|grams?)$/, whole: 'Use whole grams', example: '2.5 kg or 400 g' },
  litre: { big: 'litres', small: 'ml', per: 1000, bigNames: /^(l|ltrs?|lit(re|er)s?)$/, smallNames: /^(mls?|millilit(re|er)s?)$/, whole: 'Use whole millilitres', example: '2.5 litres or 400 ml' },
  piece: { big: 'pieces', small: 'pieces', per: 1, bigNames: /^(pcs?|pieces?)$/, smallNames: NO_NAME, whole: 'Count whole pieces', example: '12' },
};

/** Ten tonnes, or ten million pieces: a slip of the finger, not a kitchen. */
const MOST = 10_000_000;

/** With commas only where a thousand or a lakh has them, so "2,5" isn't read as 25. */
const NUMBER = /^(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d+)?$|^\.\d+$/;

/** How many grams, millilitres or pieces make the one that a price is for. */
export const perUnit = (unit: StockUnit): number => SCALES[unit].per;

export type TypedAmount = { readonly ok: true; readonly amount: number } | { readonly ok: false; readonly message: string };

const refused = (message: string): TypedAmount => ({ ok: false, message });

/** Reads "2.5 kg", "400 g", "1,200 ml" or "12". A number alone is in what the ingredient is bought in. `least` is 0 for a count and 1 for everything else. */
export function readAmount(typed: string, unit: StockUnit, least: 0 | 1 = 1): TypedAmount {
  const { per, bigNames, smallNames, whole, small, example } = SCALES[unit];
  const [, number = '', name = ''] = /^([\d.,]+)\s*([a-z]*)\.?$/.exec(typed.trim().toLowerCase()) ?? [];
  const isSmall = smallNames.test(name);
  if (!NUMBER.test(number) || (name !== '' && !isSmall && !bigNames.test(name))) return refused(`Type it like ${example}.`);
  // Rounded past the sixth decimal: 2.3 × 1000 isn't quite 2300 to a computer.
  const amount = Number((Number(number.replaceAll(',', '')) * (isSmall ? 1 : per)).toFixed(6));
  if (amount > MOST) return refused('That’s more than we can keep. Check the number.');
  if (!Number.isInteger(amount)) {
    const lower = Math.floor(amount);
    const instead = lower > 0 ? `${numberText(lower)} or ${numberText(lower + 1)}` : '1';
    return refused(`${whole}: type ${instead}${unit === 'piece' ? '' : ` ${small}`}.`);
  }
  return amount < least ? refused('Type more than zero.') : { ok: true, amount };
}

const numberText = (value: number): string => value.toLocaleString('en-IN', { maximumFractionDigits: 3 });

/** "1.2 kg", "400 g", "−400 g" or "12 pieces". */
export function amountText(amount: number, unit: StockUnit): string {
  const { big, small, per } = SCALES[unit];
  const size = Math.abs(amount);
  const isSmall = size < per;
  const name = size === per && unit !== 'kg' ? unit : isSmall ? small : big;
  return `${amount < 0 ? '−' : ''}${numberText(isSmall ? size : size / per)} ${name}`;
}

/** The same name, whatever its capitals and spaces. */
export function sameName(one: string, other: string): boolean {
  const plain = (name: string): string => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');
  return plain(one) === plain(other);
}
