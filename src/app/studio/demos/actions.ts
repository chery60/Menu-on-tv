'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { parseIdentifier } from '@/features/accounts/identifier';
import { getRepsRepository, type HandOverResult } from '@/features/accounts/reps';
import { restaurantInputSchema } from '@/features/accounts/schema';
import { deleteDraft } from '@/features/demos/delete';
import { applyImport, emptyMenu } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import { sampleMenu } from '@/features/menu/sample';
import { menuImportSchema } from '@/features/menu/schema';
import { localDate } from '@/lib/local-date';
import type { ActionState } from '../action-state';
import { asRep, failed } from '../guard';

/** A rep's demos (MT-35): start one, go into one, put its name right, hand it over or delete it. Each asks for the rep's mark, and only ever reaches the rep's own drafts. */

const NOT_YOURS = 'That demo isn’t yours to open any more.';
const draftId = z.uuid();
/** `menu` is the sample café's, the dishes read from a paste, or null for one that gets its menu next, from a photo. */
const startSchema = z.object({ name: restaurantInputSchema.shape.name, menu: z.union([z.literal('sample'), menuImportSchema]).nullable() });

/** Makes the draft with its menu in it, and opens that. */
export async function startDemoAction(input: unknown): Promise<ActionState> {
  const result = await asRep('demos.start_failed', async (rep) => {
    const parsed = startSchema.safeParse(input);
    if (!parsed.success) return failed(parsed.error.issues[0]?.message ?? 'Check the form and try again.');
    const { name, menu } = parsed.data;
    const now = new Date();
    // Read before anything is made, so dishes that can't be saved leave no draft behind.
    const first = menu === 'sample' ? sampleMenu(now, randomUUID) : menu && applyImport(emptyMenu(now), menu, { now, today: localDate(now, 'Asia/Kolkata'), newId: randomUUID });
    const draft = await getRepsRepository().start(rep.id, name, now);
    if (first) await getMenusRepository().update(draft.id, () => first, now);
    return { status: 'ok' };
  });
  if (result.status === 'ok') redirect('/studio/menu');
  return result;
}

export async function openDemoAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const result = await asRep('demos.open_failed', async (rep) => {
    const id = draftId.safeParse(form.get('draftId'));
    return id.success && (await getRepsRepository().open(rep.id, id.data)) ? { status: 'ok' } : failed(NOT_YOURS);
  });
  if (result.status === 'ok') redirect('/studio/menu');
  return result;
}

export async function renameDemoAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return asRep('demos.rename_failed', async (rep) => {
    const id = draftId.safeParse(form.get('draftId'));
    const name = restaurantInputSchema.shape.name.safeParse(form.get('name'));
    if (!name.success) return failed(name.error.issues[0].message);
    return id.success && (await getRepsRepository().rename(rep.id, id.data, name.data, new Date())) ? { status: 'ok', message: 'Saved. The TVs show the new name at their next slide.' } : failed(NOT_YOURS);
  }, true);
}

/** Gives the demo to its owner. The page stays as it is, so the sheet can say it is done; the next page the rep opens is Demos. */
export async function handOverAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return asRep('demos.hand_over_failed', async (rep) => {
    const id = draftId.safeParse(form.get('draftId'));
    const owner = parseIdentifier(String(form.get('identifier') ?? ''));
    if (!owner) return failed('Enter their 10-digit mobile number or email address.');
    if (!id.success) return failed(NOT_YOURS);
    const messages: Readonly<Record<HandOverResult, ActionState>> = {
      'handed-over': { status: 'ok', message: `Handed over. Ask them to sign in with that ${owner.channel === 'phone' ? 'number' : 'email'}.` },
      'has-restaurant': failed('That one is already used for MenuOnTV, so it can’t take this restaurant. Use another number or email.'),
      'not-yours': failed(NOT_YOURS),
    };
    return messages[await getRepsRepository().handOver(rep.id, id.data, owner, new Date())];
  });
}

export async function deleteDemoAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return asRep('demos.delete_failed', async (rep) => {
    const id = draftId.safeParse(form.get('draftId'));
    if (!id.success || !(await getRepsRepository().close(rep.id, id.data))) return failed(NOT_YOURS);
    await deleteDraft(id.data);
    return { status: 'ok', message: 'Deleted.' };
  }, true);
}
