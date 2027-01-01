import { describe, expect, it } from 'vitest';
import type { FunnelFile, FunnelRestaurant } from './schema';
import { funnelReport, type FunnelSources } from './sums';

/** Monday 16 November 2026, 10:00 in India. */
const NOW = new Date('2026-11-16T04:30:00.000Z');
const MINUTE = 60 * 1000;

const user = (id: string, createdAt: string) => ({ id, phone: null, email: null, createdAt });
const restaurant = (id: string, name: string, createdAt: string) => ({ id, name, tagline: '', city: 'Pune', outlets: [{ id: `${id}-o`, name, city: 'Pune', timeZone: 'Asia/Kolkata' }], fssai: false, look: null, specialNudgeAnswered: false, createdAt, updatedAt: createdAt });
const member = (restaurantId: string, userId: string, addedAt: string) => ({ restaurantId, userId, role: 'owner' as const, addedAt });
const entry = (fields: Partial<FunnelRestaurant>): FunnelRestaurant => ({ channel: 'own', test: false, steps: {}, active: {}, ...fields });
const link = (createdAt: string) => ({ id: createdAt, label: 'TV 1', tokenHash: 'a'.repeat(64), createdAt, lastSeenAt: null, lastVersion: null, lastSlide: null });

const funnel: FunnelFile = {
  version: 1,
  signups: { u5: '2026-11-15T00:00:00.000Z', u6: '2026-11-15T00:00:00.000Z', u7: '2026-11-15T00:00:00.000Z' },
  restaurants: {
    r1: entry({
      steps: { 'signed-up': '2026-11-10T04:00:00.000Z', 'set-up': '2026-11-10T04:05:00.000Z', menu: '2026-11-10T04:10:00.000Z', tv: '2026-11-10T04:15:00.000Z', 'on-air': '2026-11-10T04:18:00.000Z' },
      active: { '2026-11-11': { change: true }, '2026-11-16': { change: true, quick: true } },
    }),
    r2: entry({ channel: 'rep-1', steps: { 'set-up': '2026-11-12T04:10:00.000Z' }, active: { '2026-11-15': { sale: true } } }),
    r4: entry({ test: true, steps: { 'set-up': '2026-11-14T04:00:00.000Z' }, active: { '2026-11-16': { change: true, quick: true, sale: true } } }),
    gone: entry({ steps: { 'signed-up': '2026-11-14T04:00:00.000Z', 'on-air': '2026-11-14T04:05:00.000Z' } }),
  },
};

const sources: FunnelSources = {
  funnel,
  accounts: {
    users: [user('u1', '2026-11-10T04:00:00.000Z'), user('u2', '2026-11-12T04:00:00.000Z'), user('u3', '2026-09-01T04:00:00.000Z'), user('u4', '2026-11-14T03:00:00.000Z'), user('u5', '2026-11-15T00:00:00.000Z'), user('u6', '2026-11-15T00:00:00.000Z')],
    restaurants: [restaurant('r1', 'Chai Point', '2026-11-10T04:05:00.000Z'), restaurant('r2', 'Dosa Corner', '2026-11-12T04:10:00.000Z'), restaurant('r3', 'Old Cafe', '2026-09-01T04:10:00.000Z'), restaurant('r4', 'Test Kitchen', '2026-11-14T04:00:00.000Z')],
    members: [member('r1', 'u1', '2026-11-10T04:05:00.000Z'), member('r1', 'u6', '2026-11-15T01:00:00.000Z'), member('r2', 'u2', '2026-11-12T04:10:00.000Z'), member('r3', 'u3', '2026-09-01T04:10:00.000Z'), member('r4', 'u4', '2026-11-14T04:00:00.000Z')],
  },
  screens: [
    { restaurantId: 'r1', links: [link('2026-11-10T04:16:00.000Z')] },
    { restaurantId: 'r3', links: [link('2026-09-03T04:00:00.000Z'), link('2026-09-02T04:00:00.000Z')] },
  ],
};

const counts = (report: ReturnType<typeof funnelReport>) => Object.fromEntries(report.steps.map(({ step, count }) => [step, count]));

describe('the funnel', () => {
  it('counts each step for the period, with reaching a step counting the ones before it', () => {
    const report = funnelReport(sources, { now: NOW, days: 7 });
    // Chai Point and Dosa Corner, plus u5 who signed up with no restaurant; not u6 (now staff) or u7 (no account).
    expect(counts(report)).toEqual({ 'signed-up': 3, 'set-up': 2, menu: 1, look: 1, tv: 1, 'on-air': 1, paid: null });
    expect(report.steps.map(({ share }) => share)).toEqual([null, 2 / 3, 0.5, 1, 1, 1, null]);
    expect(report.biggestDrop).toBe('set-up');
  });

  it('gives restaurants from before the funnel the steps their data shows, and the earliest time wins', () => {
    const report = funnelReport(sources, { now: NOW, days: 90 });
    expect(counts(report)).toEqual({ 'signed-up': 4, 'set-up': 3, menu: 2, look: 2, tv: 2, 'on-air': 1, paid: null });
    expect(report.restaurants.find((row) => row.restaurantId === 'r3')).toEqual({ restaurantId: 'r3', name: 'Old Cafe', channel: 'own', ms: null, reached: 'tv', reachedAt: '2026-09-02T04:00:00.000Z', lastUsed: null });
    // Dosa Corner's sign-up comes from its owner's account: two days ago, inside 7 days.
    expect(funnelReport(sources, { now: NOW, days: 7 }).restaurants.map((row) => row.restaurantId)).toContain('r2');
  });

  it('splits by channel, with people who have no restaurant yet counted as on their own', () => {
    expect(counts(funnelReport(sources, { now: NOW, days: 7, channel: 'own' }))).toMatchObject({ 'signed-up': 2, 'set-up': 1 });
    expect(counts(funnelReport(sources, { now: NOW, days: 7, channel: 'rep-1' }))).toMatchObject({ 'signed-up': 1, 'set-up': 1, menu: 0 });
  });

  it('leaves out test restaurants and restaurants no longer in accounts, and lists the tests', () => {
    const report = funnelReport(sources, { now: NOW, days: 7 });
    expect(report.restaurants.map((row) => row.restaurantId)).not.toContain('r4');
    expect(report.restaurants.map((row) => row.restaurantId)).not.toContain('gone');
    expect(report.tests).toEqual([{ restaurantId: 'r4', name: 'Test Kitchen' }]);
  });

  it('leaves out reps and their demos, until a demo is handed over and counts under its rep (MT-35)', () => {
    const made = '2026-11-13T04:00:00.000Z';
    const demo = (handedOverAt: string | null): FunnelSources => ({
      ...sources,
      accounts: {
        ...sources.accounts,
        users: sources.accounts.users.map((one) => (one.id === 'u5' ? { ...one, rep: { name: 'Ravi', addedAt: made } } : one)),
        restaurants: [...sources.accounts.restaurants, { ...restaurant('r5', 'Sharma Sweets', made), field: { repId: 'u5', handedOverAt } }],
      },
    });
    const before = funnelReport(demo(null), { now: NOW, days: 7 });
    expect(counts(before)).toMatchObject({ 'signed-up': 2, 'set-up': 2 });
    expect(before.channels).toEqual(['own', 'rep-1']);
    expect(counts(funnelReport(demo(made), { now: NOW, days: 7, channel: 'u5' }))).toMatchObject({ 'signed-up': 1, 'set-up': 1 });
  });

  it('leaves a demo on air before its new owner first signed in out of the time to first screen, and times one on air after that (MT-35)', () => {
    const made = '2026-11-13T04:00:00.000Z';
    const onAir = Date.parse('2026-11-13T05:00:00.000Z');
    const withDemo = (signedInAt: number | null) => {
      const at = signedInAt === null ? '' : new Date(signedInAt).toISOString();
      const { funnel, accounts } = sources;
      return funnelReport(
        {
          ...sources,
          funnel: { ...funnel, restaurants: { ...funnel.restaurants, r5: entry({ steps: { 'on-air': new Date(onAir).toISOString() } }) } },
          accounts: {
            users: signedInAt === null ? accounts.users : [...accounts.users, user('u8', at)],
            restaurants: [...accounts.restaurants, { ...restaurant('r5', 'Sharma Sweets', made), field: { repId: 'rep-1', handedOverAt: made } }],
            members: signedInAt === null ? accounts.members : [...accounts.members, member('r5', 'u8', at)],
          },
        },
        { now: NOW, days: 7 },
      );
    };
    const timeOf = (report: ReturnType<typeof funnelReport>) => report.restaurants.find(({ restaurantId }) => restaurantId === 'r5')?.ms;
    for (const signedInAt of [null, onAir + 30 * MINUTE]) {
      const report = withDemo(signedInAt);
      // Chai Point's 18 minutes alone.
      expect([timeOf(report), report.medianToFirstScreenMs]).toEqual([null, 18 * MINUTE]);
      expect(report.onAir.map(({ restaurantId }) => restaurantId)).toContain('r5');
    }
    const later = withDemo(onAir - 10 * MINUTE);
    expect([timeOf(later), later.medianToFirstScreenMs]).toEqual([10 * MINUTE, 14 * MINUTE]);
  });

  it('is empty for a period with no restaurants', () => {
    const report = funnelReport({ funnel: { version: 1, signups: {}, restaurants: {} }, accounts: { users: [], restaurants: [], members: [] }, screens: [] }, { now: NOW, days: 30 });
    expect(counts(report)).toEqual({ 'signed-up': 0, 'set-up': 0, menu: 0, look: 0, tv: 0, 'on-air': 0, paid: null });
    expect(report.steps.every(({ share }) => share === null)).toBe(true);
    expect(report.biggestDrop).toBeNull();
    expect(report.medianToFirstScreenMs).toBeNull();
    expect(report.restaurants).toEqual([]);
  });
});

it('says a restaurant that kept a look and went no further stopped there', () => {
  const report = funnelReport({ ...sources, funnel: { ...funnel, restaurants: { r2: entry({ steps: { look: '2026-11-12T04:12:00.000Z' } }) } } }, { now: NOW, days: 7 });
  expect(report.restaurants.find(({ restaurantId }) => restaurantId === 'r2')).toMatchObject({ ms: null, reached: 'look' });
});

it('names every channel whatever is shown, and the last day each restaurant was used', () => {
  const report = funnelReport(sources, { now: NOW, days: 90, channel: 'own' });
  expect(report.channels).toEqual(['own', 'rep-1']);
  expect(report.restaurants.find(({ restaurantId }) => restaurantId === 'r1')?.lastUsed).toBe('2026-11-16');
});

it('lists every restaurant on air whatever the period, within the channel and never a test one', () => {
  const onAir = (now: Date, options = {}) => funnelReport(sources, { now, days: 7, ...options }).onAir.map(({ restaurantId }) => restaurantId);
  const later = new Date('2027-06-01T04:30:00.000Z');
  expect(funnelReport(sources, { now: later, days: 7 }).restaurants).toEqual([]);
  expect(onAir(later)).toEqual(['r1']);
  expect(onAir(later, { channel: 'rep-1' })).toEqual([]);
  const test = { ...sources, funnel: { ...funnel, restaurants: { ...funnel.restaurants, r1: { ...funnel.restaurants.r1, test: true } } } };
  expect(funnelReport(test, { now: later, days: 7 }).onAir).toEqual([]);
});

describe('a restaurant whose TV was on before the funnel began', () => {
  const seen = (createdAt: string) => ({ ...link(createdAt), lastSeenAt: '2026-11-16T04:00:00.000Z' });
  const withTv = (...screens: FunnelSources['screens']): FunnelSources => ({ ...sources, screens: [sources.screens[0], ...screens] });
  const old = (from: FunnelSources) => funnelReport(from, { now: NOW, days: 90 }).restaurants.find(({ restaurantId }) => restaurantId === 'r3');

  it('is on air, since the first of its links that was ever seen', () => {
    const report = funnelReport(withTv({ restaurantId: 'r3', links: [link('2026-09-02T04:00:00.000Z'), seen('2026-09-04T04:00:00.000Z'), seen('2026-09-03T04:00:00.000Z')] }), { now: NOW, days: 90 });
    expect(counts(report)).toMatchObject({ tv: 2, 'on-air': 2 });
    expect(report.onAir.map(({ restaurantId }) => restaurantId)).toEqual(['r3', 'r1']);
    expect(report.restaurants.find(({ restaurantId }) => restaurantId === 'r3')).toMatchObject({ reached: 'on-air', reachedAt: '2026-09-03T04:00:00.000Z' });
  });

  it('isn’t while its links were never opened, nor by the TV a rep shows demos on', () => {
    expect(old(withTv({ restaurantId: 'r3', links: [link('2026-09-02T04:00:00.000Z')] }))?.reached).toBe('tv');
    // A rep's demo TV is under the rep's own id (MT-35).
    expect(old(withTv({ restaurantId: 'u5', links: [seen('2026-09-02T04:00:00.000Z')] }))?.reached).toBe('set-up');
  });

  it('has no time to first screen and leaves the median alone: nobody measured it', () => {
    const report = funnelReport(withTv({ restaurantId: 'r3', links: [seen('2026-11-15T04:00:00.000Z')] }), { now: NOW, days: 90 });
    expect(report.restaurants.map(({ restaurantId, ms }) => [restaurantId, ms])).toEqual([['r2', null], ['r3', null], ['r1', 18 * MINUTE]]);
    expect(report.medianToFirstScreenMs).toBe(18 * MINUTE);
  });

  it('keeps the time of a first heartbeat we recorded, whenever the link was made', () => {
    const report = funnelReport({ ...sources, screens: [{ restaurantId: 'r1', links: [seen('2026-11-10T04:16:00.000Z')] }] }, { now: NOW, days: 7 });
    expect(report.restaurants.find(({ restaurantId }) => restaurantId === 'r1')).toMatchObject({ ms: 18 * MINUTE, reachedAt: '2026-11-10T04:18:00.000Z' });
  });
});

describe('time to first screen', () => {
  it('lists restaurants not on air first, longest waiting first, then the slowest times, with the median', () => {
    const report = funnelReport(sources, { now: NOW, days: 90 });
    expect(report.restaurants.map((row) => [row.name, row.ms, row.reached])).toEqual([
      ['Old Cafe', null, 'tv'],
      ['Dosa Corner', null, 'set-up'],
      ['Chai Point', 18 * MINUTE, 'on-air'],
    ]);
    expect(report.medianToFirstScreenMs).toBe(18 * MINUTE);
  });

  it('takes the middle of two times', () => {
    const second = { ...funnel.restaurants.r2, steps: { 'set-up': '2026-11-12T04:10:00.000Z', 'on-air': '2026-11-12T04:30:00.000Z' } };
    const report = funnelReport({ ...sources, funnel: { ...funnel, restaurants: { ...funnel.restaurants, r2: second } } }, { now: NOW, days: 7 });
    expect(report.restaurants.map((row) => row.ms)).toEqual([30 * MINUTE, 18 * MINUTE]);
    expect(report.medianToFirstScreenMs).toBe(24 * MINUTE);
  });
});

describe('weekly active', () => {
  it('counts the last 8 Monday-to-Sunday weeks in India time, out of restaurants set up by each week’s end', () => {
    const { weeks } = funnelReport(sources, { now: NOW, days: 7 });
    expect(weeks).toHaveLength(8);
    expect(weeks[0].weekStart).toBe('2026-09-28');
    expect(weeks.slice(-3)).toEqual([
      { weekStart: '2026-11-02', restaurants: 1, active: 0, quick: 0, sales: 0 },
      { weekStart: '2026-11-09', restaurants: 3, active: 2, quick: 0, sales: 1 },
      { weekStart: '2026-11-16', restaurants: 3, active: 1, quick: 1, sales: 0 },
    ]);
  });

  it('puts a restaurant set up after midnight in India in the new week', () => {
    const late = { ...sources, accounts: { ...sources.accounts, restaurants: [restaurant('r9', 'Late Night', '2026-11-15T19:00:00.000Z')], members: [] } };
    const { weeks } = funnelReport(late, { now: NOW, days: 7 });
    expect(weeks.slice(-2).map((week) => week.restaurants)).toEqual([0, 1]);
  });
});
