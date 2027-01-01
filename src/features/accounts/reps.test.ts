import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import type { Identifier } from './identifier';
import { getAccountsRepository } from './repository';
import { DRAFT_TTL_MS, getRepsRepository, MAX_DRAFTS } from './reps';

/** The field team and their drafts (MT-35): who can be a rep, and what a rep is in. */

vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const NOW = new Date('2027-01-01T06:30:00.000Z');
const RAVI: Identifier = { channel: 'phone', value: '+919876500007' };
const TARA: Identifier = { channel: 'email', value: 'tara@team.in' };
const OWNER: Identifier = { channel: 'email', value: 'owner@cafe.in' };

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('reps, on %s', (store) => {
  const accounts = () => getAccountsRepository();
  const reps = () => getRepsRepository();
  const signIn = async (identifier: Identifier) => {
    const started = await accounts().startSignIn(identifier, NOW);
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts().verifySignIn(started.challengeId, started.code, NOW);
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    return verified;
  };
  const newRep = async (identifier: Identifier) => {
    await reps().add(identifier, 'Ravi', NOW);
    return signIn(identifier);
  };
  const cafe = async () => accounts().createRestaurant((await signIn(OWNER)).userId, { name: 'Chai Point', city: 'Indiranagar', tagline: '' }, NOW);

  beforeEach(() => openStorage(store));
  afterEach(closeStorage);

  it('makes a rep of someone before their first sign-in and after it, once', async () => {
    expect(await reps().add(RAVI, 'Ravi', NOW)).toBe('added');
    const { token, userId } = await signIn(RAVI);
    expect(await accounts().access(token, NOW)).toMatchObject({ user: { id: userId, rep: { name: 'Ravi' } }, restaurant: null, role: null });
    expect(await reps().add(RAVI, 'Ravi', NOW)).toBe('already');
    await signIn(TARA);
    expect(await reps().add(TARA, 'Tara', NOW)).toBe('added');
    expect((await accounts().read()).users).toHaveLength(2);
  });

  it('refuses someone who owns, works at or is invited to a restaurant, and never lets a rep into one', async () => {
    const { id } = await cafe();
    expect(await reps().add(OWNER, 'Owner', NOW)).toBe('has-restaurant');
    await accounts().addPerson(id, TARA, 'cashier', NOW);
    expect(await reps().add(TARA, 'Tara', NOW)).toBe('has-restaurant');
    await signIn(TARA);
    expect(await reps().add(TARA, 'Tara', NOW)).toBe('has-restaurant');

    const { userId } = await newRep(RAVI);
    await expect(accounts().addPerson(id, RAVI, 'owner', NOW)).rejects.toThrow('own team');
    await expect(accounts().createRestaurant(userId, { name: 'Mine', city: 'x', tagline: '' }, NOW)).rejects.toThrow('Start a demo');
    expect((await accounts().read()).restaurants).toHaveLength(1);
  });

  it('puts a rep in the draft they started or opened last, and nobody works at it', async () => {
    const { token, userId } = await newRep(RAVI);
    const first = await reps().start(userId, 'Sharma Sweets', NOW);
    const second = await reps().start(userId, 'Anna Tiffin', new Date(NOW.getTime() + 1_000));
    expect(await accounts().access(token, NOW)).toMatchObject({ role: 'rep', restaurant: { id: second.id } });
    expect(await reps().open(userId, first.id)).toBe(true);
    expect(await accounts().access(token, NOW)).toMatchObject({ role: 'rep', restaurant: { id: first.id, name: 'Sharma Sweets' } });
    expect((await reps().drafts(userId)).map(({ name }) => name)).toEqual(['Anna Tiffin', 'Sharma Sweets']);
    expect((await accounts().team(first.id)).members).toEqual([]);
  });

  it('never opens or renames another rep’s draft, or a restaurant its owner made', async () => {
    const [ravi, tara] = [await newRep(RAVI), await newRep(TARA)];
    const draft = await reps().start(ravi.userId, 'Sharma Sweets', NOW);
    for (const { id } of [draft, await cafe()]) {
      expect(await reps().open(tara.userId, id)).toBe(false);
      expect(await reps().rename(tara.userId, id, 'Taken', NOW)).toBe(false);
    }
    expect(await accounts().access(tara.token, NOW)).toMatchObject({ restaurant: null, role: null });
    expect((await accounts().read()).restaurants.map(({ name }) => name)).toEqual(['Sharma Sweets', 'Chai Point']);
    expect(await reps().rename(ravi.userId, draft.id, 'Sharma’s', NOW)).toBe(true);
    expect(await accounts().restaurant(draft.id)).toMatchObject({ name: 'Sharma’s', outlets: [{ name: 'Sharma’s' }] });
  });

  it('closes a draft to its rep at once when they stop being one', async () => {
    const { token, userId } = await newRep(RAVI);
    const draft = await reps().start(userId, 'Sharma Sweets', NOW);
    expect(await reps().remove(userId)).toBe(true);
    expect(await accounts().access(token, NOW)).toMatchObject({ restaurant: null, role: null });
    expect(await reps().remove(userId)).toBe(false);
    await expect(reps().start(userId, 'Again', NOW)).rejects.toThrow('can’t start demos');
    await reps().add(RAVI, 'Ravi', NOW);
    expect(await reps().open(userId, draft.id)).toBe(true);
    expect(await accounts().access(token, NOW)).toMatchObject({ role: 'rep' });
  });

  it('refuses a 21st open draft, also when two are started at once', async () => {
    const { userId } = await newRep(RAVI);
    for (let count = 1; count < MAX_DRAFTS; count += 1) await reps().start(userId, `Shop ${count}`, NOW);
    const both = await Promise.allSettled([reps().start(userId, 'A', NOW), reps().start(userId, 'B', NOW)]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await reps().drafts(userId)).toHaveLength(MAX_DRAFTS);
  });

  it.each(['before', 'after'])('makes the owner the only one at a draft handed over %s their first sign-in, and closes it to the rep', async (when) => {
    const { token, userId } = await newRep(RAVI);
    const before = when === 'after' ? await signIn(OWNER) : null;
    const draft = await reps().start(userId, 'Sharma Sweets', NOW);
    expect(await reps().handOver(userId, draft.id, OWNER, NOW)).toBe('handed-over');
    expect(await accounts().access(token, NOW)).toMatchObject({ restaurant: null, role: null });
    expect(await reps().drafts(userId)).toEqual([]);
    for (const again of [await reps().open(userId, draft.id), await reps().rename(userId, draft.id, 'Mine', NOW), await reps().close(userId, draft.id)]) expect(again).toBe(false);
    expect(await reps().handOver(userId, draft.id, TARA, NOW)).toBe('not-yours');

    const owner = before ?? (await signIn(OWNER));
    expect(await accounts().access(owner.token, NOW)).toMatchObject({ role: 'owner', restaurant: { id: draft.id, name: 'Sharma Sweets' } });
    expect(await accounts().team(draft.id)).toMatchObject({ members: [{ userId: owner.userId, role: 'owner' }], invites: [] });
    expect(await reps().list()).toMatchObject([{ openDrafts: 0, handedOver: 1 }]);
    expect((await accounts().restaurant(draft.id))?.field).toEqual({ repId: userId, handedOverAt: NOW.toISOString() });
  });

  it('hands nothing to someone who owns, works at or is invited to a restaurant, or to a rep, and only the rep’s own draft', async () => {
    const [ravi, tara] = [await newRep(RAVI), await newRep(TARA)];
    const { id } = await cafe();
    const [cook, waiter]: readonly Identifier[] = [{ channel: 'email', value: 'cook@cafe.in' }, { channel: 'email', value: 'waiter@cafe.in' }];
    for (const person of [cook, waiter]) await accounts().addPerson(id, person, 'kitchen', NOW);
    await signIn(cook);
    const draft = await reps().start(ravi.userId, 'Sharma Sweets', NOW);
    for (const taken of [OWNER, cook, waiter, TARA, RAVI]) expect(await reps().handOver(ravi.userId, draft.id, taken, NOW)).toBe('has-restaurant');
    expect(await reps().handOver(tara.userId, draft.id, { channel: 'email', value: 'new@cafe.in' }, NOW)).toBe('not-yours');
    expect(await reps().handOver(ravi.userId, id, { channel: 'email', value: 'new@cafe.in' }, NOW)).toBe('not-yours');
    expect(await reps().drafts(ravi.userId)).toHaveLength(1);
  });

  it('hands a draft over or deletes it, never both, when the two come at once', async () => {
    const { userId } = await newRep(RAVI);
    const draft = await reps().start(userId, 'Sharma Sweets', NOW);
    const [given, closed] = await Promise.all([reps().handOver(userId, draft.id, OWNER, NOW), reps().close(userId, draft.id)]);
    expect([given === 'handed-over', closed].filter(Boolean)).toHaveLength(1);
  });

  it('closes drafts after 7 days, and never one that was handed over or that an owner made', async () => {
    const { userId } = await newRep(RAVI);
    await cafe();
    const old = await reps().start(userId, 'Old', NOW);
    const given = await reps().start(userId, 'Given', NOW);
    await reps().handOver(userId, given.id, TARA, NOW);
    await reps().start(userId, 'New', new Date(NOW.getTime() + 60_000));
    expect(await reps().closeOld(new Date(NOW.getTime() + DRAFT_TTL_MS - 1))).toEqual([]);
    const then = new Date(NOW.getTime() + DRAFT_TTL_MS);
    expect(await reps().closeOld(then)).toEqual([old.id]);
    // Again, until it is really gone.
    expect(await reps().closeOld(then)).toEqual([old.id]);
    await reps().forget(given.id);
    await reps().forget(old.id);
    expect((await accounts().read()).restaurants.map(({ name }) => name)).toEqual(['Chai Point', 'Given', 'New']);
  });

  it('shows the team each rep with what they made, and never a whole number or address', async () => {
    const { userId } = await newRep(RAVI);
    await reps().add(TARA, 'Tara', NOW);
    await reps().start(userId, 'Sharma Sweets', NOW);
    const list = await reps().list();
    expect(list).toEqual([
      { userId, name: 'Ravi', contact: '•••• 0007', openDrafts: 1, handedOver: 0 },
      { userId: expect.any(String), name: 'Tara', contact: 't•••', openDrafts: 0, handedOver: 0 },
    ]);
  });
});
