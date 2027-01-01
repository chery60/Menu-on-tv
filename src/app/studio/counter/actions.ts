'use server';

import { z } from 'zod';
import { PIN_SHAPE } from '@/features/counter/contract';
import { CounterError, makeFirstPin, setOwnPin, stopCounter } from '@/features/counter/run';
import type { ActionState } from '../action-state';
import { failed, guarded } from '../guard';

/** What an owner does about the shared counter (MT-118), signed in on their own phone. At the counter itself nobody is an owner. */

const id = z.string().min(1).max(64);

async function said(save: () => Promise<ActionState & { readonly pin?: string }>): Promise<ActionState & { readonly pin?: string }> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof CounterError) return failed(error.message);
    throw error;
  }
}

/** A first PIN to pass on. The answer is the only place it is ever shown. */
export async function newPinAction(userId: string): Promise<ActionState & { readonly pin?: string }> {
  return guarded('restaurant.change', 'counter.new_pin_failed', async ({ restaurant }) => {
    const parsed = id.safeParse(userId);
    if (!parsed.success) return failed('Choose who it is for.');
    return said(async () => ({ status: 'ok', pin: await makeFirstPin(restaurant.id, parsed.data) }));
  });
}

/** The owner's own, before they make a counter. */
export async function pickMyPinAction(pin: string): Promise<ActionState> {
  return guarded('restaurant.change', 'counter.own_pin_failed', async ({ restaurant, user }) => {
    const parsed = z.string().regex(PIN_SHAPE).safeParse(pin);
    if (!parsed.success) return failed('Type four digits.');
    return said(async () => {
      await setOwnPin(restaurant.id, user.id, parsed.data);
      return { status: 'ok' };
    });
  });
}

export async function stopCounterAction(counterId: string): Promise<ActionState> {
  return guarded('orders.set-up', 'counter.stop_failed', async ({ restaurant }) => {
    const parsed = id.safeParse(counterId);
    if (!parsed.success) return failed('Choose the counter to stop.');
    await stopCounter(restaurant.id, parsed.data);
    return { status: 'ok', message: 'Stopped. Nobody can come in on it now.' };
  });
}
