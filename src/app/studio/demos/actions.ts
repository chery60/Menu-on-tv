'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { parseIdentifier } from '@/features/accounts/identifier';
import { getRepsRepository, type HandOverResult } from '@/features/accounts/reps';
import { DEFAULT_LOOK, restaurantInputSchema } from '@/features/accounts/schema';
import { deleteDraft } from '@/features/demos/delete';
import { recordStep } from '@/features/funnel/record';
import { applyImport, emptyMenu, hasDish } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import { sampleMenu } from '@/features/menu/sample';
import { menuImportSchema } from '@/features/menu/schema';
import { getScreensRepository } from '@/features/screens/repository';
import { isPairingCode } from '@/features/screens/tokens';
import { localDate } from '@/lib/local-date';
import type { ActionState } from '../action-state';
import { CLAIM_MESSAGES, NOT_A_CODE, typedCode } from '../claim-code';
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
    const now = new Date();
    const menu = await getMenusRepository().get(id.data, now);
    const result = await getRepsRepository().handOver(rep.id, id.data, owner, now);
    // A demo counts from here on, and its first menu came with it instead of from an edit (MT-36).
    if (result === 'handed-over' && hasDish(menu)) recordStep(id.data, 'menu', now);
    return messages[result];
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

/** Connects the rep's demo stick. One at a time: the stick before it stops, so a lost one shows nobody's menu. */
export async function pairDemoTvAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return asRep('demos.pair_failed', async (rep) => {
    const code = typedCode(form);
    if (!isPairingCode(code)) return NOT_A_CODE;
    const screens = getScreensRepository();
    const now = new Date();
    const before = await screens.listScreens(rep.id);
    const screen = await screens.addScreen(rep.id, { name: 'My demo TV', ...DEFAULT_LOOK, language: 'en' }, now);
    const claimed = await screens.claimPairing(code, rep.id, screen.id, now);
    for (const old of claimed === 'claimed' ? before : [screen]) await screens.removeScreen(rep.id, old.id);
    return claimed === 'claimed' ? { status: 'ok', message: 'Connected. Your demo TV shows each demo you open.' } : CLAIM_MESSAGES[claimed];
  }, true);
}
