import { z } from 'zod';
import { STORED_ROLES } from '@/features/accounts/roles';
import { MENU_LIMITS } from '@/features/menu/schema';
import { typedText } from '@/lib/clean-text';
import { RECORD_KINDS, STOCK_LIMITS, STOCK_UNITS } from './contract';

/** Each restaurant's ingredients, recipes and prices as stored, and what the Stock pages may send (MT-116). */

const id = z.string().min(1).max(64);
const time = z.string();
const count = z.number().int();

const ingredientSchema = z.object({
  id,
  name: z.string().min(1).max(STOCK_LIMITS.name),
  unit: z.enum(STOCK_UNITS),
  warnAt: z.number().int().min(0).nullable(),
  /** For one kg, litre or piece. */
  pricePaise: z.number().int().min(0).nullable(),
});

const useSchema = z.object({
  ingredientId: id,
  /** Whole grams, millilitres or pieces in one portion. */
  amount: z.number().int().min(1),
  /** When this amount was saved: a dish made before then takes none of it. */
  since: time,
});

const recipeSchema = z.object({
  itemId: id,
  /** As on the menu: empty when the dish has one price. */
  size: z.string().max(MENU_LIMITS.sizeLabel),
  uses: z.array(useSchema).min(1).max(STOCK_LIMITS.perRecipe),
  /** Its size left the menu and another size has its recipe now, so nobody is asked about it again. */
  movedOn: z.boolean().optional(),
});

/**
 * A recipe for a dish or a size that has left the menu stays here, because food already ordered still takes from it.
 * What people see leaves it out.
 */
export const stockBookSchema = z.object({ ingredients: z.array(ingredientSchema).max(STOCK_LIMITS.ingredients), recipes: z.array(recipeSchema) });

export const stockFileSchema = z.object({ version: z.literal(1), restaurants: z.record(z.string(), stockBookSchema) });

/** What happened to an ingredient: see `movements.ts`. */
const movementSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('made'), ingredientId: id, orderId: z.string(), lineId: z.string(), portions: count, amount: count, at: time, day: time, settled: z.boolean() }),
  z.object({ kind: z.enum(RECORD_KINDS), ingredientId: id, amount: count, at: time, day: time, key: z.string(), by: z.object({ userId: z.string(), role: z.enum(STORED_ROLES) }) }),
]);

const levelSchema = z.object({ level: count.nullable(), counted: z.object({ amount: count, at: time }).nullable() });

/** The movements and levels of every restaurant, where there is no database. */
export const ledgerFileSchema = z.object({
  version: z.literal(1),
  restaurants: z.record(z.string(), z.object({ movements: z.array(movementSchema), levels: z.record(z.string(), levelSchema) })),
});
export type LedgerFile = z.infer<typeof ledgerFileSchema>;

export type Ingredient = z.infer<typeof ingredientSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type StockBook = z.infer<typeof stockBookSchema>;
export type StockFile = z.infer<typeof stockFileSchema>;

/* ---- What the pages send ---- */

export const stockIdSchema = id;

const typed = z.string().max(40, { error: 'That’s too long. Type a number, like 2.5 kg.' });
const ingredientName = typedText()
  .overwrite((text) => text.normalize('NFC').trim().replace(/\s+/g, ' '))
  .min(1, { error: 'Give it a name, like “Paneer”.' })
  .max(STOCK_LIMITS.name, { error: `Keep the name to ${STOCK_LIMITS.name} letters.` });
const unit = z.enum(STOCK_UNITS, { error: 'Pick kg, litre or piece.' });
const dishSize = z.object({ itemId: id, size: z.string().max(MENU_LIMITS.sizeLabel) });

/** Every size of every dish a menu can hold, for one ingredient. */
const MOST_USES = MENU_LIMITS.categories * MENU_LIMITS.itemsPerCategory * MENU_LIMITS.sizes;

export const newIngredientSchema = z.object({ name: ingredientName, unit });
export const ingredientChangeSchema = z.object({ ingredientId: id, name: ingredientName.optional(), unit: unit.optional(), warnAt: typed.nullable().optional(), price: typed.nullable().optional() });
export const usesSchema = z.array(dishSize.extend({ ingredientId: id, amount: typed.nullable() })).min(1, { error: 'Tick a dish first.' }).max(MOST_USES);
export const copySchema = z.object({ from: dishSize, to: dishSize });
export const recordSchema = z.object({
  kind: z.enum(RECORD_KINDS),
  key: id,
  entries: z
    .array(z.object({ ingredientId: id, amount: typed, seenCountAt: time.max(40).nullable().optional() }))
    .min(1, { error: 'Fill in at least one.' })
    .max(STOCK_LIMITS.ingredients)
    .refine((entries) => new Set(entries.map((entry) => entry.ingredientId)).size === entries.length, { error: 'That didn’t work. Reload the page and try again.' }),
});
export const itemIdsSchema = z.array(id).min(1).max(MENU_LIMITS.categories * MENU_LIMITS.itemsPerCategory);
