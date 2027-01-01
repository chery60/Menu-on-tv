import type { ClaimResult } from '@/features/screens/repository';
import type { ActionState } from './action-state';
import { failed } from './guard';

/** What someone hears after entering the code that a waiting TV shows. */
export const CLAIM_MESSAGES: Readonly<Record<ClaimResult, ActionState>> = {
  claimed: { status: 'ok', message: 'Connected. The TV shows your menu in a few seconds.' },
  unknown: failed('No TV is showing that code. Check the code on the TV and try again.'),
  expired: failed('That code has expired. The TV will show a new one; enter that instead.'),
  'already-claimed': failed('That TV is already connected.'),
  'no-screen': failed('Choose which screen this TV should show.'),
  'too-many-links': failed('This screen already has the most TVs it can show on. Disconnect one first.'),
};

export const NOT_A_CODE = failed('Enter the 6-character code shown on the TV.');

/** The code as it is stored, however it was typed. */
export const typedCode = (form: FormData): string => String(form.get('code') ?? '').toUpperCase().replace(/[\s-]/g, '');
