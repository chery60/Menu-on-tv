import { z } from 'zod';
import { LAYOUT_IDS, THEME_IDS } from '@/features/screen/types';
import { typedText } from '@/lib/clean-text';
import { storedRoleShape } from './roles';

/** The accounts data file and owner input, validated at every boundary. */

const id = z.string().min(1).max(64);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const channel = z.enum(['phone', 'email']);

export const PERSON_NAME_LETTERS = 30;
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/** One of our own field team (MT-35). They have no restaurant: they work in one of their drafts at a time, `draftId`. */
export const repSchema = z.object({ name: z.string(), addedAt: z.string(), draftId: id.optional() });

export const userSchema = z.object({
  id,
  phone: z.string().nullable(),
  email: z.string().nullable(),
  rep: repSchema.optional(),
  createdAt: z.string(),
});

export const sessionSchema = z.object({
  tokenHash: hash,
  userId: id,
  createdAt: z.string(),
  expiresAt: z.string(),
});

/** A sign-in code waiting to be typed. Only its hash is kept. */
export const codeSchema = z.object({
  id,
  channel,
  destination: z.string(),
  codeHash: hash,
  attempts: z.number().int().nonnegative(),
  createdAt: z.string(),
  expiresAt: z.string(),
});

/** When a code was sent to an address, kept for an hour to cap how many one address gets. */
export const sendSchema = z.object({ destination: z.string(), at: z.string() });

export const outletSchema = z.object({
  id,
  name: z.string(),
  city: z.string(),
  timeZone: z.string(),
});

/** A layout and its colours, as picked while getting started (MT-34). */
export const lookSchema = z.object({ layout: z.enum(LAYOUT_IDS), theme: z.enum(THEME_IDS) });
export type Look = z.infer<typeof lookSchema>;
/** What the look picker starts on, and what a TV plays when no look was picked: Split on Paper. */
export const DEFAULT_LOOK: Look = { layout: 'split', theme: 'paper' };

/** Who in the field team made a restaurant (MT-35). Until it is handed over it is a draft, which only its rep can open. `isGoing`: it is being deleted, and is closed to everyone. */
export const fieldSchema = z.object({ repId: id, handedOverAt: z.string().nullable(), isGoing: z.literal(true).optional() });

/** How a new screen starts: the first plays the look kept while getting started (MT-34), later ones Split on Paper. */
export const newScreenLook = (kept: Look | null, screens: number): Look => (screens === 0 && kept) || DEFAULT_LOOK;

export const restaurantSchema = z.object({
  id,
  name: z.string().min(1).max(60),
  tagline: z.string().max(80),
  city: z.string().max(60),
  outlets: z.array(outletSchema).min(1),
  /** Calories and allergens on every TV (MT-29, FSSAI display). Off until an owner turns it on; restaurants saved before read as off. */
  fssai: z.boolean().default(false),
  /** The look picked while getting started (MT-34); the first TV connected plays it. Null until picked, and for restaurants saved before. */
  look: lookSchema.nullable().default(null),
  /** Whether the owner answered "Add today's special?" (MT-34), so it shows once. */
  specialNudgeAnswered: z.boolean().default(false),
  /** Not there for a restaurant its owner made. */
  field: fieldSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const memberSchema = z.object({
  restaurantId: id,
  userId: id,
  ...storedRoleShape,
  /** What this restaurant calls them (MT-118). Not set until an owner says. */
  name: z.string().optional(),
  addedAt: z.string(),
});

/** Someone the owner added who hasn't signed in yet. They join on their first sign-in. */
export const inviteSchema = z.object({
  id,
  restaurantId: id,
  channel,
  destination: z.string(),
  ...storedRoleShape,
  /** Goes along when they join. */
  name: z.string().optional(),
  createdAt: z.string(),
});

/**
 * Fields it doesn't know are kept and written back: a newer version may have saved them before we went back to this one,
 * and dropping them would erase people's jobs and names for good (ADR-017). They are left out of the types and of
 * everything the repository gives out.
 */
export const accountsFileSchema = z.looseObject({
  version: z.literal(1),
  users: z.array(userSchema.extend({ rep: repSchema.loose().optional() }).loose()),
  sessions: z.array(sessionSchema.loose()),
  codes: z.array(codeSchema.loose()),
  sends: z.array(sendSchema.loose()),
  restaurants: z.array(restaurantSchema.extend({ outlets: z.array(outletSchema.loose()).min(1), look: lookSchema.loose().nullable().default(null), field: fieldSchema.loose().optional() }).loose()),
  members: z.array(memberSchema.loose()),
  invites: z.array(inviteSchema.loose()),
});

export type User = z.infer<typeof userSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type SignInCode = z.infer<typeof codeSchema>;
export type Restaurant = z.infer<typeof restaurantSchema>;
export type Member = z.infer<typeof memberSchema>;
export type Invite = z.infer<typeof inviteSchema>;
export interface AccountsFile {
  readonly version: 1;
  readonly users: readonly User[];
  readonly sessions: readonly Session[];
  readonly codes: readonly SignInCode[];
  readonly sends: readonly z.infer<typeof sendSchema>[];
  readonly restaurants: readonly Restaurant[];
  readonly members: readonly Member[];
  readonly invites: readonly Invite[];
}

export const restaurantInputSchema = z.object({
  name: z.string().trim().min(1, { error: 'Give your restaurant its name, as guests know it.' }).max(60, { error: 'Use 60 characters or fewer.' }),
  city: z.string().trim().min(1, { error: 'Add the area or city, like “Indiranagar, Bengaluru”.' }).max(60, { error: 'Use 60 characters or fewer.' }),
  tagline: z.string().trim().max(80, { error: 'Keep the line under the name to 80 characters.' }),
});

export const personNameSchema = typedText()
  .trim()
  .min(1, { error: 'Type their name.' })
  .max(PERSON_NAME_LETTERS, { error: `Keep the name to ${PERSON_NAME_LETTERS} letters.` });

export type RestaurantInput = z.infer<typeof restaurantInputSchema>;
