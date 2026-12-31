import { sameName } from '../amounts';
import type { StockUnit } from '../contract';

/** What most counters run out of, with the unit they buy it in: a tap instead of typing. */
export interface CommonIngredient {
  readonly name: string;
  readonly unit: StockUnit;
  /** Its name on a menu, in the ways an Indian menu writes it. */
  readonly also: readonly string[];
}

export const COMMON: readonly CommonIngredient[] = [
  { name: 'Milk', unit: 'litre', also: ['doodh', 'दूध'] },
  { name: 'Paneer', unit: 'kg', also: ['पनीर'] },
  { name: 'Chicken', unit: 'kg', also: ['murgh', 'चिकन', 'मुर्ग'] },
  { name: 'Eggs', unit: 'piece', also: ['egg', 'anda', 'omelette', 'अंडा', 'अंडे', 'ऑमलेट'] },
  { name: 'Bread', unit: 'piece', also: ['toast', 'ब्रेड', 'टोस्ट'] },
  { name: 'Cheese', unit: 'kg', also: ['चीज़', 'चीज'] },
  { name: 'Potato', unit: 'kg', also: ['aloo', 'आलू'] },
  { name: 'Coffee', unit: 'kg', also: ['कॉफ़ी', 'कॉफी'] },
];

const plain = (text: string): string => text.normalize('NFC').trim().toLocaleLowerCase('en-IN');

/** Dishes that say the ingredient in their own name, so they can come first. Nothing is ticked for the owner. */
export function saysIngredient(dish: { readonly name: string; readonly nameHi: string }, ingredient: string): boolean {
  const known = COMMON.find(({ name }) => sameName(name, ingredient));
  const words = [ingredient, ...(known?.also ?? [])].map(plain).filter(Boolean);
  const names = `${plain(dish.name)} ${plain(dish.nameHi)}`;
  return words.some((word) => names.includes(word));
}
