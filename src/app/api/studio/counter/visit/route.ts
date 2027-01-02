import { NextRequest } from 'next/server';
import { visitRequestSchema, type VisitRequest } from '@/features/counter/contract';
import { COUNTER_COOKIE } from '@/features/counter/cookie';
import { keepCounter, openScreen } from '@/features/counter/counter-cookie';
import { choosePin, comeBack, enter, goOut, stay, type At } from '@/features/counter/run';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { fail, ok, readJson } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { isSameOrigin } from '@/lib/origin';

/** Coming in at a shared counter and going out (MT-118): see `contract.ts`. Only a browser with a counter's key gets as far as a PIN. */

/** With `MOST_CUT_DISCOUNTS` of the longest. */
const MOST_BYTES = 60_000;

export async function POST(request: Request): Promise<Response> {
  if (!(await isSameOrigin(request))) return fail('Send this from MenuOnTV itself.', 403);
  const token = new NextRequest(request.url, { headers: request.headers }).cookies.get(COUNTER_COOKIE)?.value;
  try {
    const at = token ? await getOrderingRepository().findCounter(token) : null;
    if (!token || !at) return fail('This device isn’t a counter any more. An owner can make it one again in Orders setup.', 401);
    const parsed = visitRequestSchema.safeParse(await readJson(request, MOST_BYTES));
    if (!parsed.success) return fail('Tap your name and type four digits.', 422);
    if (parsed.data.what === 'enter') await keepCounter(token);
    return ok(await answer(at, parsed.data, new Date()));
  } catch (error) {
    logger.error('counter.visit_failed', error);
    return fail('Something went wrong. Try again.', 500);
  }
}

async function answer(at: At, asked: VisitRequest, now: Date): Promise<unknown> {
  switch (asked.what) {
    case 'enter': {
      const done = await enter(at, asked.userId, asked.pin, now);
      if (done.status === 'in') await openScreen();
      return done;
    }
    case 'pick-own': {
      const why = await choosePin(at, asked.userId, asked.pin, now);
      if (why === null) await openScreen();
      return { why };
    }
    case 'leave':
      return goOut(at);
    case 'tapped':
      return stay(at, now);
    case 'back':
      return comeBack(at, asked.discounts, now);
  }
}
