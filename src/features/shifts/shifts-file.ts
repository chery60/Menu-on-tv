import { z } from 'zod';
import { inTurn } from '@/lib/in-turn';
import { JsonFileStore } from '@/lib/json-file-store';
import type { Addition, Saved, ShiftsRepository } from './repository';
import { shiftSchema, shiftsFileSchema, type Shift, type ShiftsFile } from './schema';

function withAdded(shifts: readonly Shift[], added: Addition): Shift[] {
  if (added.kind === 'start') return [...shifts, { id: added.id, number: shifts.length + 1, startPaise: added.paise, startedAt: added.at, key: added.key, by: added.by, entries: [] }];
  const { shiftId, ...entry } = added;
  return shifts.map((shift) => (shift.id === shiftId ? { ...shift, entries: [...shift.entries, { ...entry, id: `${shift.number}.${shift.entries.length + 1}` }] } : shift));
}

/** Fields a newer version saved stay in the file: it is checked and written back as it was, and only what is given out leaves them behind (ADR-017). */
function parseFile(raw: unknown): ShiftsFile {
  shiftsFileSchema.parse(raw);
  return raw as ShiftsFile;
}

/** Shifts in a JSON file, for development and tests: one local process, so taking turns does what the table's lock does. */
export class FileShiftsRepository implements ShiftsRepository {
  private readonly store: JsonFileStore<ShiftsFile>;

  constructor(filePath: string) {
    this.store = new JsonFileStore<ShiftsFile>({ filePath, createInitial: () => ({ version: 1, restaurants: {} }), parse: parseFile });
  }

  async latest(restaurantId: string): Promise<Shift | null> {
    return (await this.read(restaurantId)).at(-1) ?? null;
  }

  async find(restaurantId: string, shiftId: string): Promise<Shift | null> {
    return (await this.read(restaurantId)).find((shift) => shift.id === shiftId) ?? null;
  }

  async list(restaurantId: string, before: number | null, limit: number): Promise<readonly Shift[]> {
    return (await this.read(restaurantId)).filter((shift) => before === null || shift.number < before).toReversed().slice(0, limit);
  }

  add(restaurantId: string, key: string, decide: (latest: Shift | null) => Promise<Addition>): Promise<Saved | null> {
    return inTurn(`shifts/${restaurantId}`, async () => {
      const shifts = await this.read(restaurantId);
      const start = shifts.find((shift) => shift.key === key);
      if (start) return { kind: 'start', paise: start.startPaise };
      const entry = shifts.flatMap((shift) => shift.entries).find((saved) => saved.key === key);
      if (entry) return { kind: entry.kind, paise: entry.paise };
      const added = await decide(shifts.at(-1) ?? null);
      await this.store.update((file) => ({ ...file, restaurants: { ...file.restaurants, [restaurantId]: withAdded(file.restaurants[restaurantId] ?? [], added) } }));
      return null;
    });
  }

  private async read(restaurantId: string): Promise<readonly Shift[]> {
    return z.array(shiftSchema).parse((await this.store.read()).restaurants[restaurantId] ?? []);
  }
}
