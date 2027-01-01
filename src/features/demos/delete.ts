import { getRepsRepository } from '@/features/accounts/reps';
import { menuPhotos } from '@/features/menu/edit';
import { getPhotoStore } from '@/features/menu/photos';
import { getMenusRepository } from '@/features/menu/repository';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getPlaysRepository } from '@/features/plays/plays-store';
import { getPromosRepository } from '@/features/promos/repository';
import { getScreensRepository } from '@/features/screens/repository';
import { logger } from '@/lib/logger';

/**
 * Deletes a closed draft with all it has (MT-35): what a rep can make in one, and the ordering settings a page makes on a
 * first look. The restaurant itself goes last, so the hourly clean-up finds one that didn't finish and does it again.
 */
export async function deleteDraft(draftId: string): Promise<void> {
  await getScreensRepository().removeRestaurant(draftId);
  await getPlaysRepository().removeRestaurant(draftId);
  const photos = getPhotoStore();
  await Promise.all(menuPhotos(await getMenusRepository().get(draftId, new Date())).map((photo) => photos.remove(photo)));
  await getMenusRepository().removeRestaurant(draftId);
  await getPromosRepository().removeRestaurant(draftId);
  await getOrderingRepository().removeRestaurant(draftId);
  await getRepsRepository().forget(draftId);
}

/** Drafts nobody took in 7 days. One that fails doesn't keep the others. */
export async function deleteOldDrafts(now: Date): Promise<void> {
  const going = await getRepsRepository().closeOld(now);
  const done = await Promise.allSettled(going.map(deleteDraft));
  const failures = done.filter((result) => result.status === 'rejected');
  failures.forEach(({ reason }) => logger.error('demos.delete_failed', reason));
  if (failures.length > 0) throw new Error(`${failures.length} old drafts could not be deleted.`);
}
