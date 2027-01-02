import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
const { paiseFrom, readDiscount, readPayments } = await import('./payment-sheet');
const { rupees } = await import('../guest/cart');
const amounts = (change = {}) => ({ cash: '', upi: '', card: '', ...change });

it('writes money below zero with the sign first, as on a day with more given back than taken', () => {
  expect([rupees(-10_000), rupees(0)]).toEqual(['−₹100', '₹0']);
});

describe('typed money', () => {
  it('reads rupees as paise, and refuses anything else', () => {
    expect(['500', ' ₹1,250.5 ', '0.05'].map(paiseFrom)).toEqual([50_000, 125_050, 5]);
    expect(['', 'abc', '-5', '1.234', '5e3'].map(paiseFrom)).toEqual([null, null, null, null, null]);
  });

  it('a mix must add up to what is due', () => {
    expect(readPayments('mix', amounts({ cash: '200', upi: '300' }), 50_000)).toEqual({ payments: [{ method: 'cash', paise: 20_000 }, { method: 'upi', paise: 30_000 }], problem: null });
    expect(readPayments('mix', amounts({ cash: '200', upi: '200' }), 50_000).problem).toBe('₹100 left to take.');
    expect(readPayments('mix', amounts({ cash: '600' }), 50_000).problem).toBe('That’s ₹100 too much.');
    expect(readPayments(null, amounts(), 50_000).problem).toBe('Pick how they paid.');
    expect(readPayments(null, amounts(), 0)).toEqual({ payments: [], problem: null });
  });

  it('a discount needs a sensible amount and a reason', () => {
    expect(readDiscount({ kind: 'amount', value: '50', reason: ' Late ' }, 20_000).discount).toEqual({ kind: 'amount', value: 5_000, reason: 'Late' });
    expect(readDiscount({ kind: 'percent', value: '101', reason: 'x' }, 20_000).problem).toContain('more than');
    expect(readDiscount({ kind: 'percent', value: 'ten', reason: 'x' }, 20_000).problem).toBe('Type the discount.');
    expect(readDiscount({ kind: 'percent', value: '10', reason: '' }, 20_000).problem).toContain('what the discount is for');
  });
});
