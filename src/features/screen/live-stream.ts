import { linkAnswer } from '@/features/screens/tv-answer';
import { fetchInTime } from './ask';

/**
 * A TV's live updates (MT-23): a server-sent event stream that says when the menu changed. A browser gives up on an
 * EventSource for good when a reconnect gets an HTTP error (a 429, a 502, a 404) and never says which, so this asks
 * the stream's address what it answers, waits as long as the server's Retry-After asks (and longer each time it
 * fails), and opens a new stream once the address answers again. A network that comes back is tried at once.
 */

/** The parts of an EventSource the player uses. */
export interface StreamSource {
  readonly readyState: number;
  addEventListener(type: 'open' | 'version' | 'pickup' | 'revoked' | 'error', listener: (event: Event) => void): void;
  close(): void;
}

export interface ProbeResult {
  /** The HTTP status, or 0 when there was no answer. */
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  /** Whether it is our stream, our server saying that this TV was removed (tv-answer.ts), or something else. */
  readonly is: 'stream' | 'removed' | 'other';
}

export interface LiveStreamOptions {
  readonly url: string;
  /** The version the stream announces: on every (re)connect, then whenever it changes. */
  readonly onVersion: (version: string) => void;
  /** Ready numbers, for a screen that shows them: on every (re)connect, then whenever they change (MT-40). */
  readonly onPickup?: (data: string) => void;
  /** Someone removed this TV. */
  readonly onGone: () => void;
  readonly open?: (url: string) => StreamSource;
  readonly probe?: (url: string) => Promise<ProbeResult>;
  /** Runs `run` after `ms`, returning a way to cancel it. */
  readonly schedule?: (run: () => void, ms: number) => () => void;
}

/** EventSource.CLOSED: the browser won't reconnect by itself. */
const CLOSED = 2;
export const RETRY_FIRST_MS = 2_000;
export const RETRY_MAX_MS = 15_000;
/** How much of a wait chance may take off, so TVs that lost us together don't all come back in the same second. At most 8 tries a minute, inside the 10 a TV's link gets. */
const RETRY_CHANCE = 1 / 3;
/** Our server ends a stream within 50 s and the browser reopens it a second later, so one with nothing new for this long is dead. */
export const SILENT_LIMIT_MS = 75_000;

/** The wait before the next try after `failures` failed ones: 2 s, doubling to 15, less what `chance` (0 to 1) takes off, never sooner than the server asked. */
export function retryDelay(failures: number, retryAfterSeconds: number | null = null, chance: number = Math.random()): number {
  const backoff = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.max(0, failures - 1));
  return Math.max(backoff * (1 - RETRY_CHANCE * chance), (retryAfterSeconds ?? 0) * 1000);
}

/** Asks the stream's address what it answers now, then hangs up: the status and Retry-After an EventSource hides. */
export async function probeStream(url: string): Promise<ProbeResult> {
  try {
    return await fetchInTime<ProbeResult>(url, {}, async (response) => {
      const seconds = Number(response.headers.get('Retry-After'));
      const isStream = response.ok && response.headers.get('Content-Type')?.includes('text/event-stream');
      return { status: response.status, retryAfterSeconds: seconds > 0 ? seconds : null, is: (await linkAnswer(response)) === 'removed' ? 'removed' : isStream ? 'stream' : 'other' };
    });
  } catch {
    return { status: 0, retryAfterSeconds: null, is: 'other' };
  }
}

function later(run: () => void, ms: number): () => void {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

/** Opens the stream and keeps it open, reopening it whenever the browser gives up, until the returned function is called. */
export function openLiveStream({ url, onVersion, onPickup, onGone, open = (address) => new EventSource(address), probe = probeStream, schedule = later }: LiveStreamOptions): () => void {
  let source: StreamSource | null = null;
  let cancelWait: (() => void) | null = null;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let stopped = false;
  /** Until when our server asked us to stay away. */
  let notBefore = 0;

  const stop = (): void => {
    stopped = true;
    cancelWait?.();
    cancelWait = null;
    clearTimeout(silence);
    window.removeEventListener('online', backOnline);
    source?.close();
    source = null;
  };

  const tryAgain = (retryAfterSeconds: number | null = null): void => {
    failures += 1;
    notBefore = Date.now() + (retryAfterSeconds ?? 0) * 1000;
    cancelWait = schedule(() => void reopen(), retryDelay(failures, retryAfterSeconds));
  };

  const reopen = async (): Promise<void> => {
    cancelWait = null;
    const { is, retryAfterSeconds } = await probe(url);
    if (stopped) return;
    if (is === 'removed') {
      stop();
      onGone();
    } else if (is === 'stream') {
      connect();
    } else {
      tryAgain(retryAfterSeconds);
    }
  };

  const backOnline = (): void => {
    failures = 0;
    if (!cancelWait || Date.now() < notBefore) return;
    cancelWait();
    void reopen();
  };

  const connect = (): void => {
    const current = open(url);
    source = current;
    const giveUp = (): void => {
      clearTimeout(silence);
      current.close();
      source = null;
      tryAgain();
    };
    const heard = (): void => {
      clearTimeout(silence);
      silence = setTimeout(giveUp, SILENT_LIMIT_MS);
    };
    heard();
    current.addEventListener('open', () => {
      failures = 0;
      heard();
    });
    current.addEventListener('version', (event) => {
      heard();
      onVersion(String((event as MessageEvent).data));
    });
    current.addEventListener('pickup', (event) => {
      heard();
      onPickup?.(String((event as MessageEvent).data));
    });
    current.addEventListener('revoked', () => {
      stop();
      onGone();
    });
    current.addEventListener('error', () => {
      // While CONNECTING the browser retries by itself; CLOSED means it has given up.
      if (stopped || source !== current || current.readyState !== CLOSED) return;
      giveUp();
    });
  };

  window.addEventListener('online', backOnline);
  connect();
  return stop;
}
