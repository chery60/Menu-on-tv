import type * as Crypto from 'node:crypto';
import { vi } from 'vitest';

/** A PIN's hash is slow on purpose, and the counter's tests make dozens: here each takes no time. `pin.test.ts` keeps the real one. */
vi.mock('node:crypto', async (original) => {
  const real = await original<typeof Crypto>();
  const scrypt = (...[secret, salt, bytes, options, done]: Parameters<typeof Crypto.scrypt>) => real.scrypt(secret, salt, bytes, { ...options, N: 2 }, done);
  return { ...real, scrypt };
});
