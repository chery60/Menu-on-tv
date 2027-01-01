import type { Order } from '@/features/orders/schema';
import type { NewerCount } from './contract';
import type { Levels, RecordMovement, RecordRequest } from './movements';
import type { Recipe } from './schema';

/** Storage boundary for what happened to each ingredient and what is left of it (ADR-016). Movements are only ever added. */

/** `different`: this key already saved other numbers. `newer`: someone counted since the person looked. Neither saves anything. */
export type RecordOutcome = { readonly status: 'saved' } | { readonly status: 'different' } | { readonly status: 'newer'; readonly counts: readonly NewerCount[] };

export interface Following {
  readonly orders: readonly Order[];
  readonly recipes: readonly Recipe[];
  readonly dayOf: (at: string) => string;
}

export interface History {
  /** What dishes took each day, less what was put back. Days that come to nothing are left out. */
  readonly used: readonly { readonly day: string; readonly amount: number }[];
  /** What people entered, newest first. */
  readonly records: readonly (RecordMovement & { readonly id: string })[];
}

export interface StockLedger {
  /** Of every ingredient that has moved. */
  levels(restaurantId: string): Promise<Levels>;
  /** From one ordering day on. */
  history(restaurantId: string, ingredientId: string, fromDay: string): Promise<History>;
  /** All of it, or nothing. */
  record(restaurantId: string, request: RecordRequest): Promise<RecordOutcome>;
  /** Makes stock agree with these orders and says how many movements that took. `read` runs once nobody else can move this restaurant's stock, so what it reads is the latest. */
  follow(restaurantId: string, read: () => Promise<Following>): Promise<number>;
}

