import { z } from 'zod';

/** Who took a payment, gave a discount or money back, cancelled an order or took a dish off it (MT-118, ADR-017). Safe to import in the browser. */

const otherPersonSchema = z.object({ id: z.string().min(1).max(64), name: z.string().nullable() }).optional().catch(undefined);

export const doneBySchema = z.discriminatedUnion('kind', [
  /** `name` is a copy from that day. Null for someone who had none yet: a phone number or an email is never copied. */
  z.object({
    kind: z.literal('person'),
    id: z.string().min(1).max(64),
    name: z.string().nullable(),
    /** Someone tapped their name at a counter without internet, and no PIN said it was them: "picked without a PIN". */
    isPicked: z.literal(true).optional().catch(undefined),
    /** "Ravi, not confirmed": our own record doesn't show that it was them, and they didn't send it from their own sign-in. This is who sent it. At a shared counter that can be Ravi too. */
    sentBy: otherPersonSchema,
    /** Only beside `sentBy`, when our record names someone else: "We noted Asha." Null for a name: they have left. */
    noted: otherPersonSchema,
  }),
  /** A kitchen display, by its name. It has a link and no person. */
  z.object({ kind: z.literal('display'), name: z.string() }),
  z.object({ kind: z.literal('guest') }),
  z.object({ kind: z.literal('clock') }),
]);
export type DoneBy = z.infer<typeof doneBySchema>;

/** On a record. Absent: not recorded. One this version can't read counts as that, so it never costs anyone their bill or order. */
export const recordedBySchema = doneBySchema.optional().catch(undefined);
/** The same in storage, whatever it says: a newer version may have written it. */
export const storedBySchema = z.custom<DoneBy | undefined>().optional();

/** Whoever is signed in, as it goes on a record. */
export const personOf = ({ user, name }: { readonly user: { readonly id: string }; readonly name: string | null }): DoneBy => ({ kind: 'person', id: user.id, name });
