'use client';

import { useState, useTransition } from 'react';
import { IDLE, type ActionState } from '@/app/studio/action-state';

/** Runs an owner action from a button: whether it is on its way, what it answered, and what to do when it worked. */
export function useRun(): { readonly pending: boolean; readonly state: ActionState; readonly run: <T extends ActionState>(action: () => Promise<T>, done?: (result: T) => void | Promise<void>) => void } {
  const [state, setState] = useState<ActionState>(IDLE);
  const [pending, start] = useTransition();
  return {
    pending,
    state,
    run: (action, done) =>
      start(async () => {
        try {
          const result = await action();
          setState(result);
          if (result.status === 'ok') await done?.(result);
        } catch {
          setState({ status: 'error', message: 'That didn’t reach us. Check the internet, then try again.' });
        }
      }),
  };
}
