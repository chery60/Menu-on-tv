import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import sweepOrders, { config } from '../../../netlify/functions/sweep-orders';
import { getOrdersRepository } from './orders-store';
import { order } from './test-fixtures';

afterEach(() => vi.unstubAllEnvs());

it('the hourly job clears a day-old name from storage with no new order', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'menuontv-sweep-'));
  vi.stubEnv('ORDERS_DATA_FILE', join(directory, 'orders.json'));
  vi.stubEnv('STOCK_DATA_FILE', join(directory, 'stock.json'));
  const placed = new Date(Date.now() - 24 * 60 * 60_000);
  await getOrdersRepository().place({ order: order({ pickupName: 'Asha', placedAt: placed.toISOString() }), secretHash: 'x', startNumber: 1, maxWaiting: 60 }, placed);
  const stored = () => readFile(join(directory, 'orders.json'), 'utf8');
  expect(await stored()).toContain('Asha');
  await sweepOrders();
  expect(await stored()).not.toContain('Asha');
  expect(config.schedule).toBe('@hourly');
  await rm(directory, { recursive: true, force: true });
});
