'use client';

import { useActionState } from 'react';
import { setTestRestaurantAction } from '@/app/tracker/funnel/actions';

/** Takes one of our own restaurants out of every count, or puts it back. Nothing is lost, so it doesn't ask first. */
export function TestButton({ restaurantId, name, isTest }: { readonly restaurantId: string; readonly name: string; readonly isTest: boolean }) {
  const [state, act, pending] = useActionState(setTestRestaurantAction, { status: 'idle' as const });
  return (
    <form action={act}>
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <input type="hidden" name="test" value={String(!isTest)} />
      <button type="submit" disabled={pending} className="min-h-11 rounded text-sm text-ink-dim underline underline-offset-4 hover:text-ink disabled:opacity-60 md:min-h-8">
        {isTest ? 'Count it again' : 'Mark as test'}
        <span className="sr-only">, {name}</span>
      </button>
      {state.status === 'error' ? (
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
