import { z } from 'zod';
import { JsonFileStore } from '@/lib/json-file-store';
import { playsIn } from './checks';
import { MAX_RUNS_PER_HOUR, oldestKept, type PlaysRepository } from './plays-repository';
import { playedHourSchema, type PlayedHour } from './schema';

const fileSchema = z.object({ version: z.literal(1), hours: z.array(playedHourSchema) });
type PlaysFile = z.infer<typeof fileSchema>;

const isSameHour = (a: PlayedHour, b: PlayedHour): boolean => a.linkId === b.linkId && a.hour === b.hour;

/** What TVs played in a JSON file, for local work and tests. */
export class FilePlaysRepository implements PlaysRepository {
  private readonly store: JsonFileStore<PlaysFile>;

  constructor(filePath: string) {
    this.store = new JsonFileStore<PlaysFile>({ filePath, createInitial: () => ({ version: 1, hours: [] }), parse: (raw) => fileSchema.parse(raw) });
  }

  async save(sent: readonly PlayedHour[]): Promise<number> {
    let overLimit = 0;
    await this.store.update((file) => {
      const hours = sent.reduce<readonly PlayedHour[]>((all, next) => {
        const saved = all.find((entry) => isSameHour(entry, next) && entry.run === next.run);
        if (saved) return playsIn(saved.slides) < playsIn(next.slides) ? all.map((entry) => (entry === saved ? next : entry)) : all;
        if (all.filter((entry) => isSameHour(entry, next)).length < MAX_RUNS_PER_HOUR) return [...all, next];
        overLimit += 1;
        return all;
      }, file.hours);
      return { ...file, hours: [...hours] };
    });
    return overLimit;
  }

  async read(restaurantId: string, from: Date): Promise<readonly PlayedHour[]> {
    const { hours } = await this.store.read();
    return hours.filter((entry) => entry.restaurantId === restaurantId && entry.hour >= from.toISOString());
  }

  async total(restaurantId: string, from: Date): Promise<number> {
    return (await this.read(restaurantId, from)).reduce((sum, { slides }) => sum + playsIn(slides), 0);
  }

  async sweep(now: Date): Promise<void> {
    await this.keep((entry) => entry.hour >= oldestKept(now));
  }

  async removeRestaurant(restaurantId: string): Promise<void> {
    await this.keep((entry) => entry.restaurantId !== restaurantId);
  }

  private async keep(isKept: (entry: PlayedHour) => boolean): Promise<void> {
    await this.store.update((file) => ({ ...file, hours: file.hours.filter(isKept) }));
  }
}
