import { randomUUID } from 'node:crypto';
import { dataFilePath } from '@/lib/data-path';
import { openDocumentStore, type DocumentStore } from '@/lib/document-store';
import { READY_SHOWS_MS } from '@/features/pickup/message';
import { nextName } from './next-name';
import { screensFileSchema, type CalledNumber, type PairedDevice, type Pairing, type Screen, type ScreenInput, type ScreenLink, type ScreensFile } from './schema';
import { generatePairingCode, generateToken, hashSecret, secretMatches } from './tokens';

/** Storage boundary for screens, their TV links and pairing requests. Every owner call is scoped to one restaurant. */

export const PAIRING_TTL_MS = 10 * 60 * 1000;
/** Per restaurant. */
export const MAX_SCREENS = 20;
export const MAX_LINKS_PER_SCREEN = 10;
/** Cap on unclaimed pairing requests, so the public start endpoint can't grow the file without bound. */
export const MAX_PENDING_PAIRINGS = 200;
/** Numbers a restaurant's staff can have up at once. */
export const MAX_CALLED = 50;

/** A TV that was off for longer than this after it was removed isn't told so: it plays its last menu until someone pairs it again. */
const REMEMBER_REMOVED_MS = 365 * 24 * 60 * 60 * 1000;

export interface IssuedToken {
  readonly screen: Screen;
  readonly link: ScreenLink;
  /** Shown once. Only its hash is stored. */
  readonly token: string;
}

export interface ResolvedScreen {
  readonly screen: Screen;
  readonly link: ScreenLink;
  /** The numbers this restaurant's staff called, old ones perhaps included. */
  readonly called: readonly CalledNumber[];
}

export type CallResult = 'called' | 'full' | 'no-tv';

export type ClaimResult = 'claimed' | 'unknown' | 'expired' | 'already-claimed' | 'no-screen' | 'too-many-links';
export type CollectResult =
  | { readonly status: 'waiting' }
  | { readonly status: 'paired'; readonly token: string }
  /** The code was claimed for a kitchen display or a kiosk, which the caller now adds. */
  | { readonly status: 'device'; readonly device: PairedDevice }
  | { readonly status: 'expired' }
  | { readonly status: 'unknown' };

export class ScreensLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScreensLimitError';
  }
}

function emptyFile(): ScreensFile {
  return { version: 2, screens: [], pairings: [] };
}

function newLink(label: string, now: Date): { readonly link: ScreenLink; readonly token: string } {
  const token = generateToken();
  return {
    token,
    link: { id: randomUUID(), label, tokenHash: hashSecret(token), createdAt: now.toISOString(), lastSeenAt: null, lastVersion: null, lastSlide: null },
  };
}

const isClaimed = (pairing: Pairing): boolean => pairing.screenId !== null || pairing.device !== undefined;

const isLive = (expiresAt: string, now: Date): boolean => Date.parse(expiresAt) > now.getTime();

/** Changes one screen, only if it belongs to the restaurant. */
function withScreen(file: ScreensFile, restaurantId: string, screenId: string, change: (screen: Screen) => Screen): ScreensFile {
  return { ...file, screens: file.screens.map((screen) => (screen.id === screenId && screen.restaurantId === restaurantId ? change(screen) : screen)) };
}

const owns = (screen: Screen, restaurantId: string, screenId: string): boolean => screen.id === screenId && screen.restaurantId === restaurantId;

const calledBy = (file: ScreensFile, restaurantId: string): readonly CalledNumber[] => (file.called ?? []).filter((call) => call.restaurantId === restaurantId);

/** Without the numbers no TV shows any more, whichever restaurant's. The same file when there are none. */
function withoutOldCalls(file: ScreensFile, now: Date): ScreensFile {
  const called = file.called?.filter(({ at }) => now.getTime() - Date.parse(at) < READY_SHOWS_MS);
  return called?.length === file.called?.length ? file : { ...file, called };
}

/** Remembers the TV links that `after` no longer has. */
function rememberingRemoved(before: ScreensFile, after: ScreensFile, now: Date): ScreensFile {
  const hashes = (file: ScreensFile): readonly string[] => file.screens.flatMap(({ links }) => links.map(({ tokenHash }) => tokenHash));
  const kept = new Set(hashes(after));
  const gone = hashes(before).filter((hash) => !kept.has(hash));
  if (gone.length === 0) return after;
  const recent = (before.removed ?? []).filter(({ at }) => now.getTime() - Date.parse(at) < REMEMBER_REMOVED_MS);
  return { ...after, removed: [...recent, ...gone.map((tokenHash) => ({ tokenHash, at: now.toISOString() }))] };
}

export class FileScreensRepository {
  private readonly store: DocumentStore<ScreensFile>;

  constructor(filePath: string) {
    this.store = openDocumentStore<ScreensFile>({ name: 'screens', filePath, createInitial: emptyFile, parse: (raw) => screensFileSchema.parse(raw) });
  }

  /** `store.update` for a change that can take a TV's link away. */
  private async updateLinks(now: Date, change: (file: ScreensFile) => ScreensFile): Promise<void> {
    await this.store.update((file) => rememberingRemoved(file, change(file), now));
  }

  async read(): Promise<ScreensFile> {
    return this.store.read();
  }

  async listScreens(restaurantId: string): Promise<readonly Screen[]> {
    return (await this.store.read()).screens.filter((screen) => screen.restaurantId === restaurantId);
  }

  /** A new screen with its first TV link, shown once to open on the TV. */
  async createScreen(restaurantId: string, input: ScreenInput, now: Date): Promise<IssuedToken> {
    const { link, token } = newLink('First TV', now);
    const screen = await this.addScreen(restaurantId, input, now, [link]);
    return { screen, link, token };
  }

  /** A new screen with no TVs yet, for when the first TV joins by its pairing code. */
  async addScreen(restaurantId: string, input: ScreenInput, now: Date, links: readonly ScreenLink[] = []): Promise<Screen> {
    const screen: Screen = { id: randomUUID(), restaurantId, ...input, links: [...links], createdAt: now.toISOString(), updatedAt: now.toISOString() };
    await this.store.update((file) => {
      if (file.screens.filter((entry) => entry.restaurantId === restaurantId).length >= MAX_SCREENS) throw new ScreensLimitError(`You can have up to ${MAX_SCREENS} screens.`);
      return { ...file, screens: [...file.screens, screen] };
    });
    return screen;
  }

  async updateScreen(restaurantId: string, screenId: string, input: ScreenInput, now: Date): Promise<Screen | null> {
    let updated: Screen | null = null;
    await this.store.update((file) =>
      withScreen(file, restaurantId, screenId, (screen) => {
        updated = { ...screen, ...input, updatedAt: now.toISOString() };
        return updated;
      }),
    );
    return updated;
  }

  async removeScreen(restaurantId: string, screenId: string, now = new Date()): Promise<boolean> {
    let removed = false;
    await this.updateLinks(now, (file) => {
      removed = file.screens.some((screen) => owns(screen, restaurantId, screenId));
      return removed ? { ...file, screens: file.screens.filter((screen) => !owns(screen, restaurantId, screenId)) } : file;
    });
    return removed;
  }

  /** Every screen of a restaurant, with its TV links, the codes claimed for them and the numbers called to them. */
  async removeRestaurant(restaurantId: string, now = new Date()): Promise<void> {
    await this.updateLinks(now, (file) => {
      const going = new Set(file.screens.filter((screen) => screen.restaurantId === restaurantId).map(({ id }) => id));
      return {
        ...file,
        screens: file.screens.filter(({ id }) => !going.has(id)),
        pairings: file.pairings.filter(({ screenId }) => screenId === null || !going.has(screenId)),
        called: file.called?.filter((call) => call.restaurantId !== restaurantId),
      };
    });
  }

  /** A fresh token for one TV; the old link stops working at once. Other TVs on the screen keep theirs. */
  async rotateLink(restaurantId: string, screenId: string, linkId: string, now: Date): Promise<IssuedToken | null> {
    let issued: IssuedToken | null = null;
    await this.updateLinks(now, (file) =>
      withScreen(file, restaurantId, screenId, (screen) => {
        const current = screen.links.find((link) => link.id === linkId);
        if (!current) return screen;
        const { link, token } = newLink(current.label, now);
        const replaced = { ...link, id: current.id };
        const next = { ...screen, links: screen.links.map((entry) => (entry.id === linkId ? replaced : entry)), updatedAt: now.toISOString() };
        issued = { screen: next, link: replaced, token };
        return next;
      }),
    );
    return issued;
  }

  async removeLink(restaurantId: string, screenId: string, linkId: string, now: Date): Promise<boolean> {
    let removed = false;
    await this.updateLinks(now, (file) =>
      withScreen(file, restaurantId, screenId, (screen) => {
        removed = screen.links.some((link) => link.id === linkId);
        return removed ? { ...screen, links: screen.links.filter((link) => link.id !== linkId), updatedAt: now.toISOString() } : screen;
      }),
    );
    return removed;
  }

  async resolveToken(token: string): Promise<ResolvedScreen | null> {
    const file = await this.store.read();
    for (const screen of file.screens) {
      const link = screen.links.find((entry) => secretMatches(token, entry.tokenHash));
      if (link) return { screen, link, called: calledBy(file, screen.restaurantId) };
    }
    return null;
  }

  /** Whether this was a TV's link that someone removed or replaced. False for one this data has never had. */
  async wasRemoved(token: string): Promise<boolean> {
    return ((await this.store.read()).removed ?? []).some(({ tokenHash }) => secretMatches(token, tokenHash));
  }

  /** Records that a TV is alive and what it is showing. Returns null for an unknown or revoked link. */
  async recordBeat(token: string, beat: { readonly version: string | null; readonly slide: string | null }, now: Date): Promise<ResolvedScreen | null> {
    const resolved = await this.resolveToken(token);
    if (!resolved) return null;
    let result: ResolvedScreen | null = null;
    await this.store.update((file) =>
      withScreen(withoutOldCalls(file, now), resolved.screen.restaurantId, resolved.screen.id, (screen) => {
        const links = screen.links.map((link) =>
          link.id === resolved.link.id ? { ...link, lastSeenAt: now.toISOString(), lastVersion: beat.version, lastSlide: beat.slide } : link,
        );
        const next = { ...screen, links };
        const link = links.find((entry) => entry.id === resolved.link.id);
        if (link) result = { ...resolved, screen: next, link };
        return next;
      }),
    );
    return result;
  }

  async setReadyNumbers(restaurantId: string, screenId: string, on: boolean, now: Date): Promise<boolean> {
    let found = false;
    await this.store.update((file) =>
      withScreen(file, restaurantId, screenId, (screen) => {
        found = true;
        return { ...screen, readyNumbers: on, updatedAt: now.toISOString() };
      }),
    );
    return found;
  }

  async calledNumbers(restaurantId: string): Promise<readonly CalledNumber[]> {
    return calledBy(await this.store.read(), restaurantId);
  }

  /** Puts a number up from now, also one that is up already. */
  async callNumber(restaurantId: string, number: number, now: Date): Promise<CallResult> {
    let result: CallResult = 'called';
    await this.store.update((current) => {
      const file = withoutOldCalls(current, now);
      const others = (file.called ?? []).filter((call) => call.restaurantId !== restaurantId || call.number !== number);
      if (!file.screens.some((screen) => screen.restaurantId === restaurantId && screen.readyNumbers)) result = 'no-tv';
      else if (others.filter((call) => call.restaurantId === restaurantId).length >= MAX_CALLED) result = 'full';
      return result === 'called' ? { ...file, called: [...others, { restaurantId, number, at: now.toISOString() }] } : current;
    });
    return result;
  }

  async collectNumber(restaurantId: string, number: number): Promise<void> {
    await this.store.update((file) => ({ ...file, called: file.called?.filter((call) => call.restaurantId !== restaurantId || call.number !== number) }));
  }

  async sweepCalled(now: Date): Promise<void> {
    await this.store.update((file) => withoutOldCalls(file, now));
  }

  /** A TV asks to be paired. It keeps the secret; we keep its hash and show the code. */
  async startPairing(now: Date): Promise<{ readonly code: string; readonly deviceSecret: string; readonly expiresAt: string }> {
    const deviceSecret = generateToken();
    let started: { code: string; expiresAt: string } | null = null;
    await this.store.update((file) => {
      const pairings = file.pairings.filter((pairing) => isLive(pairing.expiresAt, now));
      if (pairings.filter((pairing) => !isClaimed(pairing)).length >= MAX_PENDING_PAIRINGS) {
        throw new ScreensLimitError('Too many screens are waiting to pair. Try again in a few minutes.');
      }
      const taken = new Set(pairings.map((pairing) => pairing.code));
      let code = generatePairingCode();
      while (taken.has(code)) code = generatePairingCode();
      const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS).toISOString();
      started = { code, expiresAt };
      return {
        ...file,
        pairings: [...pairings, { code, deviceSecretHash: hashSecret(deviceSecret), createdAt: now.toISOString(), expiresAt, screenId: null }],
      };
    });
    if (!started) throw new Error('Pairing finished without a code.');
    const { code, expiresAt } = started;
    return { code, deviceSecret, expiresAt };
  }

  /** The owner enters the TV's code. Nothing secret is made yet: the TV's link is created when it collects. */
  async claimPairing(code: string, restaurantId: string, screenId: string, now: Date): Promise<ClaimResult> {
    return this.claim(code, { screenId }, now, (file) => {
      const screen = file.screens.find((entry) => owns(entry, restaurantId, screenId));
      if (!screen) return 'no-screen';
      return screen.links.length >= MAX_LINKS_PER_SCREEN ? 'too-many-links' : 'claimed';
    });
  }

  /** The owner enters the code of a screen that becomes a kitchen display or a kiosk. */
  async claimPairingForDevice(code: string, device: PairedDevice, now: Date): Promise<ClaimResult> {
    return this.claim(code, { device }, now, () => 'claimed');
  }

  private async claim(code: string, claimedFor: Pick<Pairing, 'device'> | Pick<Pairing, 'screenId'>, now: Date, check: (file: ScreensFile) => ClaimResult): Promise<ClaimResult> {
    let result: ClaimResult = 'unknown';
    await this.store.update((file) => {
      const pairing = file.pairings.find((entry) => entry.code === code);
      if (!pairing) return file;
      if (!isLive(pairing.expiresAt, now)) result = 'expired';
      else result = isClaimed(pairing) ? 'already-claimed' : check(file);
      if (result !== 'claimed') return file;
      return { ...file, pairings: file.pairings.map((entry) => (entry.code === code ? { ...entry, ...claimedFor } : entry)) };
    });
    return result;
  }

  /**
   * The waiting TV polls with its secret. Once the owner has claimed the code, the TV's link is created
   * here and its token returned once; the pairing request is deleted. No token is ever stored.
   * `onlyFor`: the one restaurant that may have this screen. Claimed by another, it starts over with a new code.
   */
  async collectPairing(code: string, deviceSecret: string, now: Date, onlyFor?: string): Promise<CollectResult> {
    let result: CollectResult = { status: 'unknown' };
    await this.store.update((file) => {
      const pairing = file.pairings.find((entry) => entry.code === code);
      if (!pairing || !secretMatches(deviceSecret, pairing.deviceSecretHash)) return file;
      const rest = file.pairings.filter((entry) => entry.code !== code);
      if (!isLive(pairing.expiresAt, now)) {
        result = { status: 'expired' };
        return { ...file, pairings: rest };
      }
      const screen = file.screens.find((entry) => entry.id === pairing.screenId);
      const claimedFor = pairing.device?.restaurantId ?? screen?.restaurantId;
      if (onlyFor && claimedFor && claimedFor !== onlyFor) {
        result = { status: 'expired' };
        return { ...file, pairings: rest };
      }
      if (pairing.device) {
        result = { status: 'device', device: pairing.device };
        return { ...file, pairings: rest };
      }
      if (!pairing.screenId) {
        result = { status: 'waiting' };
        return file;
      }
      if (!screen || screen.links.length >= MAX_LINKS_PER_SCREEN) {
        // The screen was removed or filled up after the claim: the TV starts over with a new code.
        result = { status: 'expired' };
        return { ...file, pairings: rest };
      }
      const theirs = file.screens.filter((entry) => entry.restaurantId === screen.restaurantId).flatMap(({ links }) => links.map((entry) => entry.label));
      const { link, token } = newLink(nextName('TV', theirs), now);
      result = { status: 'paired', token };
      return {
        ...withScreen(file, screen.restaurantId, screen.id, (entry) => ({ ...entry, links: [...entry.links, link], updatedAt: now.toISOString() })),
        pairings: rest,
      };
    });
    return result;
  }
}

export function getScreensRepository(): FileScreensRepository {
  const filePath = dataFilePath('screens.json', process.env.SCREENS_DATA_FILE);
  return new FileScreensRepository(filePath);
}
