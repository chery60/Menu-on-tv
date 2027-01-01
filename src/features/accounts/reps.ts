import { randomUUID } from 'node:crypto';
import type { DocumentStore } from '@/lib/document-store';
import type { Identifier } from './identifier';
import { accountsFile, AccountsLimitError, isDraftOf, knownRestaurant, matchesUser, newRestaurant, openAccounts, renamed } from './repository';
import type { AccountsFile, Invite, Restaurant, User } from './schema';

/**
 * Storage boundary for the field team and their drafts (MT-35), in the accounts file. A draft is a restaurant nobody works
 * at, marked with the rep who made it. The mark is all that opens it, so handing it over closes it to them at once.
 */

/** Open drafts a rep can have. */
export const MAX_DRAFTS = 20;
/** A draft not handed over by then is deleted. */
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** A rep as the team area shows them: never the whole number or address. */
export interface RepRow {
  readonly userId: string;
  readonly name: string;
  readonly contact: string;
  readonly openDrafts: number;
  readonly handedOver: number;
}

export type AddRepResult = 'added' | 'already' | 'has-restaurant';
export type HandOverResult = 'handed-over' | 'has-restaurant' | 'not-yours';

/** Whether this number or address owns, works at or is invited to a restaurant, or is a rep's: it can't be given one. */
const isTaken = (file: AccountsFile, user: User | undefined, { value }: Identifier): boolean => file.members.some((member) => member.userId === user?.id) || file.invites.some((invite) => invite.destination === value);

/** A number's last four digits, or an email's first letter. */
const maskedContact = ({ phone, email }: User): string => (phone ? `•••• ${phone.slice(-4)}` : `${email?.slice(0, 1) ?? ''}•••`);

export class FileRepsRepository {
  private readonly store: DocumentStore<AccountsFile>;

  constructor(filePath: string) {
    this.store = openAccounts(filePath);
  }

  async list(): Promise<readonly RepRow[]> {
    const { users, restaurants } = await this.store.read();
    return users.flatMap((user) => {
      if (!user.rep) return [];
      const made = restaurants.filter(({ field }) => field?.repId === user.id);
      const openDrafts = made.filter((restaurant) => isDraftOf(user.id, restaurant)).length;
      return [{ userId: user.id, name: user.rep.name, contact: maskedContact(user), openDrafts, handedOver: made.length - openDrafts }];
    });
  }

  /** Makes someone a rep, before or after their first sign-in. Nobody who works at a restaurant, or is invited to one, can be. */
  async add(identifier: Identifier, name: string, now: Date): Promise<AddRepResult> {
    let result: AddRepResult = 'already';
    await this.store.update((file) => {
      const known = file.users.find((user) => matchesUser(user, identifier));
      if (known?.rep) {
        result = 'already';
        return file;
      }
      if (isTaken(file, known, identifier)) {
        result = 'has-restaurant';
        return file;
      }
      result = 'added';
      const rep = { name, addedAt: now.toISOString() };
      if (known) return { ...file, users: file.users.map((user) => (user.id === known.id ? { ...user, rep } : user)) };
      const user: User = { id: randomUUID(), phone: identifier.channel === 'phone' ? identifier.value : null, email: identifier.channel === 'email' ? identifier.value : null, rep, createdAt: now.toISOString() };
      return { ...file, users: [...file.users, user] };
    });
    return result;
  }

  /** They can open nothing from now on. Their drafts stay until they are too old, and what they handed over still counts as theirs. */
  async remove(userId: string): Promise<boolean> {
    let removed = false;
    await this.store.update((file) => {
      removed = file.users.some((user) => user.id === userId && user.rep);
      return removed ? { ...file, users: file.users.map((user) => (user.id === userId ? { ...user, rep: undefined } : user)) } : file;
    });
    return removed;
  }

  /** A rep's open drafts, newest first. */
  async drafts(repId: string): Promise<readonly Restaurant[]> {
    const file = await this.store.read();
    return file.restaurants
      .filter((restaurant) => isDraftOf(repId, restaurant))
      .map(({ id }) => knownRestaurant(file, id))
      .filter((restaurant) => restaurant !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** The draft a rep is in, for their demo TV: null when they are in none, undefined when this is no rep. */
  async showing(repId: string): Promise<Restaurant | null | undefined> {
    const file = await this.store.read();
    const rep = file.users.find((user) => user.id === repId)?.rep;
    if (!rep) return undefined;
    return file.restaurants.some((restaurant) => restaurant.id === rep.draftId && isDraftOf(repId, restaurant)) ? knownRestaurant(file, rep.draftId ?? '') : null;
  }

  /** A new draft, which the rep is in from now on. */
  async start(repId: string, name: string, now: Date): Promise<Restaurant> {
    const draft: Restaurant = { ...newRestaurant({ name, city: '', tagline: '' }, now), field: { repId, handedOverAt: null } };
    await this.store.update((file) => {
      if (!file.users.some((user) => user.id === repId && user.rep)) throw new AccountsLimitError('You can’t start demos any more. Ask the MenuOnTV team.');
      if (file.restaurants.filter((restaurant) => isDraftOf(repId, restaurant)).length >= MAX_DRAFTS) throw new AccountsLimitError(`You have ${MAX_DRAFTS} open demos. Hand one over or delete one first.`);
      return withOpen({ ...file, restaurants: [...file.restaurants, draft] }, repId, draft.id);
    });
    return draft;
  }

  /**
   * Goes into one of their drafts. False when it isn't theirs, or is handed over.
   * shortcut: a rep is in one draft at a time on all their devices, and `guard.ts` turns an older tab away; let it act on
   * the draft in its address when reps work on two at once.
   */
  async open(repId: string, draftId: string): Promise<boolean> {
    let isTheirs = false;
    await this.store.update((file) => {
      isTheirs = file.restaurants.some((restaurant) => restaurant.id === draftId && isDraftOf(repId, restaurant));
      return isTheirs ? withOpen(file, repId, draftId) : file;
    });
    return isTheirs;
  }

  async rename(repId: string, draftId: string, name: string, now: Date): Promise<boolean> {
    let isTheirs = false;
    await this.store.update((file) => {
      isTheirs = file.restaurants.some((restaurant) => restaurant.id === draftId && isDraftOf(repId, restaurant));
      return isTheirs ? { ...file, restaurants: file.restaurants.map((restaurant) => (restaurant.id === draftId ? renamed(restaurant, { name }, now) : restaurant)) } : file;
    });
    return isTheirs;
  }

  /**
   * Gives a draft to its owner, in one write: from then on it is theirs alone, and never a draft again. Someone who has
   * signed in before owns it now; anyone else when they first sign in, as with any invite.
   */
  async handOver(repId: string, draftId: string, identifier: Identifier, now: Date): Promise<HandOverResult> {
    let result: HandOverResult = 'not-yours';
    await this.store.update((file) => {
      result = 'not-yours';
      if (!file.restaurants.some((restaurant) => restaurant.id === draftId && isDraftOf(repId, restaurant))) return file;
      const owner = file.users.find((user) => matchesUser(user, identifier));
      result = 'has-restaurant';
      if (owner?.rep || isTaken(file, owner, identifier)) return file;
      result = 'handed-over';
      const at = now.toISOString();
      const restaurants = file.restaurants.map((restaurant) => (restaurant.id === draftId ? { ...restaurant, field: { repId, ...restaurant.field, handedOverAt: at }, updatedAt: at } : restaurant));
      if (owner) return { ...file, restaurants, members: [...file.members, { restaurantId: draftId, userId: owner.id, role: 'owner', addedAt: at }] };
      const invite: Invite = { id: randomUUID(), restaurantId: draftId, channel: identifier.channel, destination: identifier.value, role: 'owner', createdAt: at };
      return { ...file, restaurants, invites: [...file.invites, invite] };
    });
    return result;
  }

  /** Closes a draft to everyone, so its data can go. False when it isn't this rep's, or is handed over. */
  async close(repId: string, draftId: string): Promise<boolean> {
    return (await this.closeWhere((restaurant) => restaurant.id === draftId && isDraftOf(repId, restaurant))).includes(draftId);
  }

  /** Closes every draft that is too old. Gives back these and any whose deleting didn't finish. */
  async closeOld(now: Date): Promise<readonly string[]> {
    return this.closeWhere(({ field, createdAt }) => field?.handedOverAt === null && Date.parse(createdAt) + DRAFT_TTL_MS <= now.getTime());
  }

  private async closeWhere(goes: (restaurant: Restaurant) => boolean): Promise<readonly string[]> {
    const file = await this.store.update((current) =>
      current.restaurants.some((restaurant) => goes(restaurant) && !restaurant.field?.isGoing)
        ? { ...current, restaurants: current.restaurants.map((restaurant) => (restaurant.field && goes(restaurant) ? { ...restaurant, field: { ...restaurant.field, isGoing: true as const } } : restaurant)) }
        : current,
    );
    return file.restaurants.filter(({ field }) => field?.isGoing).map(({ id }) => id);
  }

  /** The last step of deleting a closed draft. */
  async forget(draftId: string): Promise<void> {
    await this.store.update((file) => ({ ...file, restaurants: file.restaurants.filter((restaurant) => restaurant.id !== draftId || !restaurant.field?.isGoing) }));
  }
}

const withOpen = (file: AccountsFile, repId: string, draftId: string): AccountsFile => ({ ...file, users: file.users.map((user) => (user.id === repId && user.rep ? { ...user, rep: { ...user.rep, draftId } } : user)) });

export function getRepsRepository(): FileRepsRepository {
  return new FileRepsRepository(accountsFile());
}
