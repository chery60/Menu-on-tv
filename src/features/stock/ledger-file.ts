import { inTurn } from '@/lib/in-turn';
import { JsonFileStore } from '@/lib/json-file-store';
import type { Following, History, RecordOutcome, StockLedger } from './ledger';
import { book, compareOrders, isSameRecord, newerCounts, type Booked, type Levels, type MadeMovement, type Movement, type RecordMovement, type RecordRequest } from './movements';
import { ledgerFileSchema, type LedgerFile } from './schema';

type Kept = LedgerFile['restaurants'][string];

const NOTHING: Kept = { movements: [], levels: {} };
const levelsOf = ({ levels }: Kept): Levels => new Map(Object.entries(levels));
const isRecord = (movement: Movement): movement is RecordMovement => movement.kind !== 'made';
const isMade = (movement: Movement): movement is MadeMovement => movement.kind === 'made';
const withBooked = (kept: Kept, { movements, levels }: Booked): Kept => ({ movements: [...kept.movements, ...movements], levels: { ...kept.levels, ...Object.fromEntries(levels) } });

/** Stock in a JSON file, for development and tests: one local process, so taking turns does what the table's locks do. */
export class FileStockLedger implements StockLedger {
  private readonly store: JsonFileStore<LedgerFile>;

  constructor(filePath: string) {
    this.store = new JsonFileStore<LedgerFile>({ filePath, createInitial: () => ({ version: 1, restaurants: {} }), parse: (raw) => ledgerFileSchema.parse(raw) });
  }

  async levels(restaurantId: string): Promise<Levels> {
    return levelsOf(await this.read(restaurantId));
  }

  async history(restaurantId: string, ingredientId: string, fromDay: string): Promise<History> {
    const kept = (await this.read(restaurantId)).movements.map((movement, index) => ({ ...movement, id: String(index + 1) })).filter((movement) => movement.ingredientId === ingredientId && movement.day >= fromDay);
    const byDay = Map.groupBy(kept.filter(isMade), ({ day }) => day);
    const used = [...byDay].map(([day, movements]) => ({ day, amount: movements.reduce((sum, { amount }) => sum - amount, 0) }));
    return { used: used.filter(({ amount }) => amount !== 0), records: kept.filter((movement): movement is RecordMovement & { id: string } => isRecord(movement)).toReversed() };
  }

  async record(restaurantId: string, request: RecordRequest): Promise<RecordOutcome> {
    let outcome: RecordOutcome = { status: 'saved' };
    await this.change(restaurantId, (kept) => {
      const before = kept.movements.filter(isRecord).filter(({ key }) => key === request.movements[0].key);
      if (before.length > 0) {
        outcome = { status: isSameRecord(before, request.movements) ? 'saved' : 'different' };
        return kept;
      }
      const counts = newerCounts(request, levelsOf(kept));
      outcome = counts.length > 0 ? { status: 'newer', counts } : { status: 'saved' };
      return counts.length > 0 ? kept : withBooked(kept, book(request.movements, levelsOf(kept)));
    });
    return outcome;
  }

  follow(restaurantId: string, read: () => Promise<Following>): Promise<number> {
    return inTurn(`stock/${restaurantId}`, async () => {
      const { orders, recipes, dayOf } = await read();
      let moved = 0;
      await this.change(restaurantId, (kept) => {
        const ids = new Set(orders.map(({ id }) => id));
        const changes = compareOrders(orders, kept.movements.filter(isMade).filter(({ orderId }) => ids.has(orderId)), recipes, dayOf);
        moved = changes.length;
        return moved > 0 ? withBooked(kept, book(changes, levelsOf(kept))) : kept;
      });
      return moved;
    });
  }

  private async read(restaurantId: string): Promise<Kept> {
    return (await this.store.read()).restaurants[restaurantId] ?? NOTHING;
  }

  private async change(restaurantId: string, change: (kept: Kept) => Kept): Promise<void> {
    await this.store.update((file) => {
      const before = file.restaurants[restaurantId] ?? NOTHING;
      const after = change(before);
      return after === before ? file : { ...file, restaurants: { ...file.restaurants, [restaurantId]: after } };
    });
  }
}
