import { describe, expect, it } from 'vitest';
import { pairedPath } from './pair-screen';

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
