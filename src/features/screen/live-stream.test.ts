// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openLiveStream, probeStream, RETRY_MAX_MS, retryDelay, SILENT_LIMIT_MS, type ProbeResult, type StreamSource } from './live-stream';

/** A stand-in EventSource the test drives: it can announce versions, be revoked, and fail like a browser does. */
class FakeSource implements StreamSource {
  readyState = 0;
  closed = false;
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  addEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  emit(type: string, data?: string): void {
    const event = Object.assign(new Event(type), { data });
    (this.listeners.get(type) ?? []).forEach((listener) => listener(event));
  }

  opened(): void {
    this.readyState = 1;
    this.emit('open');
  }

  /** A reconnect that got an HTTP error: the browser closes the stream for good. */
  givesUp(): void {
    this.readyState = 2;
    this.emit('error');
  }
}

/** Runs the stream with fake sources, answers and timers; `waits` records each delay the stream asked for. */
function harness(answers: ProbeResult[] = []) {
  const sources: FakeSource[] = [];
  const waits: number[] = [];
  let pending: (() => void) | null = null;
  const versions: string[] = [];
  const pickups: string[] = [];
  const gone = vi.fn();
  const probe = vi.fn(async (): Promise<ProbeResult> => answers.shift() ?? { status: 200, retryAfterSeconds: null, is: 'stream' });
  const stop = openLiveStream({
    url: '/api/s/token/events',
    onVersion: (version) => versions.push(version),
    onPickup: (data) => pickups.push(data),
    onGone: gone,
    open: () => {
      const source = new FakeSource();
      sources.push(source);
      return source;
    },
    probe,
    schedule: (run, ms) => {
      waits.push(ms);
      pending = run;
      return () => {
        pending = null;
      };
    },
  });
  /** Lets the waiting timer fire and the probe answer. */
  const elapse = async (): Promise<void> => {
    const run = pending;
    pending = null;
    run?.();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { sources, waits, versions, pickups, gone, probe, stop, elapse, current: () => sources[sources.length - 1], waiting: () => pending !== null };
}

describe('openLiveStream', () => {
  // Chance at its longest, so a wait is a whole number. What it does is checked with retryDelay.
  beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0));
  afterEach(() => void vi.restoreAllMocks());

  it('passes on the versions the stream announces, and stops for good when the link is revoked', () => {
    const tv = harness();
    tv.current().opened();
    tv.current().emit('version', 'v1');
    tv.current().emit('version', 'v2');
    expect(tv.versions).toEqual(['v1', 'v2']);
    tv.current().emit('revoked');
    expect(tv.gone).toHaveBeenCalledOnce();
    expect(tv.current().closed).toBe(true);
  });

  it('passes on ready numbers apart from the version', () => {
    const tv = harness();
    tv.current().opened();
    tv.current().emit('pickup', '{"numbers":[]}');
    expect([tv.pickups, tv.versions]).toEqual([['{"numbers":[]}'], []]);
  });

  it('leaves the browser to reconnect while it is still trying', () => {
    const tv = harness();
    tv.current().opened();
    tv.current().readyState = 0;
    tv.current().emit('error');
    expect(tv.waiting()).toBe(false);
    expect(tv.sources).toHaveLength(1);
  });

  it('opens a new stream when the browser gives up after an HTTP error, and hears the menu change on it', async () => {
    const tv = harness();
    tv.current().opened();
    tv.current().givesUp();
    expect(tv.waits).toEqual([2_000]);
    await tv.elapse();
    expect(tv.probe).toHaveBeenCalledWith('/api/s/token/events');
    expect(tv.sources).toHaveLength(2);
    tv.current().opened();
    tv.current().emit('version', 'v2');
    expect(tv.versions).toEqual(['v2']);
  });

  it('waits as long as the server’s Retry-After asks after a 429, then goes back to live', async () => {
    const tv = harness([{ status: 429, retryAfterSeconds: 40, is: 'other' }]);
    tv.current().givesUp();
    await tv.elapse();
    expect(tv.waits).toEqual([2_000, 40_000]);
    expect(tv.sources).toHaveLength(1);
    await tv.elapse();
    expect(tv.sources).toHaveLength(2);
  });

  it('backs off longer each time the server keeps failing, up to 15 seconds, and starts over once a stream opens', async () => {
    const failing = Array.from({ length: 7 }, () => ({ status: 502, retryAfterSeconds: null, is: 'other' as const }));
    const tv = harness(failing);
    tv.current().givesUp();
    for (let i = 0; i < 7; i += 1) await tv.elapse();
    expect(tv.waits).toEqual([2_000, 4_000, 8_000, 15_000, 15_000, 15_000, 15_000, 15_000]);
    await tv.elapse();
    tv.current().opened();
    tv.current().givesUp();
    expect(tv.waits.at(-1)).toBe(2_000);
  });

  it('tries again when there is no network, and gives up for good only when the link no longer works', async () => {
    const tv = harness([{ status: 0, retryAfterSeconds: null, is: 'other' }, { status: 404, retryAfterSeconds: null, is: 'removed' }]);
    tv.current().givesUp();
    await tv.elapse();
    expect(tv.gone).not.toHaveBeenCalled();
    await tv.elapse();
    expect(tv.gone).toHaveBeenCalledOnce();
    expect(tv.waiting()).toBe(false);
    expect(tv.sources).toHaveLength(1);
  });

  it('keeps trying through answers that aren’t ours, whatever they say', async () => {
    const answers = [404, 410, 200].map((status): ProbeResult => ({ status, retryAfterSeconds: null, is: 'other' }));
    const tv = harness([...answers]);
    tv.current().givesUp();
    for (let n = 0; n < 3; n += 1) await tv.elapse();
    expect(tv.gone).not.toHaveBeenCalled();
    expect(tv.sources).toHaveLength(1);
    await tv.elapse();
    expect(tv.sources).toHaveLength(2);
  });

  it('opens a new stream when the one it has goes silent', async () => {
    vi.useFakeTimers();
    try {
      const tv = harness();
      tv.current().opened();
      vi.advanceTimersByTime(SILENT_LIMIT_MS - 1);
      tv.current().emit('version', 'v1');
      vi.advanceTimersByTime(SILENT_LIMIT_MS - 1);
      expect(tv.current().closed).toBe(false);
      vi.advanceTimersByTime(1);
      expect(tv.current().closed).toBe(true);
      await tv.elapse();
      expect(tv.sources).toHaveLength(2);
      tv.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('tries at once when the network is back, and starts its waits over', async () => {
    const tv = harness(Array.from({ length: 5 }, () => ({ status: 0, retryAfterSeconds: null, is: 'other' as const })));
    tv.current().givesUp();
    for (let n = 0; n < 4; n += 1) await tv.elapse();
    expect(tv.waits.at(-1)).toBe(15_000);
    window.dispatchEvent(new Event('online'));
    expect(tv.probe).toHaveBeenCalledTimes(5);
    await vi.waitFor(() => expect(tv.waits.at(-1)).toBe(2_000));
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(tv.sources).toHaveLength(2));
    tv.stop();
  });

  it('leaves an open stream alone when the network comes back, and the wait our server asked for', async () => {
    const tv = harness([{ status: 429, retryAfterSeconds: 40, is: 'other' }]);
    tv.current().opened();
    window.dispatchEvent(new Event('online'));
    expect([tv.probe.mock.calls.length, tv.sources.length]).toEqual([0, 1]);
    tv.current().givesUp();
    await tv.elapse();
    expect(tv.waits.at(-1)).toBe(40_000);
    window.dispatchEvent(new Event('online'));
    expect(tv.probe).toHaveBeenCalledTimes(1);
    expect(tv.waiting()).toBe(true);
    tv.stop();
  });

  it('stops trying once the player closes it', async () => {
    const tv = harness();
    tv.current().givesUp();
    tv.stop();
    expect(tv.waiting()).toBe(false);
    await tv.elapse();
    window.dispatchEvent(new Event('online'));
    expect(tv.probe).not.toHaveBeenCalled();
    expect(tv.sources).toHaveLength(1);
  });
});

describe('retryDelay', () => {
  const LONGEST = 0;
  const SHORTEST = 1;

  it('starts at 2 seconds, doubles to 15, and never comes sooner than Retry-After', () => {
    expect([1, 2, 3, 4, 7, 20].map((failures) => retryDelay(failures, null, LONGEST))).toEqual([2_000, 4_000, 8_000, 15_000, RETRY_MAX_MS, RETRY_MAX_MS]);
    for (const chance of [LONGEST, SHORTEST]) expect(retryDelay(1, 45, chance)).toBe(45_000);
    expect(retryDelay(7, 5, LONGEST)).toBe(RETRY_MAX_MS);
  });

  it('comes up to a third sooner by chance, so TVs that lost us together don’t come back in the same second', () => {
    expect([1, 4, 20].map((failures) => Math.round(retryDelay(failures, null, SHORTEST)))).toEqual([1_333, 10_000, 10_000]);
    const waits = Array.from({ length: 50 }, () => retryDelay(4));
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(10_000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(15_000);
    expect(new Set(waits.map((ms) => Math.floor(ms / 1_000))).size).toBeGreaterThan(2);
  });
});

describe('probeStream', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the status and Retry-After, then hangs up', async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        signal = init?.signal ?? undefined;
        return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '37' } });
      }),
    );
    expect(await probeStream('/api/s/token/events')).toEqual({ status: 429, retryAfterSeconds: 37, is: 'other' });
    expect(signal?.aborted).toBe(true);
  });

  it('tells our stream and a removed TV from everything else', async () => {
    const what = async (status: number, headers: Record<string, string>, body = '') => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status, headers })));
      return (await probeStream('/api/s/token/events')).is;
    };
    expect(await what(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })).toBe('stream');
    expect(await what(404, { 'X-MenuOnTV-Screen': 'removed' })).toBe('removed');
    expect(await what(404, {}, '{"details":["menuontv: this screen was removed"]}')).toBe('removed');
    for (const status of [200, 404, 410]) expect(await what(status, { 'Content-Type': 'text/html' })).toBe('other');
  });

  it('works in an old TV browser that can’t cancel a request', async () => {
    vi.stubGlobal('AbortController', undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { headers: { 'Content-Type': 'text/event-stream' } })));
    expect((await probeStream('/api/s/token/events')).is).toBe('stream');
  });

  it('answers 0 when there is no network', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await probeStream('/api/s/token/events')).toEqual({ status: 0, retryAfterSeconds: null, is: 'other' });
  });
});
