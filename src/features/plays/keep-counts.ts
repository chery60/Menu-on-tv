import 'server-only';
import type { LiveScreen } from '@/features/screens/live';
import { logger } from '@/lib/logger';
import { checkCounts } from './checks';
import { getPlaysRepository } from './plays-store';

/** What became of the hours a TV sent. */
export interface KeptCounts {
  readonly saved: number;
  readonly refused: number;
}

/**
 * Saves what a TV says it played (MT-31). Never throws: a heartbeat matters more than its counts. Undefined when nothing
 * was sent, or when it couldn't be saved now, so the TV keeps its counts and sends them again.
 */
export async function keepCounts({ screen, link, timeZone, isDemo }: LiveScreen, sent: readonly unknown[], now: Date): Promise<KeptCounts | undefined> {
  if (sent.length === 0) return undefined;
  // Nobody's guests saw these, so the TV can forget them.
  if (isDemo) return { saved: 0, refused: 0 };
  try {
    const { counts, refused } = checkCounts(sent, now, timeZone);
    const hours = counts.map(({ run, hour, slides }) => ({ restaurantId: screen.restaurantId, screenId: screen.id, linkId: link.id, linkMadeAt: link.createdAt, run, hour: new Date(hour).toISOString(), slides }));
    const overLimit = hours.length > 0 ? await getPlaysRepository().save(hours) : 0;
    const reasons = [...new Set<string>([...refused, ...(overLimit > 0 ? ['too-many-runs'] : [])])];
    if (reasons.length > 0) logger.warn('plays.refused', { screenId: screen.id, reasons: reasons.join(', ') });
    return { saved: hours.length - overLimit, refused: refused.length + overLimit };
  } catch (error) {
    logger.error('plays.save_failed', error);
    return undefined;
  }
}
