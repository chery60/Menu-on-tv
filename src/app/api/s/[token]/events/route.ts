import { fail } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { RateLimiter } from '@/lib/rate-limit';
import { loadPickup } from '@/features/pickup/live';
import { LINK_GONE, loadLiveScreen, sayIfRemoved, turnedAway, type LiveScreen } from '@/features/screens/live';
import { getScreensRepository } from '@/features/screens/repository';

// Per TV link (streams reconnect about once a minute), plus a per-address ceiling.
const perLink = new RateLimiter(10, 60 * 1000);
const perAddress = new RateLimiter(600, 60 * 1000);
/**
 * How often the stream checks for a new version, and how soon a TV reopens one that ended. Both leave time for the TV
 * to fetch the menu within SPECIAL_LEAD_MS of a new special (loop.ts), so a shop's TVs are back in step after it.
 */
const CHECK_MS = 2_000;
const RETRY_MS = 1_000;
/** A comment line now and then keeps proxies from closing a quiet stream. */
const PING_MS = 20_000;
/** Streams end before Netlify's 60-second function limit; the TV reconnects on its own. */
const MAX_STREAM_MS = 50 * 1000;

/**
 * Server-sent events: "version" whenever the screen's bundle changes, "revoked" if someone removed it, and "pickup"
 * with the ready numbers (MT-40) on every connect and whenever they change, for a screen that shows them.
 * shortcut: each open stream re-reads the data file every few seconds; move to a pub/sub channel with Postgres (ADR-004).
 */
export async function GET(request: Request, context: RouteContext<'/api/s/[token]/events'>): Promise<Response> {
  const { token } = await context.params;
  const refusal = turnedAway(request, { link: token, gone: LINK_GONE, scope: 'events', perAddress, perLink });
  if (refusal) return refusal;
  let first: LiveScreen | null;
  try {
    first = await loadLiveScreen(token);
  } catch (error) {
    logger.error('screens.events_failed', error);
    return fail('We couldn’t start live updates. It will try again.', 503);
  }
  if (!first) return sayIfRemoved(token, (words) => fail(LINK_GONE, 404, words));
  const opening = first.bundle.version;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let last = '';
      let closed = false;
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
      const announce = (version: string): void => {
        if (version === last) return;
        last = version;
        send(`event: version\ndata: ${version}\n\n`);
      };
      let lastPickup = '';
      /** On its own, so a problem with the orders never holds back a change to the menu. */
      const tellPickup = async (live: LiveScreen): Promise<void> => {
        if (!live.screen.readyNumbers) return;
        try {
          const { now, ...pickup } = await loadPickup(live, new Date());
          const content = JSON.stringify(pickup);
          if (content === lastPickup) return;
          lastPickup = content;
          send(`event: pickup\ndata: ${JSON.stringify({ ...pickup, now })}\n\n`);
        } catch (error) {
          logger.error('screens.events_pickup_failed', error);
        }
      };
      const check = async (): Promise<void> => {
        try {
          const live = await loadLiveScreen(token);
          if (!live) {
            if (await getScreensRepository().wasRemoved(token)) send('event: revoked\ndata: gone\n\n');
            close();
            return;
          }
          announce(live.bundle.version);
          await tellPickup(live);
        } catch (error) {
          logger.error('screens.events_check_failed', error);
        }
      };
      const checker = setInterval(() => void check(), CHECK_MS);
      const pinger = setInterval(() => send(': ping\n\n'), PING_MS);
      const ender = setTimeout(close, MAX_STREAM_MS);
      request.signal.addEventListener('abort', close);
      send(`retry: ${RETRY_MS}\n\n`);
      announce(opening);
      void tellPickup(first);
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  });
}
