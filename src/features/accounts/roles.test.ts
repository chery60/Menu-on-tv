import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import type { Identifier } from './identifier';
import { may, PERMISSIONS, type Permission } from './permissions';
import { getAccountsRepository } from './repository';
import { roleOf, type Role } from './roles';

/** What someone is at a restaurant, how it is saved beside what an older version reads, and changing it (MT-118, ADR-017). */

vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const NOW = new Date('2027-01-01T06:30:00.000Z');
const OWNER: Identifier = { channel: 'phone', value: '+919876500001' };
const ASHA: Identifier = { channel: 'email', value: 'asha@cafe.in' };
const cafe = { name: 'Chai Point', city: 'Indiranagar', tagline: '' };

describe('what someone is', () => {
  it('is their job when they have one, and an owner whatever else is saved', () => {
    expect([roleOf({ role: 'owner' }), roleOf({ role: 'staff' }), roleOf({ role: 'staff', job: 'manager' }), roleOf({ role: 'staff', job: 'cashier' }), roleOf({ role: 'staff', job: 'kitchen' })]).toEqual(['owner', 'staff', 'manager', 'cashier', 'kitchen']);
    expect(roleOf({ role: 'owner', job: 'kitchen' })).toBe('owner');
  });

  it('is the one that may do least for a job this version doesn’t know, never staff or an owner', () => {
    for (const job of ['waiter', 'owner', 'staff', 'Manager', '', null, 3, {}]) expect(roleOf({ role: 'staff', job })).toBe('kitchen');
    const allowed = (role: Role) => Object.keys(PERMISSIONS).filter((name) => may(role, name as Permission));
    for (const role of ['owner', 'manager', 'cashier', 'staff'] as const) expect(allowed(role)).toEqual(expect.arrayContaining(allowed('kitchen')));
  });
});

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('jobs, on %s', (store) => {
  const repo = () => getAccountsRepository();
  const signIn = async (identifier: Identifier) => {
    const started = await repo().startSignIn(identifier, NOW);
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await repo().verifySignIn(started.challengeId, started.code, NOW);
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    return verified;
  };
  const open = async () => {
    const owner = await signIn(OWNER);
    return { owner, id: (await repo().createRestaurant(owner.userId, cafe, NOW)).id };
  };
  const roleNow = async (token: string) => (await repo().access(token, NOW))?.role;

  beforeEach(() => openStorage(store));
  afterEach(closeStorage);

  it.each(['owner', 'manager', 'cashier', 'kitchen', 'staff'] as const)('an invited %s joins as one, and is saved so an older version can read it', async (role) => {
    const { id } = await open();
    expect(await repo().addPerson(id, ASHA, role, NOW, 'Asha')).toBe('invited');
    expect((await repo().team(id)).invites).toMatchObject([{ role }]);
    const { token } = await signIn(ASHA);
    expect(await roleNow(token)).toBe(role);
    const { members } = await repo().team(id);
    expect(members[1]).toMatchObject({ role, name: 'Asha' });
    expect(members[1]).not.toHaveProperty('job');
    const saved = (await repo().read()).members[1];
    expect(['owner', 'staff']).toContain(saved.role);
    expect(saved.job).toBe(['owner', 'staff'].includes(role) ? undefined : role);
  });

  it('someone with an account already gets the job at once', async () => {
    const { token } = await signIn(ASHA);
    const { id } = await open();
    expect(await repo().addPerson(id, ASHA, 'cashier', NOW)).toBe('added');
    expect(await roleNow(token)).toBe('cashier');
  });

  it('a change counts at once, keeps the rest, and leaves no old job behind', async () => {
    const { id } = await open();
    await repo().addPerson(id, ASHA, 'cashier', NOW, 'Asha');
    const { token, userId } = await signIn(ASHA);
    const [, before] = (await repo().team(id)).members;
    for (const role of ['manager', 'owner', 'kitchen'] as const) {
      expect(await repo().changePerson(id, userId, { role })).toBe('changed');
      expect(await roleNow(token)).toBe(role);
      expect((await repo().team(id)).members[1]).toEqual({ ...before, role });
    }
    expect(await repo().changePerson(id, userId, { name: 'Asha K', role: 'manager' })).toBe('changed');
    expect((await repo().team(id)).members[1]).toEqual({ ...before, name: 'Asha K', role: 'manager' });
    // A name alone leaves the job, and an owner leaves none for an older version to bring back.
    await repo().changePerson(id, userId, { name: 'Asha' });
    expect(await roleNow(token)).toBe('manager');
    await repo().changePerson(id, userId, { role: 'owner' });
    expect((await repo().read()).members[1].job).toBeUndefined();
  });

  it('someone invited can be given another job before they join', async () => {
    const { id } = await open();
    await repo().addPerson(id, ASHA, 'cashier', NOW);
    const [invite] = (await repo().team(id)).invites;
    expect(await repo().changePerson(id, invite.id, { role: 'kitchen' })).toBe('changed');
    expect(await roleNow((await signIn(ASHA)).token)).toBe('kitchen');
  });

  it('the last owner stays one, also when two owners make each other something else at the same moment', async () => {
    const { owner, id } = await open();
    expect(await repo().changePerson(id, owner.userId, { name: 'Ravi', role: 'manager' })).toBe('last-owner');
    expect((await repo().team(id)).members[0]).toMatchObject({ role: 'owner' });
    expect((await repo().team(id)).members[0].name).toBeUndefined();
    await repo().addPerson(id, ASHA, 'owner', NOW);
    const { userId } = await signIn(ASHA);
    const results = await Promise.all([repo().changePerson(id, owner.userId, { role: 'cashier' }), repo().changePerson(id, userId, { role: 'cashier' })]);
    expect(results.toSorted()).toEqual(['changed', 'last-owner']);
    expect((await repo().team(id)).members.filter(({ role }) => role === 'owner')).toHaveLength(1);
  });

  it('an invited owner who hasn’t joined doesn’t count as one', async () => {
    const { owner, id } = await open();
    await repo().addPerson(id, ASHA, 'owner', NOW);
    expect(await repo().changePerson(id, owner.userId, { role: 'manager' })).toBe('last-owner');
    expect(await repo().removePerson(id, owner.userId)).toBe('last-owner');
  });

  it('a person of another restaurant can’t be changed', async () => {
    const { id } = await open();
    const other = await signIn(ASHA);
    await repo().createRestaurant(other.userId, cafe, NOW);
    expect(await repo().changePerson(id, other.userId, { role: 'kitchen' })).toBe('unknown');
    expect(await roleNow(other.token)).toBe('owner');
  });
});
