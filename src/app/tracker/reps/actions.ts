'use server';

import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import type { ActionState } from '@/app/studio/action-state';
import { parseIdentifier } from '@/features/accounts/identifier';
import { getRepsRepository, type AddRepResult } from '@/features/accounts/reps';
import { personNameSchema } from '@/features/accounts/schema';
import { getScreensRepository } from '@/features/screens/repository';
import { logger } from '@/lib/logger';
import { teamAccess } from '@/lib/team-access';

/** The field team (MT-35), behind the team's password. Each action asks for it itself: an action can be called from any page. */

const failed = (message: string): ActionState => ({ status: 'error', message });

async function byTheTeam(event: string, run: () => Promise<ActionState>): Promise<ActionState> {
  if (teamAccess((await headers()).get('authorization')) !== 'open') return failed('Sign in with the team password first.');
  try {
    const result = await run();
    if (result.status === 'ok') refresh();
    return result;
  } catch (error) {
    logger.error(event, error);
    return failed('Something went wrong. Try again.');
  }
}

export async function addRepAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return byTheTeam('reps.add_failed', async () => {
    const name = personNameSchema.safeParse(form.get('name'));
    const identifier = parseIdentifier(String(form.get('identifier') ?? ''));
    if (!name.success) return failed(name.error.issues[0].message);
    if (!identifier) return failed('Enter their 10-digit mobile number or email address.');
    const messages: Readonly<Record<AddRepResult, ActionState>> = {
      added: { status: 'ok', message: `${name.data} is a rep now. When they sign in, they see Demos.` },
      already: failed('They’re a rep already.'),
      'has-restaurant': failed('They own or work at a restaurant, so they can’t be a rep. Use another number or email.'),
    };
    return messages[await getRepsRepository().add(identifier, name.data, new Date())];
  });
}

export async function removeRepAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return byTheTeam('reps.remove_failed', async () => {
    const userId = z.uuid().safeParse(form.get('userId'));
    if (!userId.success || !(await getRepsRepository().remove(userId.data))) return failed('They’re not a rep any more.');
    await getScreensRepository().removeRestaurant(userId.data);
    return { status: 'ok', message: 'Removed. They can’t open their demos any more.' };
  });
}
