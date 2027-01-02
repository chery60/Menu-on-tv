import { expect } from 'vitest';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { KitchenMove, Order, OrderLine } from '@/features/orders/schema';
import { boardOf, cart, dishes, openCafe, pass, tap, type Cafe } from '@/features/orders/verify-harness';
import { storedStock } from '@/features/orders/verify-storage';
import type { BillingActions } from '@/features/orders/billing-contract';
import type { CounterActions } from '@/features/orders/counter-contract';
import type { OrderingActions } from '@/features/orders/setup-contract';
import { generateToken } from '@/features/screens/tokens';
import type { OwnerStockActions, RecordKind, StockActions, StockActionState, StockUnit } from './contract';

/** QA's café with a stock room (MT-116): everything goes through the owner app's actions and the kitchen's address, and what is left is read as it lies in storage, so nothing on the way can catch up what was missed. */

export type AllActions = OrderingActions & CounterActions & BillingActions;
export type AllStockActions = StockActions & OwnerStockActions;

export class Shop {
  private constructor(
    readonly cafe: Cafe,
    private readonly orders: AllActions,
    private readonly stock: AllStockActions,
    /** What Next.js was asked to do once the reply is sent. */
    private readonly tasks: (() => Promise<void>)[],
  ) {}

  static async open(orders: AllActions, stock: AllStockActions, tasks: (() => Promise<void>)[], signIn: (cafe: Cafe) => void): Promise<Shop> {
    const cafe = await openCafe();
    signIn(cafe);
    return new Shop(cafe, orders, stock, tasks);
  }

  /** Runs what waited for the replies, as Next.js does. `lost`: the server stopped before it could. */
  async settle(lost = false): Promise<void> {
    const waiting = this.tasks.splice(0);
    if (!lost) await Promise.all(waiting.map((task) => task()));
  }

  async track(name: string, change: { readonly unit?: StockUnit; readonly count?: string; readonly uses?: Readonly<Record<string, string>> } = {}): Promise<string> {
    const added = await works(this.stock.addIngredientAction({ name, unit: change.unit ?? 'kg' }));
    const id = added.ingredientId ?? '';
    if (change.count) await works(this.record('counted', id, change.count));
    if (change.uses) await this.teach(id, change.uses);
    // A recipe counts from when it is saved, so what follows is made after it.
    pass(1);
    return id;
  }

  /** `{ dosa: '100 g', 'thali Half': '50 g' }` */
  async teach(ingredientId: string, uses: Readonly<Record<string, string | null>>): Promise<void> {
    await works(
      this.stock.saveUsesAction(
        Object.entries(uses).map(([dish, amount]) => {
          const [itemId, size = ''] = dish.split(' ');
          return { itemId, size, ingredientId, amount };
        }),
      ),
    );
  }

  record(kind: RecordKind, ingredientId: string, amount: string, change: { readonly key?: string; readonly seenCountAt?: string | null } = {}): Promise<StockActionState> {
    return this.stock.recordStockAction({ kind, key: change.key ?? generateToken(), entries: [{ ingredientId, amount, seenCountAt: change.seenCountAt ?? null }] });
  }

  async sell(...wanted: readonly string[]): Promise<{ readonly id: string; readonly number: number; readonly paise: number }> {
    const { sent, message } = await this.orders.placeCounterOrderAction(cart(dishes(...wanted), { service: 'takeaway' }));
    if (!sent) throw new Error(`Refused: ${message}`);
    return { id: sent.orderId, number: sent.number, paise: sent.totalPaise };
  }

  async pay(orderId: string, paise: number, key = generateToken()): Promise<void> {
    const state = await this.orders.takePaymentAction({ key, orderIds: [orderId], leftOutIds: [], seenTotalPaise: paise, discount: null, payments: [{ method: 'cash', paise }] });
    expect(state, `Not paid: ${state.message}`).toMatchObject({ status: 'ok' });
  }

  /** What the kitchen's display answers. */
  async taps(move: KitchenMove): Promise<number> {
    return (await tap(this.cafe.kitchen, move)).status;
  }

  async order(orderId: string): Promise<Order> {
    const [order] = await getOrdersRepository().byIds(this.cafe.id, [orderId], new Date());
    if (!order) throw new Error('No such order.');
    return order;
  }

  async lines(orderId: string): Promise<readonly OrderLine[]> {
    return (await this.order(orderId)).lines;
  }

  /** What is left as it lies in storage, once the replies are out. */
  async left(ingredientId: string): Promise<number | null | undefined> {
    await this.settle();
    return (await storedStock(this.cafe.id)).levels.get(ingredientId);
  }

  board() {
    return boardOf(this.cafe.kitchen);
  }
}

export const works = async (action: Promise<StockActionState>): Promise<StockActionState> => {
  const state = await action;
  expect(state, state.message).toMatchObject({ status: 'ok' });
  return state;
};

/** Portions taken and not given back, for each order's line and ingredient. */
export async function portionsHeld(restaurantId: string): Promise<ReadonlyMap<string, number>> {
  const { movements } = await storedStock(restaurantId);
  return movements
    .filter(({ kind }) => kind === 'made')
    .reduce<ReadonlyMap<string, number>>((held, { orderId, lineId, ingredientId, portions = 0 }) => {
      const key = `${orderId}/${lineId}/${ingredientId}`;
      return new Map([...held, [key, (held.get(key) ?? 0) + portions]]);
    }, new Map());
}
