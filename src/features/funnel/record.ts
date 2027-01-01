import 'server-only';
import { after } from 'next/server';
import { localDate } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import { getFunnelRepository } from './repository';
import { FUNNEL_TIME_ZONE, type Activity, type FunnelStep } from './schema';

/**
 * One call in each place that completes a funnel step or takes an order or a payment (MT-36). Nobody waits for it: it runs
 * once the reply is on its way, and it never throws. A fault is logged, without ids, and dropped.
 */

function later(event: string, record: () => Promise<void>, onFault?: () => void): void {
  const fault = (error: unknown): void => {
    onFault?.();
    logger.error(event, error);
  };
  try {
    after(() => record().catch(fault));
  } catch (error) {
    fault(error);
  }
}

/** A person signed in and has no restaurant: they count as signed up until they set one up. */
export function recordSignUp(userId: string, signedUpAt: string): void {
  const now = new Date();
  later('funnel.sign_up_failed', () => getFunnelRepository().signedUp(userId, signedUpAt, now));
}

export function recordSetUp(restaurantId: string, userId: string, signedUpAt: string, now: Date): void {
  later('funnel.set_up_failed', () => getFunnelRepository().setUp(restaurantId, userId, signedUpAt, now));
}

export function recordStep(restaurantId: string, step: FunnelStep, now: Date): void {
  later(`funnel.${step}_failed`, () => getFunnelRepository().reached(restaurantId, step, now));
}

/** What this server has marked today, so a busy restaurant's next hundred orders don't even read the file. */
const marked = new Set<string>();
let markedDay = '';

export function recordActivity(restaurantId: string, activity: Activity): void {
  const now = new Date();
  const day = localDate(now, FUNNEL_TIME_ZONE);
  if (day !== markedDay) {
    marked.clear();
    markedDay = day;
  }
  const mark = `${restaurantId}/${activity}`;
  if (marked.has(mark)) return;
  marked.add(mark);
  later('funnel.activity_failed', () => getFunnelRepository().active(restaurantId, activity, now), () => void marked.delete(mark));
}
