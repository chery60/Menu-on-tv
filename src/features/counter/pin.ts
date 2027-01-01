import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { MadePin } from './book';
import type { Pin } from './schema';

/** A PIN is kept only as a slow hash with its own salt. It is never logged, and neither leaves the server. */

/** About a tenth of a second and 32 MB for each check. */
const COST: ScryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 2 ** 20 };
const HASH_BYTES = 32;
const SALT_BYTES = 16;

const slowHash = (pin: string, salt: string): Promise<Buffer> =>
  new Promise((resolve, reject) => scrypt(pin, Buffer.from(salt, 'hex'), HASH_BYTES, COST, (error, hash) => (error ? reject(error) : resolve(hash))));

export async function makePin(pin: string): Promise<MadePin> {
  const salt = randomBytes(SALT_BYTES).toString('hex');
  return { id: randomUUID(), salt, hash: (await slowHash(pin, salt)).toString('hex') };
}

const NOBODYS: Pick<Pin, 'salt' | 'hash'> = { salt: '00'.repeat(SALT_BYTES), hash: '00'.repeat(HASH_BYTES) };

/** Just as slow without a PIN to compare with, so how long it takes says nothing. */
export async function isRight(typed: string, pin: Pick<Pin, 'salt' | 'hash'> | null): Promise<boolean> {
  const { salt, hash } = pin ?? NOBODYS;
  return timingSafeEqual(await slowHash(typed, salt), Buffer.from(hash, 'hex')) && pin !== null;
}

/** Why a PIN can't be this one, or null. */
export const whyNot = (pin: string): string | null => (pin === '1234' || /^(\d)\1{3}$/.test(pin) ? 'That one is too easy to guess. Pick another.' : null);

/** One for an owner to pass on. */
export function randomPin(): string {
  const pin = String(randomInt(10_000)).padStart(4, '0');
  return whyNot(pin) ? randomPin() : pin;
}
