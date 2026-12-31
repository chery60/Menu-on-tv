import { z } from 'zod';

/** One hour of one page load on a TV, as a TV sends it and as we keep it (MT-31, ADR-018). */

const MAX_SLIDES = 300;

export const slidesSchema = z
  .record(z.string().regex(/^(menu|promo|spotlight|ad):[\w-]{1,80}$/), z.tuple([z.number().int().min(1), z.number().int().min(1)]))
  .refine((slides) => Object.keys(slides).length > 0 && Object.keys(slides).length <= MAX_SLIDES);

export const hourCountSchema = z.object({
  run: z.string().regex(/^[0-9a-f]{32}$/),
  /** In epoch milliseconds, within what a date can hold. */
  hour: z.number().int().min(0).max(8.64e15),
  slides: slidesSchema,
});

export type CheckedHour = z.infer<typeof hourCountSchema>;

export const playedHourSchema = z.object({
  restaurantId: z.string(),
  screenId: z.string(),
  linkId: z.string(),
  linkMadeAt: z.string(),
  run: z.string(),
  /** When the hour starts. */
  hour: z.string(),
  slides: slidesSchema,
});

export type PlayedHour = Readonly<z.infer<typeof playedHourSchema>>;
