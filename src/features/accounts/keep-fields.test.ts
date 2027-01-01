import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { openDocumentStore } from '@/lib/document-store';
import type { Identifier } from './identifier';
import { getAccountsRepository } from './repository';

/** A newer version may keep more about people than this one knows. This one must give it back as it was (ADR-017). */

vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const NOW = new Date('2027-01-01T06:30:00.000Z');
const AT = '2026-12-30T06:30:00.000Z';
const owner: Identifier = { channel: 'phone', value: '+919876500001' };
const cook: Identifier = { channel: 'phone', value: '+919876500002' };
const invited: Identifier = { channel: 'email', value: 'asha@cafe.in' };
const HASH = 'a'.repeat(64);

const fileFromLater = () => ({
  version: 1,
  counters: [{ id: 'k1', secret: 'x-counter' }],
  users: [
    { id: 'u1', phone: owner.value, email: null, createdAt: AT, extra: 'x-owner-user' },
    { id: 'u2', phone: cook.value, email: null, createdAt: AT, extra: 'x-cook-user' },
  ],
  sessions: [{ tokenHash: HASH, userId: 'u2', createdAt: AT, expiresAt: '2027-01-20T00:00:00.000Z', extra: 'x-session' }],
  codes: [],
  sends: [],
  restaurants: [
    { id: 'r1', name: 'Chai Point', tagline: '', city: 'Indiranagar', outlets: [{ id: 'o1', name: 'Chai Point', city: 'Indiranagar', timeZone: 'Asia/Kolkata', extra: 'x-outlet' }], fssai: false, look: { layout: 'split', theme: 'paper', extra: 'x-look' }, specialNudgeAnswered: false, createdAt: AT, updatedAt: AT, extra: 'x-restaurant' },
  ],
  members: [
    { restaurantId: 'r1', userId: 'u1', role: 'owner', addedAt: AT, name: 'n-owner', pin: { hash: 'x-owner-pin' } },
    { restaurantId: 'r1', userId: 'u2', role: 'staff', addedAt: AT, name: 'n-cook', job: 'kitchen' },
  ],
  invites: [{ id: 'i1', restaurantId: 'r1', channel: invited.channel, destination: invited.value, role: 'staff', createdAt: AT, name: 'n-asha', job: 'cashier' }],
});
type Stored = ReturnType<typeof fileFromLater>;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('fields this version doesn’t know, on %s', (store) => {
  const repo = () => getAccountsRepository();
  /** The accounts as they lie in storage. */
  const raw = () => openDocumentStore<unknown>({ name: 'accounts', filePath: process.env.ACCOUNTS_DATA_FILE ?? '', createInitial: fileFromLater, parse: (body) => body });
  const stored = async () => (await raw().read()) as Stored;
  const signIn = async (identifier: Identifier) => {
    const started = await repo().startSignIn(identifier, NOW);
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await repo().verifySignIn(started.challengeId, started.code, NOW);
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    return verified;
  };

  beforeEach(async () => {
    await openStorage(store);
    await raw().update((current) => current);
    expect(await stored()).toEqual(fileFromLater());
  });
  afterEach(closeStorage);

  it('are all still there after signing in, wrong codes and signing out', async () => {
    const started = await repo().startSignIn(cook, NOW);
    if (started.status !== 'sent') throw new Error('expected a code');
    await repo().verifySignIn(started.challengeId, 'nope', NOW);
    const { token } = await signIn(owner);
    await repo().endSession(token);
    const { counters, users, sessions, restaurants, members, invites } = await stored();
    expect({ version: 1, codes: [], sends: [], counters, users, sessions, restaurants, members, invites }).toEqual(fileFromLater());
  });

  it('stay with everyone else as people are invited, accept and are removed, and go with who is removed', async () => {
    const before = fileFromLater();
    await repo().addPerson('r1', { channel: 'phone', value: '+919876500003' }, 'staff', NOW);
    expect(await stored()).toMatchObject({ counters: before.counters, users: before.users, members: before.members, invites: [...before.invites, { destination: '+919876500003' }] });

    const { userId } = await signIn(invited);
    const accepted = await stored();
    expect(accepted.members).toEqual([...before.members, { restaurantId: 'r1', userId, role: 'staff', addedAt: NOW.toISOString(), name: 'n-asha', job: 'cashier' }]);
    expect(accepted.invites).toHaveLength(1);

    expect(await repo().removePerson('r1', 'u2')).toBe('removed');
    const left = await stored();
    expect(left.members).toEqual(accepted.members.filter((member) => member.userId !== 'u2'));
    expect(JSON.stringify(left)).not.toContain('n-cook');
    expect(left).toMatchObject({ counters: before.counters, restaurants: before.restaurants });
  });

  it('stay on the restaurant as its name and settings change', async () => {
    await repo().updateRestaurant('r1', { name: 'Chai Corner', city: 'HSR', tagline: '' }, NOW);
    await repo().setFssai('r1', true, NOW);
    const { restaurants, members } = await stored();
    expect(restaurants).toMatchObject([{ name: 'Chai Corner', fssai: true, extra: 'x-restaurant', outlets: [{ name: 'Chai Corner', extra: 'x-outlet' }] }]);
    expect(members).toEqual(fileFromLater().members);
  });

  it('never leave storage: nothing the rest of the app is given has them', async () => {
    const { token } = await signIn(owner);
    const given = [
      await repo().access(token, NOW),
      await repo().restaurant('r1'),
      await repo().team('r1'),
      await repo().updateRestaurant('r1', { name: 'Chai Corner', city: 'HSR', tagline: '' }, NOW),
      await repo().setFssai('r1', true, NOW),
    ];
    expect(given).toMatchObject([{ role: 'owner', restaurant: { name: 'Chai Point' } }, { name: 'Chai Point' }, { members: [{ userId: 'u1', phone: owner.value }, {}], invites: [{ id: 'i1' }] }, {}, { fssai: true }]);
    // A job is what they are here, never a field of its own beside the role an older version reads.
    expect(given[2]).toMatchObject({ members: [{ role: 'owner' }, { role: 'kitchen' }], invites: [{ role: 'cashier' }] });
    expect(JSON.stringify(given)).not.toMatch(/x-|"job"/);
  });

  it('are kept without letting a wrong known field through', async () => {
    await raw().update(() => ({ ...fileFromLater(), members: [{ ...fileFromLater().members[0], role: 'cashier' }] }));
    await expect(repo().team('r1')).rejects.toThrow();
  });
});
