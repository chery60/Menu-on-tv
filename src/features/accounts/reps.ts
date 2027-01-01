import { randomUUID } from 'node:crypto';
import type { DocumentStore } from '@/lib/document-store';
import type { Identifier } from './identifier';
import { accountsFile, AccountsLimitError, isDraftOf, knownRestaurant, matchesUser, newRestaurant, openAccounts, renamed } from './repository';
import type { AccountsFile, Restaurant, User } from './schema';

/**
 * Storage boundary for the field team and their drafts (MT-35), in the accounts file. A draft is a restaurant nobody works
 * at, marked with the rep who made it. The mark is all that opens it, so handing it over closes it to them at once.
 */

/** Open drafts a rep can have. */
export const MAX_DRAFTS = 20;

/** A rep as the team area shows them: never the whole number or address. */
export interface RepRow {
  readonly userId: string;
  readonly name: string;
  readonly contact: string;
  readonly openDrafts: number;
  readonly handedOver: number;
}

export type AddRepResult = 'added' | 'already' | 'has-restaurant';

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
      if (file.members.some((member) => member.userId === known?.id) || file.invites.some((invite) => invite.destination === identifier.value)) {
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
   * shortcut: a rep is in one draft at a time on all their devices, so an old tab works on the draft opened last; put the
   * draft in the address when reps work on two at once.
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
}

const withOpen = (file: AccountsFile, repId: string, draftId: string): AccountsFile => ({ ...file, users: file.users.map((user) => (user.id === repId && user.rep ? { ...user, rep: { ...user.rep, draftId } } : user)) });

export function getRepsRepository(): FileRepsRepository {
  return new FileRepsRepository(accountsFile());
}
