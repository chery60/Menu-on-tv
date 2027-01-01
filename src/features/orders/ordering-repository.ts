import { randomBytes, randomUUID } from 'node:crypto';
import { generateToken, hashSecret, secretMatches } from '@/features/screens/tokens';
import { dataFilePath } from '@/lib/data-path';
import { openDocumentStore, type DocumentStore } from '@/lib/document-store';
import { without } from '@/lib/without';
import { addCounter, addDevice, newOrdering, orderingFileSchema, orderingSchema, storedOrderingSchema, type Device, type DeviceInput, type Mint, type Ordering, type OrderingFile, type Place } from './settings';
import type { DeviceKind } from './setup-contract';

/** Storage boundary for each restaurant's ordering settings, places, stations and devices. Changes run on the latest copy. */

/** 128 random bits as 22 characters: too many to guess, few enough for a small QR (D3). */
const PLACE_LINK_BYTES = 16;

export const mint: Mint = { id: randomUUID, link: () => randomBytes(PLACE_LINK_BYTES).toString('base64url') };

export interface FoundPlace {
  readonly restaurantId: string;
  readonly ordering: Ordering;
  readonly kind: 'table' | 'reception';
  readonly place: Place;
}

export interface FoundDevice {
  readonly restaurantId: string;
  readonly ordering: Ordering;
  readonly device: Device;
}

export class OrderingRepository {
  private readonly store: DocumentStore<OrderingFile>;

  constructor(filePath: string) {
    this.store = openDocumentStore<OrderingFile>({ name: 'ordering', filePath, createInitial: () => ({ version: 1, restaurants: {} }), parse: (raw) => orderingFileSchema.parse(raw) });
  }

  /** The restaurant's settings. The first look makes them, switched off, so its reception link is real from the start. */
  async get(restaurantId: string): Promise<Ordering> {
    const stored = (await this.store.read()).restaurants[restaurantId];
    return stored ? orderingSchema.parse(stored) : this.update(restaurantId, (current) => current);
  }

  /** Applies a change to the latest settings. If the change throws, or its result couldn't be read back, nothing is saved. */
  async update(restaurantId: string, change: (current: Ordering) => Ordering): Promise<Ordering> {
    const file = await this.store.update((current) => {
      const before = current.restaurants[restaurantId];
      const after = change(before ?? newOrdering(mint));
      return after === before ? current : { ...current, restaurants: { ...current.restaurants, [restaurantId]: storedOrderingSchema.parse(after) } };
    });
    return orderingSchema.parse(file.restaurants[restaurantId]);
  }

  async removeRestaurant(restaurantId: string): Promise<void> {
    await this.store.update((file) => ({ ...file, restaurants: without(file.restaurants, restaurantId) }));
  }

  async findPlace(link: string): Promise<FoundPlace | null> {
    for (const [restaurantId, stored] of Object.entries((await this.store.read()).restaurants)) {
      const at = [stored.reception, ...stored.tables].findIndex((place) => place.link === link);
      if (at < 0) continue;
      const ordering = orderingSchema.parse(stored);
      return { restaurantId, ordering, kind: at === 0 ? 'reception' : 'table', place: [ordering.reception, ...ordering.tables][at] };
    }
    return null;
  }

  async findDevice(kind: DeviceKind, token: string): Promise<FoundDevice | null> {
    for (const [restaurantId, stored] of Object.entries((await this.store.read()).restaurants)) {
      const at = stored.devices.findIndex((entry) => entry.kind === kind && secretMatches(token, entry.tokenHash));
      if (at < 0) continue;
      const ordering = orderingSchema.parse(stored);
      return { restaurantId, ordering, device: ordering.devices[at] };
    }
    return null;
  }

  async findCounter(token: string): Promise<{ readonly restaurantId: string; readonly counterId: string } | null> {
    for (const [restaurantId, { counters }] of Object.entries((await this.store.read()).restaurants)) {
      const found = counters.find((counter) => secretMatches(token, counter.tokenHash));
      if (found) return { restaurantId, counterId: found.id };
    }
    return null;
  }

  /** A new shared counter's key, returned once; only the hash is kept. */
  async addCounter(restaurantId: string, now: Date): Promise<string> {
    const token = generateToken();
    await this.update(restaurantId, (current) => addCounter(current, { id: randomUUID(), tokenHash: hashSecret(token), createdAt: now.toISOString() }));
    return token;
  }

  /** A new display or kiosk and its token, returned once; only the hash is kept. */
  async addDevice(restaurantId: string, input: DeviceInput, now: Date): Promise<string> {
    const token = generateToken();
    await this.update(restaurantId, (current) => addDevice(current, input, { id: randomUUID(), tokenHash: hashSecret(token), createdAt: now.toISOString() }));
    return token;
  }
}

export function getOrderingRepository(): OrderingRepository {
  return new OrderingRepository(dataFilePath('ordering.json', process.env.ORDERING_DATA_FILE));
}
