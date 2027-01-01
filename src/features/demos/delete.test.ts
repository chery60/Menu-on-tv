import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { DRAFT_TTL_MS, getRepsRepository } from '@/features/accounts/reps';
import { setPhoto } from '@/features/menu/edit';
import { FilePhotoStore, getPhotoStore } from '@/features/menu/photos';
import { getMenusRepository } from '@/features/menu/repository';
import { sampleMenu } from '@/features/menu/sample';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { closeStorage, openStorage } from '@/features/orders/verify-storage';
import { getPlaysRepository } from '@/features/plays/plays-store';
import { getPromosRepository } from '@/features/promos/repository';
import { loadLiveScreen } from '@/features/screens/live';
import { getScreensRepository } from '@/features/screens/repository';
import { deleteOldDrafts } from './delete';

/** A deleted draft leaves nothing behind (MT-35, check 9). */

vi.mock('server-only', () => ({}));

const NOW = new Date('2027-01-01T06:30:00.000Z');
const LATER = new Date(NOW.getTime() + DRAFT_TTL_MS + 1);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
let folder = '';
let rep = '';

beforeEach(async () => {
  await openStorage('the JSON file');
  folder = dirname(process.env.ORDERS_DATA_FILE ?? '');
  vi.stubEnv('PLAYS_DATA_FILE', join(folder, 'plays.json'));
  vi.stubEnv('PHOTOS_DIR', join(folder, 'photos'));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await getRepsRepository().add({ channel: 'email', value: 'ravi@team.in' }, 'Ravi', NOW);
  rep = (await getRepsRepository().list())[0].userId;
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeStorage();
});

/** A draft with everything a rep can put in one. */
async function fullDraft(name: string): Promise<{ readonly id: string; readonly tv: string; readonly photo: string }> {
  const { id } = await getRepsRepository().start(rep, name, NOW);
  let count = 0;
  const menu = sampleMenu(NOW, () => `${name}-${(count += 1)}`);
  const photo = await getPhotoStore().save(PNG);
  const itemId = menu.categories[0].items[0].id;
  await getMenusRepository().update(id, () => setPhoto(menu, itemId, photo, NOW).menu, NOW);
  await getPromosRepository().create(id, { template: 'combo', dishes: [{ itemId, size: '' }], dealPaise: 3000, headline: 'Deal', line: '', festival: null, link: null, startsAt: null, endsAt: null, daypart: null, countdown: false }, NOW);
  await getOrderingRepository().get(id);
  const screens = getScreensRepository();
  const { screen, link, token } = await screens.createScreen(id, { name: 'Counter TV', layout: 'split', theme: 'paper', language: 'en' }, NOW);
  await getPlaysRepository().save([{ restaurantId: id, screenId: screen.id, linkId: link.id, linkMadeAt: link.createdAt, run: 'a'.repeat(32), hour: '2027-01-01T06:00:00.000Z', slides: { 'promo:x': [3, 21] } }]);
  const { code } = await screens.startPairing(NOW);
  await screens.claimPairing(code, id, screen.id, NOW);
  return { id, tv: token, photo };
}
const everything = async (): Promise<string> => (await Promise.all((await readdir(folder)).filter((name) => name.endsWith('.json')).map((name) => readFile(join(folder, name), 'utf8')))).join('\n');

it('goes after 7 days with its menu, photos, promos, TVs and what they played, while one handed over keeps them all', async () => {
  const [old, given] = [await fullDraft('Old'), await fullDraft('Given')];
  await getRepsRepository().handOver(rep, given.id, { channel: 'email', value: 'owner@cafe.in' }, NOW);
  expect(await loadLiveScreen(old.tv, NOW)).not.toBeNull();
  const before = await everything();
  expect(before.split(old.id).length).toBeGreaterThan(6);

  await deleteOldDrafts(LATER);
  const after = await everything();
  expect(after).not.toContain(old.id);
  expect(after.split(given.id).length).toBe(before.split(given.id).length);
  expect(await getPhotoStore().read(old.photo)).toBeNull();
  expect(await getPhotoStore().read(given.photo)).not.toBeNull();
  expect(await loadLiveScreen(old.tv, LATER)).toBeNull();
  // Its TVs are told so for certain: without that they play on with the last menu.
  expect(await getScreensRepository().wasRemoved(old.tv)).toBe(true);
  expect(await getScreensRepository().wasRemoved(given.tv)).toBe(false);
  expect((await loadLiveScreen(given.tv, LATER))?.bundle.restaurant.name).toBe('Given');
});

it('is closed at once and finished the next hour when deleting fails halfway, without keeping the others', async () => {
  const [first, second] = [await fullDraft('First'), await fullDraft('Second')];
  const remove = vi.spyOn(FilePhotoStore.prototype, 'remove').mockImplementation(async (photo) => {
    if (photo === first.photo) throw new Error('No space');
  });
  await expect(deleteOldDrafts(LATER)).rejects.toThrow('1 old drafts');
  expect(await getRepsRepository().open(rep, first.id)).toBe(false);
  expect((await getAccountsRepository().read()).restaurants.map(({ id }) => id)).toEqual([first.id]);
  expect(await everything()).not.toContain(`"${second.id}":`);
  remove.mockRestore();
  await deleteOldDrafts(LATER);
  expect((await getAccountsRepository().read()).restaurants).toEqual([]);
  expect(await getPhotoStore().read(first.photo)).toBeNull();
});
