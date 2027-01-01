import { describeIssues, fail, ok, readJson } from '@/lib/api-response';
import { hourStartMinute } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import { RateLimiter } from '@/lib/rate-limit';
import { recordStep } from '@/features/funnel/record';
import { keepCounts } from '@/features/plays/keep-counts';
import { LINK_GONE, loadLiveScreen, sayIfRemoved, turnedAway, type LiveScreen } from '@/features/screens/live';
import { getScreensRepository } from '@/features/screens/repository';
import { beatInputSchema } from '@/features/screens/schema';

// Per TV link (one beat a minute, with room for reconnects), plus a per-address ceiling.
const perLink = new RateLimiter(10, 60 * 1000);
const perAddress = new RateLimiter(600, 60 * 1000);

/** A day of counts with every slide a menu could have fits in this. */
const MAX_BODY_BYTES = 512 * 1024;

/** Whether no TV of this restaurant was ever on before this one. Only a link that was never on has to look at the others. */
async function isFirstOnAir({ link, screen }: LiveScreen): Promise<boolean> {
  if (link.lastSeenAt !== null) return false;
  const screens = await getScreensRepository().listScreens(screen.restaurantId);
  return screens.every(({ links }) => links.every(({ lastSeenAt }) => lastSeenAt === null));
}

/** A TV's heartbeat: marks it online, saves what it played, and returns the current version and server time for clock correction. */
export async function POST(request: Request, context: RouteContext<'/api/s/[token]/beat'>): Promise<Response> {
  const { token } = await context.params;
  const refusal = turnedAway(request, { link: token, gone: LINK_GONE, scope: 'beat', perAddress, perLink });
  if (refusal) return refusal;
  const parsed = beatInputSchema.safeParse(await readJson(request, MAX_BODY_BYTES));
  if (!parsed.success) return fail('Send the heartbeat as JSON with version, slide and sentAt.', 422, describeIssues(parsed.error));
  try {
    const live = await loadLiveScreen(token);
    if (!live) return await sayIfRemoved(token, fail(LINK_GONE, 404));
    const now = new Date();
    const isFirst = await isFirstOnAir(live);
    await getScreensRepository().recordBeat(token, { version: parsed.data.version, slide: parsed.data.slide }, now);
    if (isFirst) recordStep(live.screen.restaurantId, 'on-air', now);
    const counts = await keepCounts(live, parsed.data.counts, now);
    return ok({ version: live.bundle.version, serverNow: Date.now(), hourStart: hourStartMinute(now, live.timeZone), counts });
  } catch (error) {
    logger.error('screens.beat_failed', error);
    return fail('We couldn’t record the heartbeat. It will try again.', 500);
  }
}
