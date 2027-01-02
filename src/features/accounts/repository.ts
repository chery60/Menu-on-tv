import { randomInt, randomUUID } from 'node:crypto';
import { dataFilePath } from '@/lib/data-path';
import { openDocumentStore, type DocumentStore } from '@/lib/document-store';
import { generateToken, hashSecret, secretMatches } from '@/features/screens/tokens';
import type { Identifier } from './identifier';
import type { Who } from './permissions';
import { roleOf, storedAs, type Role } from './roles';
import {
  accountsFileSchema,
  DEFAULT_TIME_ZONE,
  inviteSchema,
  memberSchema,
  restaurantSchema,
  userSchema,
  type AccountsFile,
  type Invite,
  type Look,
  type Member,
  type Restaurant,
  type RestaurantInput,
  type User,
} from './schema';

/** Storage boundary for people, their sign-in codes and sessions, restaurants and who works at each. */

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_AFTER_MS = 30 * 1000;
export const MAX_SENDS_PER_HOUR = 5;
/** Cap on codes waiting to be typed, so the public sign-in form can't grow the file without bound. */
export const MAX_PENDING_CODES = 2000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_SESSIONS_PER_USER = 10;
export const MAX_PEOPLE = 20;
const HOUR_MS = 60 * 60 * 1000;

export class AccountsLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountsLimitError';
  }
}

export type StartResult =
  | { readonly status: 'sent'; readonly challengeId: string; readonly code: string; readonly expiresAt: string; readonly resendAt: string }
  | { readonly status: 'wait'; readonly retryAfterSeconds: number };

export type VerifyResult =
  | { readonly status: 'signed-in'; readonly token: string; readonly userId: string; readonly expiresAt: string }
  | { readonly status: 'wrong'; readonly attemptsLeft: number }
  | { readonly status: 'expired' }
  | { readonly status: 'locked' };

export interface Access {
  readonly user: User;
  readonly restaurant: Restaurant | null;
  readonly role: Who | null;
  /** What this restaurant calls them, or null when nobody has said yet (MT-118). */
  readonly name: string | null;
  /** They are in with a PIN at this shared counter, not signed in. */
  readonly counterId?: string;
}

/** Someone with what they are, instead of how it is saved. */
type WithRole<T extends Member | Invite> = Omit<T, 'role' | 'job'> & { readonly role: Role };

export interface TeamMember extends WithRole<Member> {
  readonly phone: string | null;
  readonly email: string | null;
}

export type AddPersonResult = 'added' | 'invited' | 'already';
/** `no-sign-in`: someone added only at the counter can't be an owner, who needs a number or an email to sign in with. */
export type ChangePersonResult = 'changed' | 'last-owner' | 'no-sign-in' | 'unknown';
export type RemovePersonResult = 'removed' | 'last-owner' | 'unknown';

function emptyFile(): AccountsFile {
  return { version: 1, users: [], sessions: [], codes: [], sends: [], restaurants: [], members: [], invites: [] };
}

const isLive = (expiresAt: string, now: Date): boolean => Date.parse(expiresAt) > now.getTime();
/** Salted with the challenge id, so the same code twice never gives the same hash. */
const codeSecret = (challengeId: string, code: string): string => `${challengeId}:${code}`;
const generateCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const matchesUser = (user: User, { channel, value }: Identifier): boolean => (channel === 'phone' ? user.phone === value : user.email === value);

/** Drops expired codes and sessions, and send records older than an hour. */
function prune(file: AccountsFile, now: Date): AccountsFile {
  const hourAgo = now.getTime() - HOUR_MS;
  return {
    ...file,
    codes: file.codes.filter((code) => isLive(code.expiresAt, now)),
    sessions: file.sessions.filter((session) => isLive(session.expiresAt, now)),
    sends: file.sends.filter((send) => Date.parse(send.at) > hourAgo),
  };
}

/** A restaurant with only the fields we know: the file may hold more. */
export function knownRestaurant(file: AccountsFile, restaurantId: string): Restaurant | null {
  const restaurant = file.restaurants.find((entry) => entry.id === restaurantId);
  return restaurant ? restaurantSchema.parse(restaurant) : null;
}

/** What a newer version said about someone when it invited them, which goes along when they join. */
const unknownIn = (invite: Invite): object => Object.fromEntries(Object.entries(invite).filter(([field]) => !(field in inviteSchema.shape)));

function withRole<T extends Member | Invite>({ role, job, ...person }: T): WithRole<T> {
  return { ...person, role: roleOf({ role, job }) };
}

/** The restaurant a person works at. shortcut: the first one they joined; add a switcher when people work at two. */
function firstMembership(file: AccountsFile, userId: string): Member | null {
  return file.members.filter((member) => member.userId === userId).sort((a, b) => a.addedAt.localeCompare(b.addedAt))[0] ?? null;
}

const isOpenDraft = ({ field }: Pick<Restaurant, 'field'>): boolean => field?.handedOverAt === null && !field.isGoing;

/** A rep's own draft that isn't handed over yet (MT-35). */
export const isDraftOf = (repId: string, { field }: Restaurant): boolean => field?.repId === repId && isOpenDraft({ field });

/** What a rep is in: the draft they opened last, while it is still theirs. Everything a rep may do hangs on this one check. */
function repAccess(file: AccountsFile, user: User): Access {
  const open = file.restaurants.find((restaurant) => restaurant.id === user.rep?.draftId && isDraftOf(user.id, restaurant));
  return { user: userSchema.parse(user), restaurant: open ? restaurantSchema.parse(open) : null, role: open ? 'rep' : null, name: null };
}

function toAccess(file: AccountsFile, userId: string, membership: Member | null): Access | null {
  const user = file.users.find((entry) => entry.id === userId);
  if (!user) return null;
  if (user.rep) return repAccess(file, user);
  const restaurant = membership ? knownRestaurant(file, membership.restaurantId) : null;
  return { user: userSchema.parse(user), restaurant, role: restaurant && membership ? roleOf(membership) : null, name: restaurant ? (membership?.name ?? null) : null };
}

const countPeople = (file: AccountsFile, restaurantId: string): number => [...file.members, ...file.invites].filter((person) => person.restaurantId === restaurantId).length;
const tooManyPeople = (): AccountsLimitError => new AccountsLimitError(`A restaurant can have up to ${MAX_PEOPLE} people.`);

const IS_A_REP = 'That’s someone on MenuOnTV’s own team, so they can’t join a restaurant. Use another number or email.';

const isLastOwner = (file: AccountsFile, { restaurantId, role }: Member): boolean => role === 'owner' && file.members.filter((member) => member.restaurantId === restaurantId && member.role === 'owner').length <= 1;

export const openAccounts = (filePath: string): DocumentStore<AccountsFile> => openDocumentStore<AccountsFile>({ name: 'accounts', filePath, createInitial: emptyFile, parse: (raw) => accountsFileSchema.parse(raw) });

/** A new restaurant with its first outlet. */
export function newRestaurant(input: RestaurantInput, now: Date): Restaurant {
  const stamp = now.toISOString();
  return {
    id: randomUUID(),
    ...input,
    outlets: [{ id: randomUUID(), name: input.name, city: input.city, timeZone: DEFAULT_TIME_ZONE }],
    fssai: false,
    look: null,
    specialNudgeAnswered: false,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

/** What it is called, on its first outlet too. */
export function renamed(restaurant: Restaurant, input: Partial<RestaurantInput>, now: Date): Restaurant {
  const [first, ...others] = restaurant.outlets;
  const { name = restaurant.name, city = restaurant.city } = input;
  return { ...restaurant, ...input, outlets: [{ ...first, name, city }, ...others], updatedAt: now.toISOString() };
}

export class FileAccountsRepository {
  private readonly store: DocumentStore<AccountsFile>;

  constructor(filePath: string) {
    this.store = openAccounts(filePath);
  }

  async read(): Promise<AccountsFile> {
    return this.store.read();
  }

  /** Makes a code for this address. A new code replaces any older one for the same address. */
  async startSignIn(identifier: Identifier, now: Date): Promise<StartResult> {
    let result: StartResult = { status: 'wait', retryAfterSeconds: 60 };
    await this.store.update((current) => {
      const file = prune(current, now);
      const sends = file.sends.filter((send) => send.destination === identifier.value).map((send) => Date.parse(send.at));
      const last = Math.max(0, ...sends);
      if (last + RESEND_AFTER_MS > now.getTime()) {
        result = { status: 'wait', retryAfterSeconds: Math.ceil((last + RESEND_AFTER_MS - now.getTime()) / 1000) };
        return file;
      }
      if (sends.length >= MAX_SENDS_PER_HOUR) {
        result = { status: 'wait', retryAfterSeconds: Math.ceil((Math.min(...sends) + HOUR_MS - now.getTime()) / 1000) };
        return file;
      }
      if (file.codes.length >= MAX_PENDING_CODES) throw new AccountsLimitError('Lots of people are signing in right now. Try again in a minute.');
      const challengeId = randomUUID();
      const code = generateCode();
      const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString();
      result = { status: 'sent', challengeId, code, expiresAt, resendAt: new Date(now.getTime() + RESEND_AFTER_MS).toISOString() };
      return {
        ...file,
        codes: [
          ...file.codes.filter((entry) => entry.destination !== identifier.value),
          { id: challengeId, channel: identifier.channel, destination: identifier.value, codeHash: hashSecret(codeSecret(challengeId, code)), attempts: 0, createdAt: now.toISOString(), expiresAt },
        ],
        sends: [...file.sends, { destination: identifier.value, at: now.toISOString() }],
      };
    });
    return result;
  }

  /** Checks a typed code. The right code signs the person in, creating their account and joining any invites. */
  async verifySignIn(challengeId: string, code: string, now: Date): Promise<VerifyResult> {
    let result: VerifyResult = { status: 'expired' };
    await this.store.update((current) => {
      const file = prune(current, now);
      const challenge = file.codes.find((entry) => entry.id === challengeId);
      if (!challenge) return file;
      const rest = file.codes.filter((entry) => entry.id !== challengeId);
      if (!/^\d{6}$/.test(code) || !secretMatches(codeSecret(challengeId, code), challenge.codeHash)) {
        const attempts = challenge.attempts + 1;
        if (attempts >= MAX_CODE_ATTEMPTS) {
          result = { status: 'locked' };
          return { ...file, codes: rest };
        }
        result = { status: 'wrong', attemptsLeft: MAX_CODE_ATTEMPTS - attempts };
        return { ...file, codes: [...rest, { ...challenge, attempts }] };
      }

      const identifier: Identifier = { channel: challenge.channel, value: challenge.destination };
      const existing = file.users.find((user) => matchesUser(user, identifier));
      const user: User = existing ?? {
        id: randomUUID(),
        phone: identifier.channel === 'phone' ? identifier.value : null,
        email: identifier.channel === 'email' ? identifier.value : null,
        createdAt: now.toISOString(),
      };
      const invites = file.invites.filter((invite) => invite.destination === identifier.value);
      const joined: Member[] = invites
        .filter((invite) => !file.members.some((member) => member.userId === user.id && member.restaurantId === invite.restaurantId))
        .map((invite) => ({ ...unknownIn(invite), restaurantId: invite.restaurantId, userId: user.id, role: invite.role, job: invite.job, name: invite.name, addedAt: now.toISOString() }));
      const token = generateToken();
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
      const own = file.sessions.filter((session) => session.userId === user.id).slice(-(MAX_SESSIONS_PER_USER - 1));
      result = { status: 'signed-in', token, userId: user.id, expiresAt };
      return {
        ...file,
        codes: rest,
        users: existing ? file.users : [...file.users, user],
        invites: file.invites.filter((invite) => invite.destination !== identifier.value),
        members: [...file.members, ...joined],
        sessions: [
          ...file.sessions.filter((session) => session.userId !== user.id),
          ...own,
          { tokenHash: hashSecret(token), userId: user.id, createdAt: now.toISOString(), expiresAt },
        ],
      };
    });
    return result;
  }

  /** Who a session token belongs to and the restaurant they work at, or null for an unknown or expired session. */
  async access(token: string, now: Date): Promise<Access | null> {
    const file = await this.store.read();
    const session = file.sessions.find((entry) => secretMatches(token, entry.tokenHash));
    if (!session || !isLive(session.expiresAt, now)) return null;
    return toAccess(file, session.userId, firstMembership(file, session.userId));
  }

  /** The same for someone at one restaurant, who joined it at that moment. Null for someone who left, also when they came back since. */
  async memberAccess(restaurantId: string, userId: string, since: string): Promise<Access | null> {
    const file = await this.store.read();
    const membership = file.members.find((member) => member.restaurantId === restaurantId && member.userId === userId && member.addedAt === since);
    return membership ? toAccess(file, userId, membership) : null;
  }

  async endSession(token: string): Promise<void> {
    const tokenHash = hashSecret(token);
    await this.store.update((file) => (file.sessions.some((session) => session.tokenHash === tokenHash) ? { ...file, sessions: file.sessions.filter((session) => session.tokenHash !== tokenHash) } : file));
  }

  async restaurant(restaurantId: string): Promise<Restaurant | null> {
    return knownRestaurant(await this.store.read(), restaurantId);
  }

  /** A person's own restaurant, with its first outlet. v0 allows one restaurant per account. */
  async createRestaurant(userId: string, input: RestaurantInput, now: Date): Promise<Restaurant> {
    let created: Restaurant | null = null;
    await this.store.update((file) => {
      const user = file.users.find((entry) => entry.id === userId);
      if (!user) throw new AccountsLimitError('Sign in again, then try again.');
      if (user.rep) throw new AccountsLimitError('You’re on MenuOnTV’s own team. Start a demo instead.');
      if (file.members.some((member) => member.userId === userId)) throw new AccountsLimitError('You already have a restaurant on MenuOnTV.');
      const restaurant = newRestaurant(input, now);
      created = restaurant;
      return { ...file, restaurants: [...file.restaurants, restaurant], members: [...file.members, { restaurantId: restaurant.id, userId, role: 'owner', addedAt: restaurant.createdAt }] };
    });
    if (!created) throw new Error('Creating the restaurant finished without one.');
    return created;
  }

  async updateRestaurant(restaurantId: string, input: RestaurantInput, now: Date): Promise<Restaurant | null> {
    const file = await this.store.update((current) => ({
      ...current,
      restaurants: current.restaurants.map((restaurant) => (restaurant.id === restaurantId ? renamed(restaurant, input, now) : restaurant)),
    }));
    return knownRestaurant(file, restaurantId);
  }

  /** Changes one of a restaurant's settings, or returns null when there's no such restaurant. */
  private async change(restaurantId: string, patch: Partial<Pick<Restaurant, 'fssai' | 'look' | 'specialNudgeAnswered'>>, now: Date): Promise<Restaurant | null> {
    const file = await this.store.update((current) => ({
      ...current,
      restaurants: current.restaurants.map((restaurant) => (restaurant.id === restaurantId ? { ...restaurant, ...patch, updatedAt: now.toISOString() } : restaurant)),
    }));
    return knownRestaurant(file, restaurantId);
  }

  /** Turns calories and allergens on the TVs on or off (MT-29). The calories and allergens stay in the menu either way. */
  async setFssai(restaurantId: string, on: boolean, now: Date): Promise<Restaurant | null> {
    return this.change(restaurantId, { fssai: on }, now);
  }

  /** Keeps the look picked while getting started (MT-34). Screens already made keep their own look. */
  async setLook(restaurantId: string, look: Look, now: Date): Promise<Restaurant | null> {
    return this.change(restaurantId, { look }, now);
  }

  /** Records that the owner answered "Add today's special?" (MT-34), either way, so it never shows again. */
  async answerSpecialNudge(restaurantId: string, now: Date): Promise<Restaurant | null> {
    return this.change(restaurantId, { specialNudgeAnswered: true }, now);
  }

  async team(restaurantId: string): Promise<{ readonly members: readonly TeamMember[]; readonly invites: readonly WithRole<Invite>[] }> {
    const file = await this.store.read();
    const members = file.members
      .filter((member) => member.restaurantId === restaurantId)
      .map((member) => {
        const user = file.users.find((entry) => entry.id === member.userId);
        return { ...withRole(memberSchema.parse(member)), phone: user?.phone ?? null, email: user?.email ?? null };
      });
    return { members, invites: file.invites.filter((invite) => invite.restaurantId === restaurantId).map((invite) => withRole(inviteSchema.parse(invite))) };
  }

  /** Adds someone by mobile or email. People who already have an account join now; others join when they first sign in. */
  async addPerson(restaurantId: string, identifier: Identifier, role: Role, now: Date, name?: string): Promise<AddPersonResult> {
    let result: AddPersonResult = 'already';
    await this.store.update((file) => {
      const user = file.users.find((entry) => matchesUser(entry, identifier));
      if (user?.rep) throw new AccountsLimitError(IS_A_REP);
      if (user && file.members.some((member) => member.userId === user.id && member.restaurantId === restaurantId)) return file;
      if (file.invites.some((invite) => invite.restaurantId === restaurantId && invite.destination === identifier.value)) return file;
      if (countPeople(file, restaurantId) >= MAX_PEOPLE) throw tooManyPeople();
      if (user) {
        result = 'added';
        return { ...file, members: [...file.members, { restaurantId, userId: user.id, ...storedAs(role), name, addedAt: now.toISOString() }] };
      }
      result = 'invited';
      const invite: Invite = { id: randomUUID(), restaurantId, channel: identifier.channel, destination: identifier.value, ...storedAs(role), name, createdAt: now.toISOString() };
      return { ...file, invites: [...file.invites, invite] };
    });
    return result;
  }

  /**
   * Adds someone who only uses the shared counter: no number or email, so no way to sign in, and never an owner. Gives back
   * their user id, or null when someone here has that name already: the counter shows nothing else.
   */
  async addAtCounter(restaurantId: string, name: string, role: Exclude<Role, 'owner'>, now: Date): Promise<string | null> {
    let added: string | null = null;
    await this.store.update((file) => {
      added = null;
      const sameName = (person: Member | Invite): boolean => person.restaurantId === restaurantId && person.name?.toLowerCase() === name.toLowerCase();
      if (file.members.some(sameName) || file.invites.some(sameName)) return file;
      if (countPeople(file, restaurantId) >= MAX_PEOPLE) throw tooManyPeople();
      const addedAt = now.toISOString();
      const user: User = { id: randomUUID(), phone: null, email: null, createdAt: addedAt };
      added = user.id;
      return { ...file, users: [...file.users, user], members: [...file.members, { restaurantId, userId: user.id, ...storedAs(role), name, addedAt }] };
    });
    return added;
  }

  /**
   * Changes what this restaurant calls someone, what they are, or both at once: a member by their user id, or an invite
   * by its own. The last owner stays one, checked in the same write, so two owners can't each take the other's away.
   */
  async changePerson(restaurantId: string, id: string, { name, role }: { readonly name?: string; readonly role?: Role }): Promise<ChangePersonResult> {
    let result: ChangePersonResult = 'unknown';
    const change = { ...(name === undefined ? {} : { name }), ...(role === undefined ? {} : storedAs(role)) };
    await this.store.update((file) => {
      const isMember = (member: Member): boolean => member.restaurantId === restaurantId && member.userId === id;
      const isInvite = (invite: Invite): boolean => invite.restaurantId === restaurantId && invite.id === id;
      const target = file.members.find(isMember);
      if (!target && !file.invites.some(isInvite)) {
        result = 'unknown';
        return file;
      }
      if (role !== undefined && role !== 'owner' && target && isLastOwner(file, target)) {
        result = 'last-owner';
        return file;
      }
      if (role === 'owner' && target && !file.users.some((user) => user.id === id && (user.phone ?? user.email))) {
        result = 'no-sign-in';
        return file;
      }
      result = 'changed';
      return { ...file, members: file.members.map((member) => (isMember(member) ? { ...member, ...change } : member)), invites: file.invites.map((invite) => (isInvite(invite) ? { ...invite, ...change } : invite)) };
    });
    return result;
  }

  /** Takes someone off the restaurant. The last owner can't be removed, so a restaurant is never left without one. */
  async removePerson(restaurantId: string, userId: string): Promise<RemovePersonResult> {
    let result: RemovePersonResult = 'unknown';
    await this.store.update((file) => {
      const target = file.members.find((member) => member.restaurantId === restaurantId && member.userId === userId);
      if (!target) return file;
      if (isLastOwner(file, target)) {
        result = 'last-owner';
        return file;
      }
      result = 'removed';
      return { ...file, members: file.members.filter((member) => !(member.restaurantId === restaurantId && member.userId === userId)) };
    });
    return result;
  }

  async cancelInvite(restaurantId: string, inviteId: string): Promise<boolean> {
    let removed = false;
    await this.store.update((file) => {
      removed = file.invites.some((invite) => invite.id === inviteId && invite.restaurantId === restaurantId);
      return removed ? { ...file, invites: file.invites.filter((invite) => invite.id !== inviteId) } : file;
    });
    return removed;
  }
}

export const accountsFile = (): string => dataFilePath('accounts.json', process.env.ACCOUNTS_DATA_FILE);

export function getAccountsRepository(): FileAccountsRepository {
  return new FileAccountsRepository(accountsFile());
}
