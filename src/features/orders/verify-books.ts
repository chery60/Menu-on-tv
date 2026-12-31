import type { Restaurant } from '@/features/accounts/schema';
import type { RestaurantAccess } from '@/features/accounts/session';
import { type Bill, type BillPayment, type OrderSource, type PayMethod } from './bill';
import { putBill } from './verify-storage';

/** QA's bills for the reports (MT-117), with the figures a check chose. They go straight in storage, so nothing under test works them out. */

/** A moment in Bengaluru: `at('2026-12-28 13:10')`. */
export const at = (local: string): number => Date.parse(`${local.replace(' ', 'T')}:00+05:30`);
/** The ordering day at a moment: 4 am to 4 am in Bengaluru. */
const dayAt = (time: number): string => new Date(time + 5.5 * 3_600_000 - 4 * 3_600_000).toISOString().slice(0, 10);
const iso = (time: number): string => new Date(time).toISOString();
const rupee = (amount: number): number => Math.round(amount * 100);

export interface Sold {
  readonly dish: string;
  /** Left out for a bill from before the update. */
  readonly id?: string;
  readonly category?: string;
  readonly size?: string;
  readonly quantity?: number;
  /** For one, in rupees. */
  readonly each: number;
  /** What the menu charged, for one at a deal. */
  readonly menu?: number;
}

export const DISHES = {
  dosa: { dish: 'Masala dosa', id: 'dosa', category: 'Mains', each: 120 },
  half: { dish: 'Thali', id: 'thali', category: 'Mains', size: 'Half', each: 90 },
  full: { dish: 'Thali', id: 'thali', category: 'Mains', size: 'Full', each: 150 },
  biryani: { dish: 'Biryani', id: 'biryani', category: 'Rice', each: 250 },
  chai: { dish: 'Chai', id: 'chai', category: 'Drinks', each: 30 },
  lassi: { dish: 'Lassi', id: 'lassi', category: 'Drinks', each: 50, menu: 70 },
} as const satisfies Record<string, Sold>;

export interface Sale {
  /** When it was paid, as `at` takes it. */
  readonly when: string;
  readonly sold: readonly Sold[];
  /** In rupees. */
  readonly off?: number;
  /** In rupees. Nothing for a bill of ₹0. */
  readonly paid: Partial<Record<PayMethod, number>>;
  readonly from?: OrderSource | readonly (readonly [OrderSource, number])[];
  readonly table?: string | null;
  /** When a payment taken without internet reached us. */
  readonly reached?: string;
  readonly reason?: string;
}

export const accessOf = (restaurant: Restaurant, role: 'owner' | 'staff' = 'owner'): RestaurantAccess => ({ restaurant, role }) as unknown as RestaurantAccess;

/** A restaurant's book of bills, numbered as they are written. */
export class Books {
  private bills = 0;
  private refunds = 0;
  constructor(private readonly restaurant: Restaurant) {}

  async sell({ when, sold, off = 0, paid, from = 'counter', table = null, reached, reason = 'Regular' }: Sale): Promise<Bill> {
    const number = (this.bills += 1);
    const time = at(when);
    const id = `${this.restaurant.id}-b${number}`.slice(-60);
    const isOld = sold.some((line) => line.id === undefined);
    const subtotal = sold.reduce((sum, line) => sum + line.each * (line.quantity ?? 1), 0);
    const places = typeof from === 'string' ? ([[from, subtotal - off]] as const) : from;
    const bill: Bill = {
      id,
      restaurantId: this.restaurant.id,
      number,
      businessDay: dayAt(time),
      createdAt: iso(time),
      restaurant: { name: this.restaurant.name, address: '', phone: '', footer: '' },
      table,
      orderNumbers: places.map((_, index) => number * 10 + index),
      ...(isOld ? {} : { orders: places.map(([source, amount], index) => ({ number: number * 10 + index, source, placedAt: iso(time - 40 * 60_000), paidPaise: rupee(amount) })) }),
      lines: sold.map((line) => ({
        name: line.dish,
        size: line.size ?? '',
        quantity: line.quantity ?? 1,
        paise: rupee(line.each),
        ...(line.menu ? { deal: { name: 'Lassi hour', menuPaise: rupee(line.menu) } } : {}),
        ...(line.id === undefined ? {} : { itemId: line.id, categoryId: `c-${line.category}`, categoryName: line.category }),
      })),
      subtotalPaise: rupee(subtotal),
      discount: off > 0 ? { paise: rupee(off), percent: null, reason } : null,
      totalPaise: rupee(subtotal - off),
      ...(reached ? { slip: `QAA-${number}`, receivedAt: iso(at(reached)) } : {}),
    };
    const payments = (Object.entries(paid) as [PayMethod, number][]).map(([method, amount]): BillPayment => ({ id: `${id}-${method}`, restaurantId: this.restaurant.id, billId: id, kind: 'payment', method, paise: rupee(amount), businessDay: bill.businessDay, key: `${id}-${method}`, at: bill.createdAt }));
    await putBill(bill, payments);
    return bill;
  }

  /** Money given back for a bill, on the day it is given. */
  async giveBack({ id }: Bill, when: string, method: PayMethod, amount: number): Promise<void> {
    const key = `${id}-r${(this.refunds += 1)}`;
    await putBill(null, [{ id: key, restaurantId: this.restaurant.id, billId: id, kind: 'refund', method, paise: rupee(amount), businessDay: dayAt(at(when)), key, at: iso(at(when)) }]);
  }
}
