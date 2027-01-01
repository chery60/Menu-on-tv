import { ALLERGEN_LABELS, ALLERGENS, type Allergen } from '@/features/menu/allergens';
import type { MenuItem } from './types';

/** What a TV says about calories and allergens while the restaurant shows them (MT-29). */

/** FSSAI's own words, never trimmed or reworded. */
export const REFERENCE_LINE = 'An average active adult requires 2,000 kcal energy per day, however, calorie needs may vary.';

/** The two letters drawn beside a dish for each allergen it contains. */
export const ALLERGEN_MARKS: Readonly<Record<Allergen, string>> = {
  gluten: 'Gl',
  crustacean: 'Cr',
  milk: 'Mi',
  egg: 'Eg',
  fish: 'Fi',
  peanut: 'Pe',
  'tree-nut': 'Nu',
  soy: 'So',
  sulphite: 'Su',
};

/** "320 kcal, 250 ml", or "320 kcal". Empty with no calories: a serving size says nothing without them. */
export function caloriesText({ kcal, serving }: Pick<MenuItem, 'kcal' | 'serving'>): string {
  if (kcal === undefined) return '';
  const calories = `${kcal.toLocaleString('en-IN')} kcal`;
  return serving ? `${calories}, ${serving}` : calories;
}

/** What fits on one line under a dish in the narrowest menu column, in cqmin, with what a letter and a mark with its gap take, measured (screen.css). */
const LINE_FITS = 44;
const LETTER = 1.27;
const MARK = 3.8;

/** Lines the calories and marks take under a dish: 0 with nothing to say, 2 when a long serving and many allergens don't fit on one. A wide column fits the longest serving with all nine marks. */
export function factsLines(item: Pick<MenuItem, 'kcal' | 'serving' | 'allergens' | 'wide'>): 0 | 1 | 2 {
  const marks = item.allergens?.length ?? 0;
  const letters = caloriesText(item).length;
  if (marks === 0 && letters === 0) return 0;
  return !item.wide && marks > 0 && letters > 0 && letters * LETTER + marks * MARK > LINE_FITS ? 2 : 1;
}

/** The marks to explain on one slide: each allergen its dishes contain, once, in FSSAI's order. */
export function allergenKey(items: readonly Pick<MenuItem, 'allergens'>[]): readonly { readonly mark: string; readonly name: string }[] {
  return ALLERGENS.filter((allergen) => items.some((item) => item.allergens?.includes(allergen))).map((allergen) => ({ mark: ALLERGEN_MARKS[allergen], name: ALLERGEN_LABELS[allergen] }));
}
