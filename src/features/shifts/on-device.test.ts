// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeLocks, keepSnapshot, OUR_NOON, order, payment, secret } from '@/features/orders/offline/fixtures';
import { changeSale, readSales, SALE_PREFIX, saveSale, type SaleDraft } from '@/features/orders/offline/sales';
import { onDeviceNow } from './on-device';

/** What a device tells us when a shift is counted: what goes by itself, and what somebody has to sort out (MT-118). */

const BEFORE = '2026-12-30T04:30:00.000Z';
const AFTER = '2026-12-30T07:30:00.000Z';
const keep = async (sale: SaleDraft, needsLook = false): Promise<void> => {
  const saved = await saveSale(sale);
  if (!saved.ok) throw new Error(saved.message);
  if (needsLook) await changeSale(saved.sale.id, (kept) => ({ ...kept, state: { kind: 'look', message: 'No.', refusal: null } }));
};
const cash = (paise: number) => ({ payments: [{ method: 'cash' as const, paise }, { method: 'upi' as const, paise: 12_000 - paise }] });

describe('what is on this device when a shift is counted', () => {
  beforeEach(() => {
    localStorage.clear();
    fakeLocks();
    keepSnapshot();
  });

  it('is nothing, or what still goes by itself', async () => {
    expect(onDeviceNow(readSales(), BEFORE)).toEqual({ waiting: 0, needsLook: { sales: 0, cashPaise: 0 } });
    await keep(order('a'));
    await keep(payment('k', [{ secret: secret('a') }]));
    expect(onDeviceNow(readSales(), BEFORE)).toEqual({ waiting: 2, needsLook: { sales: 0, cashPaise: 0 } });
  });

  it('counts a payment held up by its order with that order, as one sale that needs a look', async () => {
    await keep(order('a'), true);
    await keep(payment('k', [{ secret: secret('a') }], cash(5_000)));
    await keep(payment('l', [{ orderId: 'o1' }], cash(1_000)), true);
    expect(onDeviceNow(readSales(), BEFORE)).toEqual({ waiting: 0, needsLook: { sales: 2, cashPaise: 6_000 } });
  });

  it('leaves out one from before the shift, and counts one nobody can read', async () => {
    await keep(payment('k', [{ orderId: 'o1' }]), true);
    localStorage.setItem(`${SALE_PREFIX}lost`, '{');
    expect(onDeviceNow(readSales(), AFTER)).toEqual({ waiting: 0, needsLook: { sales: 1, cashPaise: 0 } });
    expect(onDeviceNow(readSales(), OUR_NOON).needsLook.sales).toBe(1);
  });
});
