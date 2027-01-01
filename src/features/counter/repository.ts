import { dataFilePath } from '@/lib/data-path';
import { openDocumentStore, type DocumentStore } from '@/lib/document-store';
import { EMPTY_BOOK } from './book';
import { counterFileSchema, type Book, type CounterFile } from './schema';

/** Storage boundary for PINs, wrong tries and who is in at each counter. A change runs on the latest copy, one at a time across all servers. */
export class CounterRepository {
  private readonly store: DocumentStore<CounterFile>;

  constructor(filePath: string) {
    this.store = openDocumentStore<CounterFile>({ name: 'counter', filePath, createInitial: () => ({ version: 1, restaurants: {} }), parse: (raw) => counterFileSchema.parse(raw) });
  }

  async book(restaurantId: string): Promise<Book> {
    return (await this.store.read()).restaurants[restaurantId] ?? EMPTY_BOOK;
  }

  /** Saves the changed book, and gives back what the change found out. */
  async update<R>(restaurantId: string, change: (book: Book) => readonly [Book, R]): Promise<R> {
    let result: { readonly value: R } | null = null;
    await this.store.update((file) => {
      const before = file.restaurants[restaurantId] ?? EMPTY_BOOK;
      const [after, value] = change(before);
      result = { value };
      return after === before ? file : { ...file, restaurants: { ...file.restaurants, [restaurantId]: after } };
    });
    // The store ran the change, or it threw.
    return (result as unknown as { readonly value: R }).value;
  }
}

export function getCounterRepository(): CounterRepository {
  return new CounterRepository(dataFilePath('counter.json', process.env.COUNTER_DATA_FILE));
}
