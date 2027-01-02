import { scryptSync } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { isRight, makePin } from './pin';

// The other tests hash at no cost (vitest.setup.mts). This one holds the real cost, which must never go down.
vi.unmock('node:crypto');

it('hashes a PIN at the full cost, with a salt of its own', async () => {
  const [first, second] = [await makePin('9072'), await makePin('9072')];
  const full = scryptSync('9072', Buffer.from(first.salt, 'hex'), 32, { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  expect(first.hash).toBe(full.toString('hex'));
  expect(Buffer.from(first.salt, 'hex')).toHaveLength(16);
  expect(second.salt).not.toBe(first.salt);
  expect([await isRight('9072', first), await isRight('9073', first), await isRight('9072', null)]).toEqual([true, false, false]);
});
