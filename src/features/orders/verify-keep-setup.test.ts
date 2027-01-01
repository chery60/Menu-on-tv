import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDocumentStore } from '@/lib/document-store';
import type { BillingActions } from './billing-contract';
import type { OrderingActions } from './setup-contract';
import { openCafe, changeOrdering, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/** QA's checks of ADR-017's rule through the owner's own buttons: saving one thing in Orders setup keeps what a newer version put beside it, and what it put inside the bill's details and the UPI ID. */

const { session } = vi.hoisted(() => ({ session: { token: null as string | null } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.7', host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const actions: OrderingActions & BillingActions = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

type Setup = Record<string, unknown> & { bill: object; upi: object | null };
type File = { version: number; restaurants: Record<string, Setup> };

describe.each(STORES)('Orders setup from a newer version, saved with this one’s buttons, on %s', (store) => {
  let cafe: Cafe;
  const file = () => openDocumentStore<File>({ name: 'ordering', filePath: process.env.ORDERING_DATA_FILE ?? '', createInitial: () => ({ version: 1, restaurants: {} }), parse: (body) => body as File });
  const saved = async (): Promise<Setup> => (await file().read()).restaurants[cafe.id];

  beforeEach(async () => {
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
    session.token = cafe.token;
    await changeOrdering(cafe, { upi: { id: 'chaipoint@okaxis', name: 'Chai Point' } });
    await file().update((all) => {
      const mine = all.restaurants[cafe.id];
      return { ...all, restaurants: { ...all.restaurants, [cafe.id]: { ...mine, counters: [{ id: 'c1', tokenHash: 'f'.repeat(64), createdAt: '2027-01-01T06:30:00.000Z', key: 'zz1' }], bill: { ...mine.bill, gstin: 'zz2' }, upi: { ...mine.upi, checked: 'zz3' } } } };
    });
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
  });

  it('changing something else keeps what is inside the bill’s details and the UPI ID', async () => {
    expect((await actions.updateOrderingAction({ payFirst: true })).status).toBe('ok');
    expect(await saved()).toMatchObject({ payFirst: true, counters: [{ key: 'zz1' }], bill: { gstin: 'zz2' }, upi: { id: 'chaipoint@okaxis', checked: 'zz3' } });
  });

  it('new bill details keep what this version doesn’t know in them', async () => {
    expect((await actions.saveBillDetailsAction({ address: '12 MG Road', phone: '', footer: 'Come again' })).status).toBe('ok');
    expect(await saved()).toMatchObject({ counters: [{ key: 'zz1' }], bill: { address: '12 MG Road', footer: 'Come again', gstin: 'zz2' }, upi: { checked: 'zz3' } });
  });

  it('a new UPI ID keeps what this version doesn’t know in the old one, and taking it off keeps everything beside it', async () => {
    expect((await actions.saveUpiAction({ id: 'new@okaxis', name: 'Chai Point' })).status).toBe('ok');
    expect(await saved()).toMatchObject({ counters: [{ key: 'zz1' }], bill: { gstin: 'zz2' }, upi: { id: 'new@okaxis', checked: 'zz3' } });
    expect((await actions.saveUpiAction(null)).status).toBe('ok');
    expect(await saved()).toMatchObject({ counters: [{ key: 'zz1' }], bill: { gstin: 'zz2' }, upi: null });
  });

  it('where nothing is unknown, a UPI ID is saved, changed and taken off exactly as before, and nothing sent beside it is kept', async () => {
    await file().update((all) => ({ ...all, restaurants: { ...all.restaurants, [cafe.id]: { ...all.restaurants[cafe.id], upi: null } } }));
    const before = await saved();
    for (const upi of [{ id: 'one@okaxis', name: 'Chai Point' }, { id: 'two@ybl', name: 'Chai & Co' }]) {
      expect((await actions.saveUpiAction({ ...upi, checked: 'sent' } as never)).status).toBe('ok');
      expect(await saved()).toEqual({ ...before, upi });
    }
    expect((await actions.saveUpiAction({ id: 'not one', name: 'Chai' })).status).toBe('error');
    expect((await saved()).upi).toEqual({ id: 'two@ybl', name: 'Chai & Co' });
    expect((await actions.saveUpiAction(null)).status).toBe('ok');
    expect(await saved()).toEqual({ ...before, upi: null });
  });
});
