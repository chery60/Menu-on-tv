import { randomBytes, randomUUID } from 'node:crypto';
import { generateToken, hashSecret, secretMatches } from '@/features/screens/tokens';
import { dataFilePath } from '@/lib/data-path';
import { openDocumentStore, type DocumentStore } from '@/lib/document-store';
import { addDevice, newOrdering, orderingFileSchema, orderingSchema, type Device, type DeviceInput, type Mint, type Ordering, type OrderingFile, type Place } from './settings';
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
    return (await this.store.read()).restaurants[restaurantId] ?? this.update(restaurantId, (current) => current);
  }

  /** Applies a change to the latest settings. If the change throws, or its result couldn't be read back, nothing is saved. */
  async update(restaurantId: string, change: (current: Ordering) => Ordering): Promise<Ordering> {
    const file = await this.store.update((current) => {
      const before = current.restaurants[restaurantId];
      const after = change(before ?? newOrdering(mint));
      return after === before ? current : { ...current, restaurants: { ...current.restaurants, [restaurantId]: orderingSchema.parse(after) } };
    });
    return file.restaurants[restaurantId];
  }

  async findPlace(link: string): Promise<FoundPlace | null> {
    for (const [restaurantId, ordering] of Object.entries((await this.store.read()).restaurants)) {
      if (ordering.reception.link === link) return { restaurantId, ordering, kind: 'reception', place: ordering.reception };
      const place = ordering.tables.find((table) => table.link === link);
      if (place) return { restaurantId, ordering, kind: 'table', place };
    }
    return null;
  }

  async findDevice(kind: DeviceKind, token: string): Promise<FoundDevice | null> {
    for (const [restaurantId, ordering] of Object.entries((await this.store.read()).restaurants)) {
      const device = ordering.devices.find((entry) => entry.kind === kind && secretMatches(token, entry.tokenHash));
      if (device) return { restaurantId, ordering, device };
    }
    return null;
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
