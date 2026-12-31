import type { DoneBy } from '@/features/orders/done-by';
import type { FrozenRecord, NewEntry, Shift } from './schema';

/** Storage boundary for shifts and the cash in the drawer (MT-118, ADR-017). Both are only ever added to. */

export interface NewShift {
  readonly kind: 'start';
  readonly id: string;
  readonly paise: number;
  readonly at: string;
  readonly key: string;
  readonly by: DoneBy;
  /** What the shift it starts over should have held. */
  readonly passedOver: FrozenRecord | null;
}

export type Addition = NewShift | (NewEntry & { readonly shiftId: string });

/** What this key saved the first time, when it was sent again. */
export type Saved = Pick<Addition, 'kind' | 'paise'>;

export interface ShiftsRepository {
  latest(restaurantId: string): Promise<Shift | null>;
  find(restaurantId: string, shiftId: string): Promise<Shift | null>;
  /** Newest first, the ones before this number. */
  list(restaurantId: string, before: number | null, limit: number): Promise<readonly Shift[]>;
  /**
   * Adds one row, decided once nobody else can add to this restaurant's shifts, so what it is given is the latest. Nothing
   * is saved when it throws. A key that is already in saves nothing and gives back what it saved then.
   */
  add(restaurantId: string, key: string, decide: (latest: Shift | null) => Promise<Addition>): Promise<Saved | null>;
}
