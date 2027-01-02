import { z } from 'zod';
import type { VisitRequest } from '@/features/counter/contract';

const envelopeSchema = z.object({ success: z.boolean() });

/** `fault`: our server failed, and the next try may work. `no-answer`: we weren't reached; a café's Wi-Fi page says 200 as well. */
export type Visited = 'done' | 'refused' | 'fault' | 'no-answer';

/** Tells our server something about this shared counter (`contract.ts`) when only whether it arrived matters. A 401 is `done`: an owner stopped this counter. */
export async function visitCounter(asked: VisitRequest, waitMs: number): Promise<Visited> {
  try {
    const response = await fetch('/api/studio/counter/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(asked), redirect: 'error', signal: AbortSignal.timeout(waitMs) });
    if (response.status === 401) return 'done';
    if (response.status >= 500) return 'fault';
    const isDone = envelopeSchema.safeParse(await response.json()).data?.success;
    return isDone === undefined ? 'no-answer' : isDone ? 'done' : 'refused';
  } catch {
    return 'no-answer';
  }
}
