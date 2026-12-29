import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceUrl } from './this-device';

const KEY = 'menuontv.device.r1.kitchen';
const URL_HERE = 'http://localhost/k/token-here';
const kitchen = { kind: 'kitchen', name: 'Kitchen display', stationIds: null } as const;
const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('window', { location: { origin: 'http://localhost' }, localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) } });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());

describe('the display this browser already has', () => {
  const action = vi.fn(async () => ({ status: 'ok' as const, url: URL_HERE }));
  beforeEach(() => action.mockClear());

  it('opens without asking the server when the owner stays signed in', async () => {
    stored.set(KEY, URL_HERE);
    expect((await deviceUrl('r1', action, kitchen)).url).toBe(URL_HERE);
    expect(action).not.toHaveBeenCalled();
  });

  it('is offered to the server when signing out, so it isn’t made again', async () => {
    stored.set(KEY, URL_HERE);
    await deviceUrl('r1', action, { ...kitchen, signOut: true });
    expect(action).toHaveBeenCalledWith({ ...kitchen, signOut: true, held: 'token-here' });
  });

  it('is left alone when another one is wanted, or when it no longer works', async () => {
    stored.set(KEY, URL_HERE);
    await deviceUrl('r1', action, { ...kitchen, signOut: true }, true);
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));
    await deviceUrl('r1', action, { ...kitchen, signOut: true });
    expect(action.mock.calls).toEqual([[{ ...kitchen, signOut: true }], [{ ...kitchen, signOut: true }]]);
  });
});
