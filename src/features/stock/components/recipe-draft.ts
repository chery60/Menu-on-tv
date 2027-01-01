import { readAmount } from '../amounts';
import type { RecipeUse, StockDish, StockUnit, UseChange } from '../contract';
import { draftText, EMPTY, toDraft, type AmountDraft } from './amount-box';

/** One line someone can tick: a dish, or one size of it (MT-116). */
export interface DishPart {
  readonly key: string;
  readonly itemId: string;
  /** Empty for a dish with one price. */
  readonly size: string;
  readonly name: string;
  readonly nameHi: string;
  readonly category: string;
  readonly uses: readonly RecipeUse[];
}

export const partsOf = (dishes: readonly StockDish[]): readonly DishPart[] =>
  dishes.flatMap(({ itemId, name, nameHi, category, sizes }) => sizes.map(({ size, uses }) => ({ key: `${itemId}/${size}`, itemId, size, name, nameHi, category, uses })));

export const partName = ({ name, size }: Pick<DishPart, 'name' | 'size'>): string => (size ? `${name}, ${size}` : name);

export const amountIn = (part: Pick<DishPart, 'uses'>, ingredientId: string): number | null => part.uses.find((use) => use.ingredientId === ingredientId)?.amount ?? null;

/** Which dishes use an ingredient and how much of it: one amount for all of them, and the few that differ. */
export interface RecipeDraft {
  readonly each: AmountDraft;
  readonly ticked: ReadonlySet<string>;
  readonly own: Readonly<Record<string, AmountDraft>>;
}

/** Recipes are written in grams and millilitres. */
const EMPTY_SMALL: AmountDraft = { ...EMPTY, small: true };

/** What is saved already: the amount most dishes have goes in the one box, the others keep their own. */
export function draftFrom(parts: readonly DishPart[], ingredientId: string, unit: StockUnit): RecipeDraft {
  const used = parts.flatMap((part) => {
    const amount = amountIn(part, ingredientId);
    return amount === null ? [] : [{ key: part.key, amount }];
  });
  const amounts = used.map(({ amount }) => amount);
  const times = (wanted: number): number => amounts.filter((amount) => amount === wanted).length;
  const usual = [...amounts].sort((one, other) => times(other) - times(one))[0];
  return {
    each: usual === undefined ? EMPTY_SMALL : toDraft(usual, unit),
    ticked: new Set(used.map(({ key }) => key)),
    own: Object.fromEntries(used.filter(({ amount }) => amount !== usual).map(({ key, amount }) => [key, toDraft(amount, unit)])),
  };
}

export function tick(draft: RecipeDraft, keys: readonly string[], on: boolean): RecipeDraft {
  const ticked = new Set(draft.ticked);
  for (const key of keys) {
    if (on) ticked.add(key);
    else ticked.delete(key);
  }
  return { ...draft, ticked, own: Object.fromEntries(Object.entries(draft.own).filter(([key]) => ticked.has(key))) };
}

/** From then on this dish keeps its own amount, whatever the one box says. */
export function setOwn(draft: RecipeDraft, key: string, amount: AmountDraft): RecipeDraft {
  return { ...draft, own: { ...draft.own, [key]: amount } };
}

export const amountOf = (draft: RecipeDraft, key: string): AmountDraft => draft.own[key] ?? draft.each;

/** Only what is different from what is saved: a dish that was unticked loses it, the rest of the menu isn't sent. */
export function changesIn(draft: RecipeDraft, parts: readonly DishPart[], ingredientId: string, unit: StockUnit): readonly UseChange[] {
  return parts.flatMap((part) => {
    const saved = amountIn(part, ingredientId);
    const { key, itemId, size } = part;
    const amount = draft.ticked.has(key) ? draftText(amountOf(draft, key), unit) : null;
    const same = saved === null ? amount === null : amount === draftText(toDraft(saved, unit), unit);
    return same ? [] : [{ itemId, size, ingredientId, amount }];
  });
}

/** More than this in one dish, 5 kg or 5 litres, is more often the wrong half of the switch than a big tray. */
const MOST_IN_ONE = 5_000;

/** What someone probably meant: 120 ml for 120 litres. Null for an ordinary amount, and for one in `sure`, which they said is right. */
export function smallerGuess(draft: AmountDraft, unit: StockUnit, sure: readonly string[]): AmountDraft | null {
  if (unit === 'piece' || draft.small) return null;
  const text = draftText(draft, unit);
  const typed = readAmount(text, unit);
  if (!typed.ok || typed.amount <= MOST_IN_ONE || sure.includes(text)) return null;
  const guess = { ...draft, small: true };
  const meant = readAmount(draftText(guess, unit), unit);
  return meant.ok && meant.amount <= MOST_IN_ONE ? guess : null;
}
