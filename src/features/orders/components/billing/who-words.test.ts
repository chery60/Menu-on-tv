import { describe, expect, it } from 'vitest';
import type { BillPage } from '../../billing-contract';
import type { DoneBy } from '../../done-by';
import { billDone, byText, orderDone, withTime } from './who-words';

const ravi = { kind: 'person', id: 'u1', name: 'Ravi' } as const;

describe('who did it, in words', () => {
  it('names a person, a display, the guest and the clock, and says when nobody was recorded', () => {
    expect([ravi, { ...ravi, name: null }, { kind: 'display', name: 'Main kitchen' } as const, { kind: 'guest' } as const, { kind: 'clock' } as const, null].map(byText)).toEqual(['Ravi', 'Someone who has left', 'Kitchen display, Main kitchen', 'The guest', 'Closed by the clock', 'Not recorded']);
    const asha = { id: 'u2', name: 'Asha' };
    const self = { id: ravi.id, name: 'Ravi' };
    const doubts: readonly (readonly [Partial<Extract<DoneBy, { kind: 'person' }>>, string])[] = [
      [{ sentBy: asha }, 'Ravi, not confirmed, sent by Asha'],
      [{ sentBy: self }, 'Ravi, not confirmed'],
      [{ sentBy: self, noted: asha }, 'Ravi, not confirmed. We noted Asha.'],
      [{ sentBy: asha, noted: { ...asha, name: null } }, 'Ravi, not confirmed. We noted someone who has left.'],
      [{ isPicked: true }, 'Ravi, picked without a PIN'],
      [{ isPicked: true, sentBy: asha }, 'Ravi, picked without a PIN'],
      [{ isPicked: true, sentBy: asha, noted: asha }, 'Ravi, picked without a PIN. We noted Asha.'],
    ];
    for (const [doubt, says] of doubts) expect(byText({ ...ravi, ...doubt })).toBe(says);
    expect([withTime('Ravi', '4:12 pm'), withTime('Ravi, not confirmed. We noted Asha.', '4:12 pm')]).toEqual(['Ravi, 4:12 pm', 'Ravi, not confirmed. We noted Asha. 4:12 pm']);
  });

  it('puts each name with its own payment on a bill, and has nothing for someone who may not see names', () => {
    const page = { bill: { discount: { paise: 4_000 } }, payments: [{ kind: 'payment', method: 'cash', paise: 30_500, at: '2027-01-01T10:42:00Z' }, { kind: 'refund', method: 'upi', paise: 6_000, at: '2027-01-01T11:00:00Z' }], timeZone: 'Asia/Kolkata', who: { payments: [ravi, null], discount: { ...ravi, name: 'Farhan' } } } as unknown as BillPage;
    expect(billDone(page).map(({ what, by }) => `${what}: ${by}`)).toEqual(['Gave ₹40 off: Farhan', 'Took ₹305, cash: Ravi', 'Gave back ₹60, UPI: Not recorded']);
    expect(billDone({ ...page, who: { payments: [ravi, ravi], allowed: { ...ravi, name: 'Meera' } } }).at(-1)?.what).toBe('Allowed by Meera');
    expect(billDone({ ...page, who: undefined })).toEqual([]);
  });

  it('leaves out what didn’t happen to an order', () => {
    expect(orderDone({ dishesOff: [] })).toEqual([]);
    expect(orderDone({ placedBy: ravi, allowed: ravi, paidBy: null, dishesOff: [{ text: '1 × Idli', by: { kind: 'display', name: 'Main' } }], cancelledBy: { kind: 'clock' } }).map(({ what }) => what)).toEqual(['Took the order', 'Allowed it', 'Took off 1 × Idli', 'Took the payment', 'Not finished in 6 hours']);
  });
});
