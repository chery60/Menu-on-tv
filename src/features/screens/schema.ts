import { z } from 'zod';
import { DEVICE_KINDS } from '@/features/orders/setup-contract';
import { TIMING_CHOICES } from '@/features/screen/loop';
import { HOURS_PER_BEAT } from '@/features/screen/play-count';
import { LANGUAGE_IDS, LAYOUT_IDS, THEME_IDS, upgradeThemeId } from '@/features/screen/types';

/** The screens data file and owner input, validated at every boundary. */

const NAME_MAX = 60;

const choice = (values: readonly number[], message: string) => z.number().refine((value) => values.includes(value), { error: message });

/** How long this screen's slides stay up (MT-24); a screen without it plays the playbook's timing. */
export const timingSchema = z.object({
  menuSeconds: choice(TIMING_CHOICES.menuSeconds, 'Choose how long menu pages stay up from the list.'),
  promoSeconds: choice(TIMING_CHOICES.promoSeconds, 'Choose how long promos stay up from the list.'),
});

export const linkSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(NAME_MAX),
  tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
  lastSeenAt: z.string().nullable(),
  lastVersion: z.string().nullable(),
  lastSlide: z.string().nullable(),
});

/** Screens saved before MT-28 have `bilingual` instead of a language: on reads as English and Hindi, off as English only. */
function upgradeLanguage(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || 'language' in raw) return raw;
  const { bilingual, ...rest } = raw as { readonly bilingual?: unknown };
  return { ...rest, language: bilingual === true ? 'en-hi' : 'en' };
}

export const screenSchema = z.preprocess(
  upgradeLanguage,
  z.object({
    id: z.string().min(1),
    /** On a rep's demo TV this is the rep's own id: it shows the draft they are in (MT-35). */
    restaurantId: z.string().min(1),
    name: z.string().min(1).max(NAME_MAX),
    layout: z.enum(LAYOUT_IDS),
    // Screens saved with a retired theme (Chalk, Neon, Fresh) read as its brand theme.
    theme: z.preprocess(upgradeThemeId, z.enum(THEME_IDS)),
    language: z.enum(LANGUAGE_IDS),
    timing: timingSchema.optional(),
    /** Keeps room for ready numbers (MT-40). Off unless an owner turns it on. */
    readyNumbers: z.boolean().optional(),
    links: z.array(linkSchema),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
);

/** What an owner made of a waiting screen that isn't a TV: a kitchen display or a kiosk (MT-107). */
const pairedDeviceSchema = z.object({
  restaurantId: z.string(),
  kind: z.enum(DEVICE_KINDS),
  name: z.string(),
  stationIds: z.array(z.string()).nullable(),
  /** The hash of the session that entered the code, so an owner pairing a tab of their own browser stays signed in. */
  claimedBy: z.string().optional(),
});

export const pairingSchema = z.object({
  code: z.string(),
  deviceSecretHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
  expiresAt: z.string(),
  /** Set when the owner enters the code; the TV's link is only made when the TV collects it. */
  screenId: z.string().nullable(),
  /** Set instead of `screenId` when the code is claimed for a kitchen display or a kiosk. */
  device: pairedDeviceSchema.optional(),
});

/** A number staff typed to show on the TVs (MT-40). Deleted within an hour. */
const calledNumberSchema = z.object({ restaurantId: z.string(), number: z.number(), at: z.string() });

/** A TV link that was removed or replaced, so its TV can be told so for certain. Only the hash, as for a link in use. */
const removedLinkSchema = z.object({ tokenHash: z.string(), at: z.string() });

const currentFileSchema = z.object({
  version: z.literal(2),
  screens: z.array(screenSchema),
  pairings: z.array(pairingSchema),
  called: z.array(calledNumberSchema).optional(),
  removed: z.array(removedLinkSchema).optional(),
});

/**
 * Version 1 came from the team console, before restaurant accounts: screens had no owner and today's
 * sold-out list lived here. Those screens can't be given to anyone, so the upgrade keeps only pairings.
 */
const firstFileSchema = z.object({ version: z.literal(1), pairings: z.array(pairingSchema) }).transform(({ pairings }) => ({ version: 2 as const, screens: [], pairings }));

export const screensFileSchema = z.union([currentFileSchema, firstFileSchema]);

export type ScreenLink = z.infer<typeof linkSchema>;
export type Screen = z.infer<typeof screenSchema>;
export type Pairing = z.infer<typeof pairingSchema>;
export type PairedDevice = z.infer<typeof pairedDeviceSchema>;
export type CalledNumber = z.infer<typeof calledNumberSchema>;
export type ScreensFile = z.infer<typeof currentFileSchema>;

export const screenInputSchema = z.object({
  name: z.string().trim().min(1, { error: 'Give the screen a name, like “Counter TV”.' }).max(NAME_MAX, { error: 'Use 60 characters or fewer.' }),
  layout: z.enum(LAYOUT_IDS, { error: 'Choose a layout from the list.' }),
  theme: z.enum(THEME_IDS, { error: 'Choose a theme from the list.' }),
  language: z.enum(LANGUAGE_IDS, { error: 'Choose the languages from the list.' }),
  timing: timingSchema.optional(),
});

export type ScreenInput = z.infer<typeof screenInputSchema>;

export const beatInputSchema = z.object({
  version: z.string().max(64).nullable(),
  slide: z.string().max(60).nullable(),
  sentAt: z.number().finite(),
  /** The hours it has played and we may not have (MT-31), each checked by itself. Wrong counts never cost a TV its heartbeat. */
  counts: z.array(z.unknown()).max(HOURS_PER_BEAT).catch([]),
});
