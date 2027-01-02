import { afterEach, describe, expect, test, vi } from 'vitest';
import { orderSecretSchema, type PlaceOrderInput } from '../../schema';
import { order as guestOrder } from './fixtures';
import { loadMenu, newOrderSecret, placeOrder } from './order-api';

const order: PlaceOrderInput = { secret: newOrderSecret(), service: 'takeaway', tableId: null, pickupName: '', lines: [{ itemId: 'dosa', size: '', quantity: 1, note: '' }], seenTotalPaise: 8000 };

/** Answers each request in turn; 'drop' is a connection that dies. */
function serve(...answers: readonly (readonly [number, unknown] | 'drop')[]) {
  const queue = [...answers];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    void url;
    void init;
    const answer = queue.shift();
    if (!answer || answer === 'drop') throw new TypeError('Failed to fetch');
    return Response.json(answer[1], { status: answer[0] });
  });
  vi.stubGlobal('fetch', fetcher);
  return () => fetcher.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url.replace(order.secret, 'SECRET')}`);
}

afterEach(() => vi.unstubAllGlobals());

test('a secret is 43 base64url characters and never repeats', () => {
  const secrets = Array.from({ length: 500 }, newOrderSecret);
  expect(new Set(secrets).size).toBe(500);
  expect(secrets.every((secret) => orderSecretSchema.safeParse(secret).success)).toBe(true);
});

describe('placing an order', () => {
  test('sends the same order again while the restaurant is busy, and gives up kindly', async () => {
    vi.useFakeTimers();
    const busy = [503, { success: false, error: 'A lot of orders are coming in at once.' }] as const;
    const calls = serve(busy, busy, [201, { success: true, data: { number: 44 } }]);
    const placing = placeOrder('/api/t/x', order, false);
    await vi.runAllTimersAsync();
    expect(await placing).toEqual({ kind: 'placed', number: 44, totalPaise: 8000 });
    expect(calls()).toEqual(Array(3).fill('POST /api/t/x/orders'));

    serve(busy, busy, busy, busy, [404, { success: false }]);
    const failing = placeOrder('/api/t/x', order, false);
    await vi.runAllTimersAsync();
    expect(await failing).toEqual({ kind: 'unsure', message: 'A lot of orders are coming in at once.' });
    vi.useRealTimers();
  });

  test('answers with its number', async () => {
    serve([200, { success: true, data: { number: 42 } }]);
    expect(await placeOrder('/api/t/x', order, false)).toEqual({ kind: 'placed', number: 42, totalPaise: 8000 });
  });

  test('passes on why it was refused, or what was wrong', async () => {
    const refusal = { kind: 'dish', message: 'Masala dosa just sold out.', itemId: 'dosa' };
    serve([409, { success: false, error: refusal.message, refusal }], [400, { success: false, error: 'Check your order.', details: ['pickupName: Keep the name to 30 characters.'] }], [404, { success: false, error: 'Gone' }]);
    expect(await placeOrder('/api/t/x', order, false)).toEqual({ kind: 'refused', refusal });
    expect(await placeOrder('/api/t/x', order, false)).toEqual({ kind: 'invalid', message: 'Keep the name to 30 characters.' });
    expect(await placeOrder('/api/t/x', order, false)).toEqual({ kind: 'gone' });
  });

  test('when the reply is lost, it finds the order that was made', async () => {
    serve('drop', [200, { success: true, data: guestOrder({ number: 42, totalPaise: 5000 }) }]);
    expect(await placeOrder('/api/t/x', order, false)).toEqual({ kind: 'placed', number: 42, totalPaise: 5000 });
  });

  test('when nothing answers, it says so and sends nothing again by itself', async () => {
    const calls = serve('drop', 'drop');
    expect(await placeOrder('/api/t/x', order, false)).toMatchObject({ kind: 'unsure' });
    expect(calls()).toEqual(['POST /api/t/x/orders', 'GET /api/o/SECRET']);
  });

  test('a retry asks about the first try before sending', async () => {
    const calls = serve([404, { success: false }], [200, { success: true, data: { number: 43 } }]);
    expect(await placeOrder('/api/t/x', order, true)).toEqual({ kind: 'placed', number: 43, totalPaise: 8000 });
    expect(calls()).toEqual(['GET /api/o/SECRET', 'POST /api/t/x/orders']);
  });

  test('a retry whose first try went through sends nothing, and answers with what that order costs', async () => {
    const calls = serve([200, { success: true, data: guestOrder({ number: 42, totalPaise: 5000 }) }]);
    expect(await placeOrder('/api/t/x', order, true)).toEqual({ kind: 'placed', number: 42, totalPaise: 5000 });
    expect(calls()).toEqual(['GET /api/o/SECRET']);
  });
});

test('a menu link that stopped working is told apart from a bad connection', async () => {
  serve([404, { success: false }], [500, { success: false }], 'drop');
  expect(await loadMenu('/api/t/x')).toEqual({ kind: 'gone' });
  expect(await loadMenu('/api/t/x')).toEqual({ kind: 'failed' });
  expect(await loadMenu('/api/t/x')).toEqual({ kind: 'failed' });
});
