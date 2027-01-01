'use server';

import { z } from 'zod';
import { getScreensRepository, MAX_CALLED, type CallResult } from '@/features/screens/repository';
import type { ActionState } from '../action-state';
import { failed, guarded } from '../guard';

/** Ready numbers on the TVs (MT-40). Owners choose the TVs; staff call numbers too. */

const DIGITS = 'Use one to four digits.';
const numberSchema = z.number({ error: DIGITS }).int({ error: DIGITS }).min(1, { error: DIGITS }).max(9999, { error: DIGITS });
const switchSchema = z.object({ screenId: z.string().min(1).max(64), on: z.boolean() });

const CALLED: Readonly<Record<CallResult, ActionState>> = {
  called: { status: 'ok', message: 'On the TV in a few seconds.' },
  full: failed(`${MAX_CALLED} numbers are up already. Mark some as collected first.`),
  'no-tv': failed('No TV shows ready numbers yet. An owner can turn it on for a TV.'),
};

export async function setReadyNumbersAction(screenId: string, on: boolean): Promise<ActionState> {
  return guarded('tvs.change', 'pickup.switch_failed', async ({ restaurant }) => {
    const parsed = switchSchema.safeParse({ screenId, on });
    if (!parsed.success) return failed('Choose a TV.');
    const saved = await getScreensRepository().setReadyNumbers(restaurant.id, parsed.data.screenId, parsed.data.on, new Date());
    if (!saved) return failed('This screen was removed.');
    return { status: 'ok', message: parsed.data.on ? 'This TV shows ready numbers from its next slide.' : 'This TV shows only the menu from its next slide.' };
  });
}

export async function callNumberAction(number: number): Promise<ActionState> {
  return guarded('orders.call-number', 'pickup.call_failed', async ({ restaurant }) => {
    const parsed = numberSchema.safeParse(number);
    return parsed.success ? CALLED[await getScreensRepository().callNumber(restaurant.id, parsed.data, new Date())] : failed(DIGITS);
  });
}

export async function collectNumberAction(number: number): Promise<ActionState> {
  return guarded('orders.call-number', 'pickup.collect_failed', async ({ restaurant }) => {
    const parsed = numberSchema.safeParse(number);
    if (!parsed.success) return failed(DIGITS);
    await getScreensRepository().collectNumber(restaurant.id, parsed.data);
    return { status: 'ok', message: 'Collected.' };
  });
}
