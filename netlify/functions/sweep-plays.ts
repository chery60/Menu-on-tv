import { getPlaysRepository } from '../../src/features/plays/plays-store';
import { logger } from '../../src/lib/logger';

/** Every hour, for every restaurant: deletes what TVs played more than 90 days ago (MT-31, ADR-018). */
export default async function sweepPlays(): Promise<void> {
  try {
    await getPlaysRepository().sweep(new Date());
  } catch (error) {
    logger.error('plays.sweep_failed', error);
    throw error;
  }
}

export const config = { schedule: '@hourly' };
