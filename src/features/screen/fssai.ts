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
  return serving ? `${kcal} kcal, ${serving}` : `${kcal} kcal`;
}

/** The marks to explain on one slide: each allergen its dishes contain, once, in FSSAI's order. */
export function allergenKey(items: readonly Pick<MenuItem, 'allergens'>[]): readonly { readonly mark: string; readonly name: string }[] {
  return ALLERGENS.filter((allergen) => items.some((item) => item.allergens?.includes(allergen))).map((allergen) => ({ mark: ALLERGEN_MARKS[allergen], name: ALLERGEN_LABELS[allergen] }));
}
