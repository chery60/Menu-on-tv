/** Apart from the menu's schema, so the TV player can name them without carrying zod (ADR-005's budget). */

/** The allergens FSSAI's labelling and display rules ask food businesses to declare. */
export const ALLERGENS = ['gluten', 'crustacean', 'milk', 'egg', 'fish', 'peanut', 'tree-nut', 'soy', 'sulphite'] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABELS: Readonly<Record<Allergen, string>> = {
  gluten: 'Gluten',
  crustacean: 'Crustaceans',
  milk: 'Milk',
  egg: 'Egg',
  fish: 'Fish',
  peanut: 'Peanuts',
  'tree-nut': 'Tree nuts',
  soy: 'Soy',
  sulphite: 'Sulphite',
};
