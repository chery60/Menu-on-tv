import { describe, expect, it } from 'vitest';
import { SALE_PREFIX } from '@/features/orders/offline/sales';
import { SNAPSHOT_KEY } from '@/features/orders/offline/snapshot';
import { COUNTER_KEYS, pairedPath } from './pair-screen';

describe('where a paired screen goes', () => {
  it('follows the server’s path, and falls back to a TV’s own page', () => {
    expect(pairedPath({ token: 'abc', path: '/k/abc' })).toBe('/k/abc');
    expect(pairedPath({ token: 'abc' })).toBe('/s/abc');
  });

  it('never leaves this site', () => {
    expect(pairedPath({ path: '//evil.example' })).toBeNull();
    expect(pairedPath({ path: 'https://evil.example', token: 'abc' })).toBe('/s/abc');
    expect(pairedPath(undefined)).toBeNull();
  });
});

it('looks for unsent sales and the menu where the counter keeps them', () => {
  expect(COUNTER_KEYS).toEqual({ sale: SALE_PREFIX, menu: SNAPSHOT_KEY });
});
