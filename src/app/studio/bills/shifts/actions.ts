'use server';

import type { z } from 'zod';
import type { Restaurant } from '@/features/accounts/schema';
import { personOf, type DoneBy } from '@/features/orders/done-by';
import type { CountShift, EndShift, MoveCash, ShiftActionState, StartShift } from '@/features/shifts/contract';
import { countShift, endShift, moveCash, startShift } from '@/features/shifts/run';
import { countShiftSchema, endShiftSchema, moveCashSchema, startShiftSchema } from '@/features/shifts/schema';
import { ShiftError } from '@/features/shifts/shift';
import { guarded } from '../../guard';

/** `guarded`, for one save by whoever is signed in, and refusals that ask the page to be read again. */
function shiftAction<S extends z.ZodType>(event: string, schema: S, input: unknown, save: (restaurantId: Restaurant['id'], input: z.output<S>, by: DoneBy) => Promise<void>): Promise<ShiftActionState> {
  return guarded<ShiftActionState>('shifts.run', event, async (access) => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { status: 'error', message: parsed.error.issues[0]?.message };
    try {
      await save(access.restaurant.id, parsed.data, personOf(access));
      return { status: 'ok' };
    } catch (error) {
      if (error instanceof ShiftError) return { status: 'error', message: error.message, ...error.details };
      throw error;
    }
  });
}

export async function startShiftAction(request: StartShift): Promise<ShiftActionState> {
  return shiftAction('shifts.start_failed', startShiftSchema, request, startShift);
}

export async function moveCashAction(request: MoveCash): Promise<ShiftActionState> {
  return shiftAction('shifts.move_failed', moveCashSchema, request, moveCash);
}

export async function countShiftAction(request: CountShift): Promise<ShiftActionState> {
  return shiftAction('shifts.count_failed', countShiftSchema, request, countShift);
}

export async function endShiftAction(request: EndShift): Promise<ShiftActionState> {
  return shiftAction('shifts.end_failed', endShiftSchema, request, endShift);
}
