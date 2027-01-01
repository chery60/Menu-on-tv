import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSecret } from '@/features/screens/tokens';
import { openDocumentStore } from '@/lib/document-store';
import { getOrderingRepository, mint } from './ordering-repository';
import { addTypedTables, newOrdering, pausePlace, removeDevice, removeStation, removeTable, renameTable, replaceLink, saveStation, setMode, setPrepMinutes, updateDevice, type Ordering } from './settings';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/** A newer version may keep more in Orders setup than this one knows, like the shared counter's key. This one must give it back as it was (ADR-017). */

const { access } = vi.hoisted(() => ({ access: { user: { id: 'u1' }, restaurant: { id: 'r1' }, role: 'owner' } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('@/features/accounts/session', async (original) => ({ ...(await original<object>()), currentAccess: async () => access }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const TOKEN = 'kitchen-token';
const NOW = new Date('2027-01-01T06:30:00.000Z');
const fresh = newOrdering(mint);
const place = (id: string) => ({ id, name: `Table ${id}`, link: id.repeat(22), paused: false, extra: `x@${id}` });

const fileFromLater = {
  version: 1,
  shared: 'x@file',
  restaurants: {
    r1: {
      ...fresh,
      mode: 'on',
      counters: [{ id: 'c1', tokenHash: hashSecret('till'), createdAt: NOW.toISOString(), extra: 'x@counter' }],
      reception: { ...fresh.reception, extra: 'x@reception' },
      tables: [place('1'), place('2')],
      stations: [{ ...fresh.stations[0], extra: 'x@kitchen' }, { id: 's2', name: 'Bar', categoryIds: ['drinks'], extra: 'x@bar' }],
      devices: [
        { id: 'd1', kind: 'kitchen', name: 'Pass', stationIds: ['s2'], tokenHash: hashSecret(TOKEN), createdAt: NOW.toISOString(), extra: 'x@pass' },
        { id: 'd2', kind: 'kiosk', name: 'Door', stationIds: null, tokenHash: hashSecret('other'), createdAt: NOW.toISOString(), extra: 'x@door' },
      ],
      bill: { address: 'MG Road', phone: '', footer: '', extra: 'x@bill' },
      upi: { id: 'chaipoint@okaxis', name: 'Chai Point', extra: 'x@upi' },
    },
    r2: { ...newOrdering(mint), extra: 'x@other-restaurant' },
  },
};

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('Orders setup fields this version doesn’t know, on %s', (store) => {
  const repo = () => getOrderingRepository();
  const raw = () => openDocumentStore<unknown>({ name: 'ordering', filePath: process.env.ORDERING_DATA_FILE ?? '', createInitial: () => fileFromLater, parse: (body) => body });
  const stored = async () => (await raw().read()) as typeof fileFromLater;
  const change = (to: (current: Ordering) => Ordering) => repo().update('r1', to);

  beforeEach(async () => {
    await openStorage(store);
    await raw().update((current) => current);
  });
  afterEach(closeStorage);

  it('are all still there after every kind of change, on everything that is', async () => {
    await change((current) => ({ ...current, payFirst: true }));
    await change((current) => setMode(current, 'paused', true) ?? current);
    await change((current) => addTypedTables(current, 'Terrace', mint));
    await change((current) => renameTable(current, '1', 'Window'));
    await change((current) => pausePlace(current, current.reception.id, true));
    await change((current) => replaceLink(current, '1', mint));
    await change((current) => saveStation(current, { id: 's2', name: 'Cold bar', categoryIds: ['drinks', 'ice'] }, mint));
    await change((current) => setPrepMinutes(current, 'drinks', 4));
    await change((current) => updateDevice(current, 'd1', { name: 'Hot pass', stationIds: ['s2'] }));
    await repo().addDevice('r1', { kind: 'kitchen', name: 'Second', stationIds: null }, NOW);
    const file = await stored();
    expect(file.shared).toBe('x@file');
    expect(file.restaurants.r2).toEqual(fileFromLater.restaurants.r2);
    expect(file.restaurants.r1).toMatchObject({
      payFirst: true,
      counters: fileFromLater.restaurants.r1.counters,
      reception: { paused: true, extra: 'x@reception' },
      tables: [{ name: 'Window', extra: 'x@1' }, { extra: 'x@2' }, { name: 'Terrace' }],
      stations: [{ extra: 'x@kitchen' }, { name: 'Cold bar', extra: 'x@bar' }],
      devices: [{ name: 'Hot pass', extra: 'x@pass' }, { extra: 'x@door' }, { name: 'Second' }],
      bill: { address: 'MG Road', extra: 'x@bill' },
      upi: { id: 'chaipoint@okaxis', extra: 'x@upi' },
    });
  });

  it('go with the table, station or display that is removed', async () => {
    await change((current) => removeTable(current, '1'));
    await change((current) => removeStation(current, 's2'));
    await change((current) => removeDevice(current, 'd2'));
    const { r1 } = (await stored()).restaurants;
    expect(r1).toMatchObject({ tables: [{ extra: 'x@2' }], stations: [{ extra: 'x@kitchen' }], devices: [{ extra: 'x@pass' }] });
    expect(JSON.stringify(r1)).not.toMatch(/x@1|x@bar|x@door/);
  });

  it('stay on the bill details when an owner saves those', async () => {
    const { saveBillDetailsAction } = await import('@/app/studio/orders/actions');
    expect(await saveBillDetailsAction({ address: 'Church Street', phone: '', footer: 'Thank you' })).toMatchObject({ status: 'ok' });
    expect((await stored()).restaurants.r1.bill).toEqual({ address: 'Church Street', phone: '', footer: 'Thank you', extra: 'x@bill' });
  });

  it('stay on the UPI ID when an owner changes it, and go with it when they take it off', async () => {
    const { saveUpiAction } = await import('@/app/studio/orders/actions');
    expect(await saveUpiAction({ id: 'new@okaxis', name: 'Chai' })).toMatchObject({ status: 'ok' });
    expect((await stored()).restaurants.r1.upi).toEqual({ id: 'new@okaxis', name: 'Chai', extra: 'x@upi' });
    expect(await saveUpiAction(null)).toMatchObject({ status: 'ok' });
    expect((await stored()).restaurants.r1.upi).toBeNull();
  });

  it('never leave storage: nothing the rest of the app is given has them', async () => {
    const given = [await repo().get('r1'), await change((current) => ({ ...current, payFirst: true })), await repo().findPlace('1'.repeat(22)), await repo().findPlace(fresh.reception.link), await repo().findDevice('kitchen', TOKEN)];
    expect(given).toMatchObject([{ mode: 'on' }, { payFirst: true }, { place: { id: '1' } }, { kind: 'reception' }, { device: { id: 'd1' } }]);
    expect(JSON.stringify(given)).not.toContain('x@');
  });

  it('are kept without saving a wrong known field', async () => {
    await expect(change((current) => ({ ...current, startNumber: -1 }))).rejects.toThrow();
    expect(await stored()).toEqual(fileFromLater);
  });
});
