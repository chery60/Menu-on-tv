import { dataFilePath } from '@/lib/data-path';
import { databasePool, openDocumentStore, type DocumentStore } from '@/lib/document-store';
import type { StockLedger } from './ledger';
import { FileStockLedger } from './ledger-file';
import { PostgresStockLedger } from './ledger-postgres';
import { stockBookSchema, stockFileSchema, type StockBook, type StockFile } from './schema';

/** Where stock is kept (ADR-016): ingredients and recipes in a document, what happened to them in tables. */

const NOTHING: StockBook = { ingredients: [], recipes: [] };

class StockBooksRepository {
  private readonly store: DocumentStore<StockFile>;

  constructor(filePath: string) {
    this.store = openDocumentStore<StockFile>({ name: 'stock', filePath, createInitial: () => ({ version: 1, restaurants: {} }), parse: (raw) => stockFileSchema.parse(raw) });
  }

  async get(restaurantId: string): Promise<StockBook> {
    return (await this.store.read()).restaurants[restaurantId] ?? NOTHING;
  }

  /** Restaurants that track something. */
  async tracking(): Promise<readonly string[]> {
    return Object.entries((await this.store.read()).restaurants).flatMap(([id, { ingredients }]) => (ingredients.length > 0 ? [id] : []));
  }

  /** Applies a change to the latest book. If the change throws, or its result couldn't be read back, nothing is saved. */
  async update(restaurantId: string, change: (book: StockBook) => StockBook): Promise<void> {
    await this.store.update((file) => ({ ...file, restaurants: { ...file.restaurants, [restaurantId]: stockBookSchema.parse(change(file.restaurants[restaurantId] ?? NOTHING)) } }));
  }
}

export const getStockBooks = (): StockBooksRepository => new StockBooksRepository(dataFilePath('stock.json', process.env.STOCK_DATA_FILE));

/** The tables when Netlify Database is configured, else a JSON file. */
export function getStockLedger(): StockLedger {
  const pool = databasePool();
  return pool ? new PostgresStockLedger(pool) : new FileStockLedger(dataFilePath('stock-levels.json', process.env.STOCK_LEVELS_DATA_FILE));
}
