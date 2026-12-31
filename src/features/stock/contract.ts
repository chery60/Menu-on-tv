import type { ActionState } from '@/app/studio/action-state';

/**
 * What the Stock pages and the low stock card read and send (MT-116). Safe to import in the browser.
 * Amounts are whole grams, millilitres or pieces, and can be below zero; `amounts.ts` reads what people type and writes
 * them out. Money is in paise. Owners and staff get their own types, so a recipe amount, a price or a cost can't reach
 * a staff member's browser by mistake.
 */

/** What it is bought in. Kept as grams, millilitres and pieces. */
export const STOCK_UNITS = ['kg', 'litre', 'piece'] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];

export const STOCK_LIMITS = { ingredients: 100, perRecipe: 15, name: 40 } as const;

export interface DishName {
  readonly itemId: string;
  readonly name: string;
}

export interface LastCount {
  readonly amount: number;
  readonly at: string;
}

/** Owners and staff both see this much. In the list the low ones come first, then by name. */
export interface StockIngredient {
  readonly id: string;
  readonly name: string;
  readonly unit: StockUnit;
  /** What's left. Null until its first count: "Not counted yet", never 0. */
  readonly level: number | null;
  readonly warnAt: number | null;
  /** At or below its mark. Never true before a count or without a mark. */
  readonly isLow: boolean;
  /** The dishes on the menu that use it, in any size, in menu order. */
  readonly dishes: readonly DishName[];
  /** Its `at` is the `seenCountAt` to send when someone counts. */
  readonly lastCount: LastCount | null;
}

/* ---- Staff ---- */

export interface StaffStock {
  readonly role: 'staff';
  readonly ingredients: readonly StockIngredient[];
}

export interface StaffIngredientPage {
  readonly role: 'staff';
  readonly ingredient: StockIngredient;
  readonly movements: readonly StockMovement[];
}

/* ---- Owners ---- */

export interface OwnerIngredient extends StockIngredient {
  /** For one kg, litre or piece. */
  readonly pricePaise: number | null;
}

export interface RecipeUse {
  readonly ingredientId: string;
  readonly amount: number;
}

/** What is in a recipe, in money. */
export type DishCost =
  | { readonly kind: 'cost'; readonly paise: number }
  /** These have no price, so there is no amount. */
  | { readonly kind: 'needs-price'; readonly ingredients: readonly string[] };

export interface DishSize {
  /** As on the menu: empty when the dish has one price. */
  readonly size: string;
  readonly pricePaise: number;
  readonly uses: readonly RecipeUse[];
  /** Null without a recipe. */
  readonly cost: DishCost | null;
}

/** A recipe for a size the menu no longer has: "This was for Half. Use it for Small?" Until someone answers, no size uses it. */
export interface LostRecipe {
  readonly size: string;
  readonly uses: readonly RecipeUse[];
  /** This dish's sizes without a recipe, at least one. */
  readonly couldBeFor: readonly string[];
}

export interface StockDish {
  readonly itemId: string;
  readonly name: string;
  readonly nameHi: string;
  readonly category: string;
  readonly sizes: readonly DishSize[];
  readonly lost: readonly LostRecipe[];
}

/** For the list, for adding an ingredient and for a dish's own page. */
export interface OwnerStock {
  readonly role: 'owner';
  readonly ingredients: readonly OwnerIngredient[];
  /** Every dish on the menu, with or without a recipe, hidden ones too, in menu order. */
  readonly dishes: readonly StockDish[];
}

export interface OwnerIngredientPage {
  readonly role: 'owner';
  readonly ingredient: OwnerIngredient;
  /** As in `OwnerStock`: those that use it have it in their `uses`. */
  readonly dishes: readonly StockDish[];
  readonly movements: readonly StockMovement[];
}

/* ---- What happened to an ingredient ---- */

export const RECORD_KINDS = ['bought', 'wasted', 'counted'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** The last 30 days, newest day first. In a day, what dishes used comes first, then the rest, newest first. */
export type StockMovement =
  /** What dishes took that ordering day, less what was put back. It turns over at 4 am, as in Sales. */
  | { readonly kind: 'used'; readonly day: string; readonly amount: number }
  | {
      readonly kind: RecordKind;
      readonly id: string;
      readonly day: string;
      readonly at: string;
      /** As it was typed, so never below zero: `kind` says whether it was added, taken away or is what was left. */
      readonly amount: number;
      /** An owner reads the person as People shows them. Staff read "You", "Owner" or "Staff". */
      readonly who: string;
    };

/* ---- Low stock, the same for owners and staff ---- */

/** One row of the card on Today. The most urgent comes first. */
export interface LowIngredient {
  readonly id: string;
  readonly name: string;
  readonly unit: StockUnit;
  readonly level: number;
  readonly dishes: readonly LowDish[];
}

export interface LowDish extends DishName {
  readonly soldOut: boolean;
}

/* ---- What the pages send. Amounts and prices go as they were typed, with their unit: "2.5 kg", "400 g", "12". ---- */

export interface NewIngredient {
  readonly name: string;
  readonly unit: StockUnit;
}

/** Only what is given changes. Null, or an empty box, takes the mark or the price away. */
export interface IngredientChange {
  readonly ingredientId: string;
  readonly name?: string;
  /** Refused once it is in a recipe or has moved. */
  readonly unit?: StockUnit;
  readonly warnAt?: string | null;
  /** Rupees for one kg, litre or piece, like "400" or "8.50". */
  readonly price?: string | null;
}

/** How much of one ingredient goes into one size of one dish. Null takes it out of that recipe. */
export interface UseChange {
  readonly itemId: string;
  readonly size: string;
  readonly ingredientId: string;
  readonly amount: string | null;
}

export interface DishSizeName {
  readonly itemId: string;
  readonly size: string;
}

export interface StockEntry {
  readonly ingredientId: string;
  readonly amount: string;
  /** Only for a count: `lastCount.at` as the person saw it, null when there was none. After "Use mine", the `at` of the newer count. */
  readonly seenCountAt?: string | null;
}

/** Many ingredients in one save. All of it is saved, or none of it. */
export interface StockRecord {
  readonly kind: RecordKind;
  /** Made once when the boxes open (`crypto.randomUUID()`), and kept until a save works, so one that is sent twice is recorded once. */
  readonly key: string;
  readonly entries: readonly StockEntry[];
}

export interface NewerCount extends LastCount {
  readonly ingredientId: string;
}

export interface StockActionState extends ActionState {
  /** The ingredient that was added, or, with an error, the one that already has the name. */
  readonly ingredientId?: string;
  /** What is wrong with a box, by ingredient id, when the message is about one of many. */
  readonly problems?: Readonly<Record<string, string>>;
  /** Someone counted these since the page was read, and nothing was saved. Ask "Use mine" or "Keep theirs", then send again with the same key. */
  readonly newerCounts?: readonly NewerCount[];
  /** The dishes this tap marked sold out: what Undo sends back. */
  readonly soldOut?: readonly string[];
}

/** They live in `src/app/studio/stock/actions.ts`. For owners and staff. */
export interface StockActions {
  recordStockAction(record: StockRecord): Promise<StockActionState>;
  /** Marks these dishes sold out until tomorrow and says which it marked: not those that already were. */
  sellOutDishesAction(itemIds: readonly string[]): Promise<StockActionState>;
  undoSellOutAction(itemIds: readonly string[]): Promise<StockActionState>;
}

/** In the same file, for owners only. */
export interface OwnerStockActions {
  addIngredientAction(ingredient: NewIngredient): Promise<StockActionState>;
  changeIngredientAction(change: IngredientChange): Promise<StockActionState>;
  /** "Stop tracking": it leaves its recipes, and its history is kept. */
  stopTrackingAction(ingredientId: string): Promise<StockActionState>;
  /** All of them, or none. Uses that aren't named stay as they are, so it serves an ingredient's dishes and a dish's ingredients. */
  saveUsesAction(changes: readonly UseChange[]): Promise<StockActionState>;
  /** "Copy from", and the answer to a lost recipe: `to` gets exactly what `from` has. A lost recipe is gone afterwards. */
  copyRecipeAction(from: DishSizeName, to: DishSizeName): Promise<StockActionState>;
}
