import type { ActionState } from '@/app/studio/action-state';

/** Changes something kept on this device. False: it is too late for it. A throw is storage that is full or blocked, never the internet. */
export async function onDevice(change: () => Promise<boolean>, tooLate: string): Promise<ActionState> {
  try {
    return (await change()) ? { status: 'ok' } : { status: 'error', message: tooLate };
  } catch {
    return { status: 'error', message: 'This device couldn’t save that. Try again.' };
  }
}
