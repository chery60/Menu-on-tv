import { deleteOldDrafts } from '../../src/features/demos/delete';
import { logger } from '../../src/lib/logger';

/** Every hour: deletes reps' drafts that nobody took in 7 days, with their menus, photos, promos and TVs (MT-35). */
export default async function sweepDrafts(): Promise<void> {
  try {
    await deleteOldDrafts(new Date());
  } catch (error) {
    logger.error('demos.sweep_failed', error);
    throw error;
  }
}

export const config = { schedule: '@hourly' };
