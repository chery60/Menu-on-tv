import { describe, expect, test } from 'vitest';
import { placeOrderSchema } from '../../schema';
import { addLine, lineKey, priceCart, quantityOf, removeProblems, roomFor, rupees, setNote, setQuantity, takeOne, toOrder, type Cart, type CartLine } from './cart';
import { dish, menu } from './fixtures';
import { newOrderSecret } from './order-api';

const line = (changes: Partial<CartLine> = {}): CartLine => ({ itemId: 'dosa', name: 'Masala dosa', size: '', quantity: 1, note: '', ...changes });

describe('changing the cart', () => {
  test('adding the same dish, size and note raises its quantity; another note is its own line', () => {
    const cart = [line(), line(), line({ note: 'less spicy' })].reduce<Cart>(addLine, []);
    expect(cart.map(({ quantity, note }) => [quantity, note])).toEqual([[2, ''], [1, 'less spicy']]);
  });

  test('20 of a dish is the limit across its sizes and notes', () => {
    const cart = [line({ size: 'Half', quantity: 15 }), line({ size: 'Full', quantity: 9 })].reduce<Cart>(addLine, []);
    expect(quantityOf(cart, 'dosa')).toBe(20);
    expect(roomFor(cart, 'dosa')).toBe(0);
    expect(addLine(cart, line({ note: 'crisp' }))).toBe(cart);
    expect(setQuantity(cart, lineKey(line({ size: 'Full' })), 12)[1]?.quantity).toBe(5);
  });

  test('30 lines is the limit', () => {
    const cart = Array.from({ length: 31 }, (_, index) => line({ itemId: `d${index}` })).reduce<Cart>(addLine, []);
    expect(cart).toHaveLength(30);
  });

  test('one fewer from the menu takes the line added last, and removes it at zero', () => {
    const cart = [line({ quantity: 2 }), line({ note: 'crisp' })].reduce<Cart>(addLine, []);
    expect(takeOne(cart, 'dosa')).toEqual([line({ quantity: 2 })]);
    expect(takeOne([], 'dosa')).toEqual([]);
  });

  test('a note that makes two lines the same joins them', () => {
    const cart = [line({ quantity: 2 }), line({ note: 'crisp' })].reduce<Cart>(addLine, []);
    expect(setNote(cart, lineKey(line({ note: 'crisp' })), '')).toEqual([line({ quantity: 3 })]);
    expect(setNote(cart, lineKey(line()), 'no onion').map((item) => item.note)).toEqual(['no onion', 'crisp']);
  });
});

describe('pricing the cart', () => {
  const live = menu([
    dish({ id: 'dosa', name: 'Masala dosa', prices: [{ size: 'Half', paise: 5000 }, { size: 'Full', paise: 9050 }] }),
    dish({ id: 'idli', name: 'Idli', soldOut: true }),
  ]);

  test('takes every price from the menu, by size', () => {
    const priced = priceCart([line({ size: 'Half', quantity: 2 }), line({ size: 'Full' })], live);
    expect(priced).toMatchObject({ totalPaise: 19050, dishes: 3, blocked: false });
  });

  test('a dish that sold out, left the menu or lost its size is named, priced at nothing and blocks the order', () => {
    const cart = [line({ size: 'Half' }), line({ itemId: 'idli', name: 'Idli' }), line({ itemId: 'poha', name: 'Poha' }), line({ size: 'Large' })];
    const priced = priceCart(cart, live);
    expect(priced.lines.map((item) => item.problem)).toEqual([null, 'sold-out', 'gone', 'gone']);
    expect(priced.lines[2]?.name).toBe('Poha');
    expect(priced).toMatchObject({ totalPaise: 5000, blocked: true });
    expect(removeProblems(cart, priced)).toEqual([line({ size: 'Half' })]);
  });

  test('an order carries the total the guest saw but no prices or names, and passes the server’s check', () => {
    const order = toOrder([line({ size: 'Half', note: 'crisp' })], { secret: newOrderSecret(), service: 'takeaway', tableId: null, pickupName: 'Asha', seenTotalPaise: 5000 });
    expect(order.lines).toEqual([{ itemId: 'dosa', size: 'Half', quantity: 1, note: 'crisp' }]);
    expect(placeOrderSchema.safeParse(order).success).toBe(true);
  });
});

test('money reads as people write it', () => {
  expect([8000, 124000, 4950, 12345600].map(rupees)).toEqual(['₹80', '₹1,240', '₹49.50', '₹1,23,456']);
});
