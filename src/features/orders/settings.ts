import { z } from 'zod';
import { billDetailsSchema, NO_DETAILS } from './bill';
import { OrderingError } from './lifecycle';
import { DEFAULT_PREP_MINUTES } from './sequence';
import { DEFAULT_WAITING, DEVICE_KINDS, MIN_WAITING, ORDERING_LIMITS, type OrderingMode } from './setup-contract';
import { upiSchema } from './upi';

/** A restaurant's ordering settings, places, stations and devices, and the changes an owner makes to them. All pure. */

const id = z.string().min(1).max(64);

const placeSchema = z.object({
  id,
  name: z.string().min(1).max(ORDERING_LIMITS.tableName),
  /** Kept as it is, so an owner can reprint a lost card (D3). At least 128 random bits, and never logged. */
  link: z.string().min(22).max(64),
  paused: z.boolean(),
});

const stationSchema = z.object({
  id,
  name: z.string().min(1).max(ORDERING_LIMITS.stationName),
  /** Always empty for the first station, which cooks every category nobody claimed. */
  categoryIds: z.array(id),
});

const deviceSchema = z.object({
  id,
  kind: z.enum(DEVICE_KINDS),
  name: z.string().min(1).max(ORDERING_LIMITS.deviceName),
  stationIds: z.array(id).min(1).nullable(),
  /** The device's link carries the token; only its hash is kept. */
  tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
});

/** A browser that is the shared counter (MT-118). In a list of its own: an older version refuses a kind of device it doesn't know (ADR-017). */
const counterSchema = z.object({
  id,
  /** The browser's cookie carries the key; only its hash is kept. */
  tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
});

export const orderingSchema = z.object({
  mode: z.enum(['off', 'on', 'paused']),
  dineIn: z.boolean(),
  takeaway: z.boolean(),
  payFirst: z.boolean(),
  startNumber: z.number().int().min(1).max(ORDERING_LIMITS.startNumber),
  /** Settings saved before this limit was the owner's have none. */
  maxWaiting: z.number().int().min(MIN_WAITING).max(ORDERING_LIMITS.maxWaiting).default(DEFAULT_WAITING),
  reception: placeSchema,
  tables: z.array(placeSchema).max(ORDERING_LIMITS.tables),
  stations: z.array(stationSchema).min(1).max(ORDERING_LIMITS.stations),
  /** Minutes by category id; a category without one takes the default. */
  prepMinutes: z.record(z.string(), z.number().int().min(1).max(ORDERING_LIMITS.prepMinutes)),
  devices: z.array(deviceSchema).max(ORDERING_LIMITS.devices),
  counters: z.array(counterSchema).max(ORDERING_LIMITS.counters).default([]),
  /** A test order has been Ready once. Kept here because orders are deleted after 30 days. */
  testOrderDone: z.boolean(),
  /** What the owner puts on every bill, and whether staff may give a discount. Settings saved before there were bills have neither. */
  bill: billDetailsSchema.default(NO_DETAILS),
  staffDiscounts: z.boolean().default(false),
  /** Where guests can pay by UPI, or null when they pay at the counter (MT-93). Whoever changes it gets the money. Never logged. */
  upi: upiSchema.nullable().default(null),
  /** "Tell guests how long it takes": on their own order's page and on the TVs (MT-41). */
  tellWait: z.boolean().default(true),
});

/**
 * As it is stored: fields it doesn't know are kept and written back. A newer version may have saved them before we went
 * back to this one, and dropping them would disconnect the shared counter for good (ADR-017). `orderingSchema` takes them
 * off again for everything outside storage. A new `kind` of device isn't covered: an older version refuses the whole file.
 */
export const storedOrderingSchema = orderingSchema
  .extend({
    reception: placeSchema.loose(),
    tables: z.array(placeSchema.loose()).max(ORDERING_LIMITS.tables),
    stations: z.array(stationSchema.loose()).min(1).max(ORDERING_LIMITS.stations),
    devices: z.array(deviceSchema.loose()).max(ORDERING_LIMITS.devices),
    counters: z.array(counterSchema.loose()).max(ORDERING_LIMITS.counters).default([]),
    bill: billDetailsSchema.loose().default(NO_DETAILS),
    upi: upiSchema.loose().nullable().default(null),
  })
  .loose();

export const orderingFileSchema = z.looseObject({ version: z.literal(1), restaurants: z.record(z.string(), storedOrderingSchema) });

export type Place = z.infer<typeof placeSchema>;
export type Station = z.infer<typeof stationSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type SharedCounter = z.infer<typeof counterSchema>;
export type Ordering = z.infer<typeof orderingSchema>;
export interface OrderingFile {
  readonly version: 1;
  readonly restaurants: Readonly<Record<string, Ordering>>;
}

/** Where new ids and links come from, so the changes below stay pure and testable. */
export interface Mint {
  readonly id: () => string;
  readonly link: () => string;
}

export const GONE = 'That was changed on another device. Here is the latest.';

const newPlace = (name: string, mint: Mint): Place => ({ id: mint.id(), name, link: mint.link(), paused: false });

export function newOrdering(mint: Mint): Ordering {
  return {
    mode: 'off',
    dineIn: true,
    takeaway: true,
    payFirst: false,
    startNumber: 1,
    maxWaiting: DEFAULT_WAITING,
    reception: newPlace('Reception', mint),
    tables: [],
    stations: [{ id: mint.id(), name: 'Kitchen', categoryIds: [] }],
    prepMinutes: {},
    devices: [],
    counters: [],
    testOrderDone: false,
    bill: NO_DETAILS,
    staffDiscounts: false,
    upi: null,
    tellWait: true,
  };
}

export const stationFor = (ordering: Ordering, categoryId: string): Station => ordering.stations.find((station) => station.categoryIds.includes(categoryId)) ?? ordering.stations[0];
export const prepFor = (ordering: Ordering, categoryId: string): number => ordering.prepMinutes[categoryId] ?? DEFAULT_PREP_MINUTES;

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

function addTables(ordering: Ordering, names: readonly string[], mint: Mint): Ordering {
  const taken = [ordering.reception, ...ordering.tables];
  const duplicate = names.find((name) => taken.some((place) => sameName(place.name, name)));
  if (duplicate) throw new OrderingError(`You already have “${duplicate}”. Give each table its own name.`);
  if (ordering.tables.length + names.length > ORDERING_LIMITS.tables) throw new OrderingError(`You can have up to ${ORDERING_LIMITS.tables} tables.`);
  return { ...ordering, tables: [...ordering.tables, ...names.map((name) => newPlace(name, mint))] };
}

/** "Table 1" to "Table n", keeping any already there, and ordering on. Safe to press twice. */
export function turnOn(ordering: Ordering, tableCount: number, mint: Mint): Ordering {
  const wanted = Array.from({ length: tableCount }, (_, index) => `Table ${index + 1}`);
  const missing = wanted.filter((name) => !ordering.tables.some((table) => sameName(table.name, name)));
  return { ...addTables(ordering, missing, mint), mode: 'on' };
}

const RANGE = /^(.*\D)?\s*(\d{1,4})\s*(?:to|-|–)\s*(?:\D*\s)?(\d{1,4})$/i;

/** One name ("Terrace 2") or a range ("Tables 13 to 20"), as table names. */
export function readTableNames(typed: string): readonly string[] {
  const text = typed.trim().replace(/\s+/g, ' ');
  const range = RANGE.exec(text);
  if (range) {
    const [from, to] = [Number(range[2]), Number(range[3])];
    if (to < from) throw new OrderingError('Put the smaller number first, like “Tables 13 to 20”.');
    if (to - from >= ORDERING_LIMITS.tables) throw new OrderingError(`You can have up to ${ORDERING_LIMITS.tables} tables.`);
    const prefix = (range[1] ?? '').trim().replace(/tables$/i, 'Table') || 'Table';
    return Array.from({ length: to - from + 1 }, (_, index) => readTableName(`${prefix} ${from + index}`));
  }
  return [readTableName(text)];
}

function readTableName(typed: string): string {
  const name = typed.trim();
  if (!name) throw new OrderingError('Give the table a name, like “Table 4”.');
  if (name.length > ORDERING_LIMITS.tableName) throw new OrderingError(`Keep the name to ${ORDERING_LIMITS.tableName} characters.`);
  return name;
}

export const addTypedTables = (ordering: Ordering, typed: string, mint: Mint): Ordering => addTables(ordering, readTableNames(typed), mint);

/** Changes the reception or a table by its id. */
function withPlace(ordering: Ordering, placeId: string, change: (place: Place) => Place): Ordering {
  if (ordering.reception.id === placeId) return { ...ordering, reception: change(ordering.reception) };
  if (!ordering.tables.some((table) => table.id === placeId)) throw new OrderingError(GONE);
  return { ...ordering, tables: ordering.tables.map((table) => (table.id === placeId ? change(table) : table)) };
}

export function renameTable(ordering: Ordering, tableId: string, typed: string): Ordering {
  const name = readTableName(typed);
  if (ordering.reception.id === tableId) throw new OrderingError(GONE);
  if ([ordering.reception, ...ordering.tables].some((place) => place.id !== tableId && sameName(place.name, name))) throw new OrderingError(`You already have “${name}”. Give each table its own name.`);
  return withPlace(ordering, tableId, (table) => ({ ...table, name }));
}

export function removeTable(ordering: Ordering, tableId: string): Ordering {
  if (!ordering.tables.some((table) => table.id === tableId)) throw new OrderingError(GONE);
  return { ...ordering, tables: ordering.tables.filter((table) => table.id !== tableId) };
}

export const replaceLink = (ordering: Ordering, placeId: string, mint: Mint): Ordering => withPlace(ordering, placeId, (place) => ({ ...place, link: mint.link() }));
export const pausePlace = (ordering: Ordering, placeId: string, paused: boolean): Ordering => withPlace(ordering, placeId, (place) => ({ ...place, paused }));

/** Null when this person may not: staff only pause and resume ordering that an owner turned on. */
export function setMode(ordering: Ordering, mode: OrderingMode, owner: boolean): Ordering | null {
  if (!owner && (mode === 'off' || ordering.mode === 'off')) return null;
  return { ...ordering, mode };
}

/** Adds or changes a station. A category it takes leaves the station that had it. */
export function saveStation(ordering: Ordering, input: { readonly id: string | null; readonly name: string; readonly categoryIds: readonly string[] }, mint: Mint): Ordering {
  const { id: stationId, name } = input;
  if (ordering.stations.some((station) => station.id !== stationId && sameName(station.name, name))) throw new OrderingError(`You already have “${name}”. Give each station its own name.`);
  const first = ordering.stations[0].id === stationId;
  const categoryIds = first ? [] : [...new Set(input.categoryIds)];
  const others = (station: Station): Station => ({ ...station, categoryIds: station.categoryIds.filter((entry) => !categoryIds.includes(entry)) });
  if (stationId === null) {
    if (ordering.stations.length >= ORDERING_LIMITS.stations) throw new OrderingError(`You can have up to ${ORDERING_LIMITS.stations} stations.`);
    return { ...ordering, stations: [...ordering.stations.map(others), { id: mint.id(), name, categoryIds }] };
  }
  if (!ordering.stations.some((station) => station.id === stationId)) throw new OrderingError(GONE);
  return { ...ordering, stations: ordering.stations.map((station) => (station.id === stationId ? { ...station, name, categoryIds } : others(station))) };
}

/** Its categories go back to the first station. A display left with no station shows them all. */
export function removeStation(ordering: Ordering, stationId: string): Ordering {
  if (ordering.stations[0].id === stationId) throw new OrderingError('This station cooks everything the others don’t, so it stays. You can rename it.');
  if (!ordering.stations.some((station) => station.id === stationId)) throw new OrderingError(GONE);
  const devices = ordering.devices.map((device) => {
    const left = device.stationIds?.filter((entry) => entry !== stationId) ?? [];
    return { ...device, stationIds: left.length > 0 ? left : null };
  });
  return { ...ordering, stations: ordering.stations.filter((station) => station.id !== stationId), devices };
}

export function setPrepMinutes(ordering: Ordering, categoryId: string, minutes: number | null): Ordering {
  const rest = Object.fromEntries(Object.entries(ordering.prepMinutes).filter(([entry]) => entry !== categoryId));
  return { ...ordering, prepMinutes: minutes === null ? rest : { ...rest, [categoryId]: minutes } };
}

export function addCounter(ordering: Ordering, counter: SharedCounter): Ordering {
  if (ordering.counters.length >= ORDERING_LIMITS.counters) throw new OrderingError(`You can have up to ${ORDERING_LIMITS.counters} counters. Stop one first.`);
  return { ...ordering, counters: [...ordering.counters, counter] };
}

export const removeCounter = (ordering: Ordering, counterId: string): Ordering => ({ ...ordering, counters: ordering.counters.filter(({ id }) => id !== counterId) });

export type DeviceInput = Pick<Device, 'kind' | 'name'> & { readonly stationIds: readonly string[] | null };

/** The stations a device may show: real ones, or null for all of them. A kiosk has none to choose. */
export function readStations(ordering: Ordering, device: Pick<DeviceInput, 'kind' | 'stationIds'>): string[] | null {
  if (device.kind === 'kiosk' || device.stationIds === null) return null;
  const known = ordering.stations.map((station) => station.id).filter((entry) => device.stationIds?.includes(entry));
  if (known.length === 0) throw new OrderingError('Pick at least one station for this display.');
  return known;
}

export const checkDeviceRoom = (ordering: Ordering): void => {
  if (ordering.devices.length >= ORDERING_LIMITS.devices) throw new OrderingError(`You can have up to ${ORDERING_LIMITS.devices} displays and kiosks. Remove one first.`);
};

export function addDevice(ordering: Ordering, input: DeviceInput, made: Pick<Device, 'id' | 'tokenHash' | 'createdAt'>): Ordering {
  checkDeviceRoom(ordering);
  return { ...ordering, devices: [...ordering.devices, { ...made, kind: input.kind, name: input.name, stationIds: readStations(ordering, input) }] };
}

export function updateDevice(ordering: Ordering, deviceId: string, changes: { readonly name: string; readonly stationIds: readonly string[] | null }): Ordering {
  const device = ordering.devices.find((entry) => entry.id === deviceId);
  if (!device) throw new OrderingError(GONE);
  const updated = { ...device, name: changes.name, stationIds: readStations(ordering, { kind: device.kind, stationIds: changes.stationIds }) };
  return { ...ordering, devices: ordering.devices.map((entry) => (entry.id === deviceId ? updated : entry)) };
}

export function removeDevice(ordering: Ordering, deviceId: string): Ordering {
  if (!ordering.devices.some((entry) => entry.id === deviceId)) throw new OrderingError(GONE);
  return { ...ordering, devices: ordering.devices.filter((entry) => entry.id !== deviceId) };
}
