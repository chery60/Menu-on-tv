import { getScreensRepository } from '@/features/screens/repository';
import { tvStatus, type TvStatus } from '@/features/screens/status';

/** The rep's own demo stick, by its last heartbeat. Null until one was paired. */
export async function demoTv(repId: string, now: number): Promise<TvStatus | null> {
  const [screen] = await getScreensRepository().listScreens(repId);
  if (!screen) return null;
  const lastSeenAt = screen.links[0]?.lastSeenAt ?? null;
  return lastSeenAt ? tvStatus(lastSeenAt, now) : { online: false, text: 'Waiting for the TV' };
}
