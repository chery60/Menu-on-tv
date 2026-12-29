import 'server-only';
import { fail } from '@/lib/api-response';
import { logger } from '@/lib/logger';

/** How often a stream checks for a new version. */
const CHECK_MS = 3_000;
/** A comment line now and then keeps proxies from closing a quiet stream. */
const PING_MS = 20_000;
/** Streams end before Netlify's 60-second function limit, and the page reconnects on its own. */
const MAX_STREAM_MS = 50_000;
/** Soon, because an order placed between two streams still has to reach the kitchen within 5 seconds. */
const RECONNECT_MS = 1_000;

export interface VersionStream {
  readonly request: Request;
  /** What the page would see now, as a version; null when its link no longer works. */
  readonly version: () => Promise<string | null>;
  /** Runs on connect and with every ping: a kitchen display says it is on. */
  readonly beat?: () => Promise<void>;
  readonly gone: string;
}

/**
 * Server-sent events for `openLiveStream`: "version" whenever what the page shows changes, "revoked" when its link stops
 * working. A failed first read answers 503, not 404, because a page gives up for good on a 404.
 * shortcut: each open stream re-reads the store every few seconds; move to a pub/sub channel (ADR-004) before hundreds.
 */
export async function versionStream({ request, version, beat = async () => undefined, gone }: VersionStream): Promise<Response> {
  let first: string | null;
  try {
    first = await version();
    if (first !== null) await beat();
  } catch (error) {
    logger.error('orders.events_failed', error);
    return fail('We couldn’t start live updates. It will try again.', 503);
  }
  if (first === null) return fail(gone, 404);
  const opening = first;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let last = '';
      let closed = false;
      let checking = false;
      const send = (text: string): void => {
        if (!closed) controller.enqueue(encoder.encode(text));
      };
      const close = (): void => {
        if (closed) return;
        closed = true;
        clearInterval(checker);
        clearInterval(pinger);
        clearTimeout(ender);
        controller.close();
      };
      const announce = (next: string): void => {
        if (next === last) return;
        last = next;
        send(`event: version\ndata: ${next}\n\n`);
      };
      const check = async (): Promise<void> => {
        if (checking) return;
        checking = true;
        try {
          const next = await version();
          if (next === null) {
            send('event: revoked\ndata: gone\n\n');
            close();
          } else announce(next);
        } catch (error) {
          logger.error('orders.events_check_failed', error);
        }
        checking = false;
      };
      const ping = (): void => {
        send(': ping\n\n');
        beat().catch((error: unknown) => logger.error('orders.events_beat_failed', error));
      };
      const checker = setInterval(() => void check(), CHECK_MS);
      const pinger = setInterval(ping, PING_MS);
      const ender = setTimeout(close, MAX_STREAM_MS);
      request.signal.addEventListener('abort', close);
      send(`retry: ${RECONNECT_MS}\n\n`);
      announce(opening);
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  });
}
