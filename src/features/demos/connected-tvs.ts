import { getScreensRepository } from '@/features/screens/repository';

/** A TV that stays with the restaurant when its demo is handed over (MT-35). `disconnectTvAction` takes the two ids. */
export interface ConnectedTv {
  readonly screenId: string;
  readonly linkId: string;
  /** The screen's name, and the TV's on it. */
  readonly screen: string;
  readonly tv: string;
  /** For `tvStatus`. Null: connected, and not heard from yet. */
  readonly lastSeenAt: string | null;
}

export async function connectedTvs(draftId: string): Promise<readonly ConnectedTv[]> {
  const screens = await getScreensRepository().listScreens(draftId);
  return screens.flatMap(({ id, name, links }) => links.map((link) => ({ screenId: id, linkId: link.id, screen: name, tv: link.label, lastSeenAt: link.lastSeenAt })));
}
