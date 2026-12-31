import { getScreensRepository } from '../../src/features/screens/repository';
import { logger } from '../../src/lib/logger';

/** Twice an hour: deletes the numbers staff called to the TVs once they are no longer up, so none is kept for an hour (MT-40). A TV's heartbeat does it too; this covers the hours when every TV is off. */
export default async function sweepCalledNumbers(): Promise<void> {
  try {
    await getScreensRepository().sweepCalled(new Date());
  } catch (error) {
    logger.error('pickup.sweep_failed', error);
    throw error;
  }
}

export const config = { schedule: '*/30 * * * *' };
