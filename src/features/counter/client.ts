import { z } from 'zod';
import { checkInternet } from '@/features/orders/offline/internet';
import { sendSoon } from '@/features/orders/offline/sales';
import { noteCameIn, tellCut } from '@/features/orders/offline/sending';
import { forgetPerson } from '@/features/orders/offline/snapshot';
import { pinAnswerSchema, type PinAnswer, type VisitRequest } from './contract';
import { markLocked } from './cookie';

/** What a page calls at the shared counter (MT-118), in the browser. Each throws when there is no answer: then nobody came in, and it wasn't a wrong try. */

const VISIT = '/api/studio/counter/visit';
const WAIT_MS = 15_000;
/** Taps are sent at most once in this time. */
const TAPS_MS = 60_000;

const post = (path: string, body?: VisitRequest): Promise<Response> =>
  fetch(path, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(WAIT_MS), ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });

/** Nobody can check a PIN now. If it stays like that it is a cut, and a name is enough: found out at once, or they stand in front of a lock until the next look. */
function noAnswer(error: unknown): never {
  void checkInternet();
  throw error;
}

const visit = <T>(asked: VisitRequest, data: z.ZodType<T>): Promise<T> => askVisit(asked, data).catch(noAnswer);

async function askVisit<T>(asked: VisitRequest, data: z.ZodType<T>): Promise<T> {
  const response = await post(VISIT, asked);
  // An owner stopped this counter: the page asks again who is there, and goes to sign-in.
  if (response.status === 401) window.location.reload();
  return z.object({ data }).parse(await response.json()).data;
}

/** What this device keeps for a cut is for them from here on, and what waits can go. */
function cameIn(): void {
  markLocked(false);
  forgetPerson();
  noteCameIn();
  sendSoon();
}

/** Otherwise what was taken before they came in would be put to them. */
async function toldCut(): Promise<void> {
  if (!(await tellCut())) noAnswer(new Error('There was no answer.'));
}

export async function enter(userId: string, pin: string): Promise<PinAnswer> {
  await toldCut();
  const answer = await visit({ what: 'enter', userId, pin }, pinAnswerSchema);
  if (answer.status === 'in') cameIn();
  return answer;
}
/** Null when it was taken and they are in; otherwise why not, in words. */
export async function pickOwn(userId: string, pin: string): Promise<string | null> {
  await toldCut();
  const { why } = await visit({ what: 'pick-own', userId, pin }, z.object({ why: z.string().nullable() }));
  if (why === null) cameIn();
  return why;
}
export async function leave(): Promise<unknown> {
  // First, so a cut in the middle of it leaves nobody's rights behind.
  forgetPerson();
  await tellCut();
  return visit({ what: 'leave' }, z.unknown());
}

let lastSent = -Infinity;
let sending: ReturnType<typeof setTimeout> | null = null;
function sendTap(): void {
  sending = null;
  lastSent = performance.now();
  void visit({ what: 'tapped' }, z.unknown()).catch(() => undefined);
}

/** Call it on every tap while someone is in. The first goes at once: it may come just before their 15 minutes are over, and a tap never brings anyone back. */
export function noteTap(): void {
  const wait = lastSent + TAPS_MS - performance.now();
  if (wait <= 0 && !sending) sendTap();
  else sending ??= setTimeout(sendTap, wait);
}

/** Null when this browser is the counter now, and nobody is signed in on it; otherwise why not, in words. */
export async function makeCounter(): Promise<string | null> {
  const response = await post('/api/studio/counter');
  if (response.ok) {
    forgetPerson();
    return null;
  }
  return z.object({ error: z.string() }).parse(await response.json()).error;
}
