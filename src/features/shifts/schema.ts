import { z } from 'zod';
import { MOST_PAISE, PAY_METHODS } from '@/features/orders/bill';
import { recordedBySchema } from '@/features/orders/done-by';
import { typedText } from '@/lib/clean-text';
import { SHIFT_LIMITS } from './contract';

/** Shifts as they are stored, and what the pages send, validated at every boundary (MT-118). */

const id = z.string().min(1).max(64);
const paise = z.number().int();
const by = recordedBySchema;
const event = z.object({ at: z.string(), paise, by });

/** What a shift came to when it was counted. Never changed: cash that arrives later is told beside it. */
export const shiftRecordSchema = z.object({
  takenPaise: paise,
  givenBackPaise: paise,
  expectedPaise: paise,
  upiPaise: paise,
  cardPaise: paise,
  cashBy: z.array(z.object({ by, takenPaise: paise, givenBackPaise: paise })),
  discounts: z.array(event.extend({ billId: id, billNumber: z.number().int(), reason: z.string() })),
  refunds: z.array(event.extend({ billId: id, billNumber: z.number().int(), method: z.enum(PAY_METHODS) })),
  cancellations: z.array(event.extend({ orderNumber: z.number().int() })),
  /** Only what the device that counted said: never added to anything. */
  needsLook: z.object({ sales: z.number().int(), cashPaise: paise }).optional(),
});
export type FrozenRecord = z.infer<typeof shiftRecordSchema>;

const saved = z.object({ paise, at: z.string(), key: id, by });
const move = saved.extend({ kind: z.enum(['in', 'out']), note: z.string() });
/** `paise` is what was counted. `note` is why the count before it didn't match. */
const counted = saved.extend({ kind: z.literal('count'), note: z.string().nullable(), turn: z.union([z.literal(1), z.literal(2)]), record: shiftRecordSchema });
/** `paise` is what stays. */
const ended = saved.extend({ kind: z.literal('end'), note: z.string().nullable() });
export type NewEntry = z.infer<typeof move> | z.infer<typeof counted> | z.infer<typeof ended>;

const kept = { id: z.string() };
export const savedShiftSchema = z.object({
  id,
  number: z.number().int().positive(),
  startPaise: paise,
  startedAt: z.string(),
  key: id,
  by,
  /** What the shift before it should have held, when this one started over it. Null when that couldn't be worked out. */
  passedOver: shiftRecordSchema.nullable().default(null),
  /** Oldest first. */
  entries: z.array(z.discriminatedUnion('kind', [move.extend(kept), counted.extend(kept), ended.extend(kept)])),
});
type SavedShift = z.infer<typeof savedShiftSchema>;
/** `next`: the one that started after it, or null while it is the latest. */
export type Shift = SavedShift & { readonly next: Omit<SavedShift, 'entries'> | null };
export type Entry = Shift['entries'][number];

/** The shifts of every restaurant, where there is no database. */
export const shiftsFileSchema = z.object({ version: z.literal(1), restaurants: z.record(z.string(), z.array(savedShiftSchema)) });
export type ShiftsFile = z.infer<typeof shiftsFileSchema>;

/* ---- What the pages send ---- */

const AMOUNT = 'Type an amount, like 500.';
const cash = z.number({ error: AMOUNT }).int({ error: AMOUNT }).min(0, { error: AMOUNT }).max(MOST_PAISE, { error: 'That’s more than a drawer holds. Check the amount.' });
const why = typedText().trim().max(SHIFT_LIMITS.why, { error: `Keep it to ${SHIFT_LIMITS.why} characters.` });
const count = z.number().int().min(0);

export const startShiftSchema = z.object({ key: id, cashPaise: cash, over: id.optional() });
export const moveCashSchema = z.object({
  key: id,
  shiftId: id,
  kind: z.enum(['in', 'out']),
  paise: cash.min(1, { error: AMOUNT }),
  reason: typedText().trim().min(1, { error: 'Say what it’s for, like “Paid for milk”.' }).max(SHIFT_LIMITS.reason, { error: `Keep the reason to ${SHIFT_LIMITS.reason} characters.` }),
});
export const countShiftSchema = z.object({ key: id, shiftId: id, countedPaise: cash, onDevice: z.object({ waiting: count, needsLook: z.object({ sales: count, cashPaise: count }) }), again: z.object({ why }).optional() });
export const endShiftSchema = z.object({ key: id, shiftId: id, count: z.union([z.literal(1), z.literal(2)]), staysPaise: cash, why });
