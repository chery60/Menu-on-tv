import { vi } from 'vitest';
import type { OfflineSnapshot } from '../offline-contract';
import { SNAPSHOT_KEY } from './forget';
import type { SaleDraft } from './sales';
import { CLOCK_KEY } from './snapshot';

/** A small café, a browser's locks and a server that says what a test wants, for this folder's tests. */

const dish = (id: string, name: string, paise: number, more: object = {}) => ({ id, name, nameHi: '', description: '', prices: [{ label: '', paise }], diet: 'veg' as const, badges: [], kcal: null, serving: '', allergens: [], photo: null, emoji: '', soldOutOn: null, hidden: false, ...more });
const promo = { line: '', festival: null, link: null, startsAt: null, endsAt: null, daypart: null, countdown: false, paused: false, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };

export const OUR_NOON = '2026-12-30T06:30:00.000Z';

export const snapshot = (changes: Partial<OfflineSnapshot> = {}): OfflineSnapshot => ({
  version: 'v1',
  savedAt: OUR_NOON,
  restaurantId: 'r1',
  name: 'Brew & Bite',
  timeZone: 'Asia/Kolkata',
  fssai: false,
  menu: {
    updatedAt: '2026-12-01T00:00:00.000Z',
    special: null,
    categories: [
      { id: 'chai', name: 'Chai', nameHi: '', daypart: null, items: [dish('chai', 'Masala chai', 3500), dish('coffee', 'Cold coffee', 12_000)] },
      { id: 'snacks', name: 'Snacks', nameHi: '', daypart: null, items: [dish('samosa', 'Samosa', 4000), dish('noodles', 'Noodles', 0, { prices: [{ label: 'Half', paise: 7000 }, { label: 'Full', paise: 12_000 }] })] },
    ],
  },
  promos: [
    { ...promo, id: 'combo', template: 'combo', dishes: [{ itemId: 'samosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 5900, headline: 'Chai + samosa' },
    { ...promo, id: 'happy', template: 'happy-hour', dishes: [{ itemId: 'coffee', size: '' }], dealPaise: 9000, headline: 'Coffee hour', daypart: { from: 16 * 60, to: 18 * 60, days: [0, 1, 2, 3, 4, 5, 6] } },
  ],
  tables: [{ id: 't1', name: 'Table 1' }, { id: 't2', name: 'Table 2' }],
  unpaid: [],
  bill: { address: '', phone: '', footer: 'Come again.' },
  canDiscount: true,
  isOwner: true,
  ...changes,
});

export const keepSnapshot = (changes: Partial<OfflineSnapshot> = {}, aheadMs = 0): void => {
  localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ etag: '"v1"', snapshot: snapshot(changes) }));
  localStorage.setItem(CLOCK_KEY, JSON.stringify({ aheadMs, savedAt: changes.savedAt ?? OUR_NOON }));
};

export const secret = (letter: string): string => letter.repeat(43);
export const line = { itemId: 'coffee', categoryId: 'chai', name: 'Cold coffee', nameHi: '', diet: 'veg' as const, size: '', paise: 12_000, quantity: 1, note: 'No ice' };
export const order = (letter: string, changes: Partial<Extract<SaleDraft, { kind: 'order' }>> = {}): Extract<SaleDraft, { kind: 'order' }> => ({ kind: 'order', secret: secret(letter), at: OUR_NOON, service: 'takeaway', table: null, pickupName: 'Asha', lines: [line], totalPaise: 12_000, told: false, ...changes });
export const payment = (key: string, orders: Extract<SaleDraft, { kind: 'payment' }>['orders'], changes: Partial<Extract<SaleDraft, { kind: 'payment' }>> = {}): Extract<SaleDraft, { kind: 'payment' }> => ({ kind: 'payment', key, at: OUR_NOON, orders, seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }], told: true, ...changes });

/** One lock for each name, first come first served, as a browser has across its tabs. */
export function fakeLocks(): void {
  const lines = new Map<string, Promise<unknown>>();
  const held = new Map<string, number>();
  const request = (name: string, ...rest: readonly unknown[]): Promise<unknown> => {
    const job = rest.at(-1) as (lock: object | null) => unknown;
    const { ifAvailable = false } = (rest.length > 1 ? rest[0] : {}) as { readonly ifAvailable?: boolean };
    if (ifAvailable && (held.get(name) ?? 0) > 0) return Promise.resolve(job(null));
    held.set(name, (held.get(name) ?? 0) + 1);
    const run = (lines.get(name) ?? Promise.resolve()).then(() => job({ name })).finally(() => held.set(name, (held.get(name) ?? 1) - 1));
    lines.set(name, run.catch(() => undefined));
    return run;
  };
  Object.assign(navigator, { locks: { request } });
}

/** This folder's code as another tab has it: its own memory, the same storage and locks. */
export async function newTab() {
  vi.resetModules();
  const [index, sales, noted, sending, internet, kept] = await Promise.all([import('./index'), import('./sales'), import('./noted'), import('./sending'), import('./internet'), import('./snapshot')]);
  return { ...index, ...sales, ...noted, ...sending, ...internet, ...kept };
}
