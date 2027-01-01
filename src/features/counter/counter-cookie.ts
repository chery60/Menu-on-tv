import 'server-only';
import { cookies } from 'next/headers';
import { COUNTER_COOKIE, LOCKED_COOKIE, STOPPED_COOKIE } from './cookie';

/** As long as a browser keeps any. It is set again each time someone comes in. */
const KEEP_SECONDS = 400 * 24 * 60 * 60;
/** As late as a sale made without internet can be. After that, what the browser sells is its own. */
const KEEP_STOPPED_SECONDS = 7 * 24 * 60 * 60;
const ours = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' } as const;

/** Only in a route handler: in a Server Action Next would read the page again for nobody. */
export async function keepCounter(token: string): Promise<void> {
  (await cookies()).set(COUNTER_COOKIE, token, { ...ours, maxAge: KEEP_SECONDS });
}

/** Someone typed a right PIN. Only that opens the screen again, so it goes with the answer that lets them in, and never in the browser. */
export async function openScreen(): Promise<void> {
  (await cookies()).delete(LOCKED_COOKIE);
}

/** For someone who signs in on a browser with a counter's key, which opens nothing any more: the key goes, and what it was stays known. */
export async function endCounter(): Promise<void> {
  const store = await cookies();
  if (!store.get(COUNTER_COOKIE)) return;
  store.delete(COUNTER_COOKIE);
  store.set(STOPPED_COOKIE, '1', { ...ours, maxAge: KEEP_STOPPED_SECONDS });
}

/** A sale can leave out which counter it was made at, so the browser says it was one. `counterId`: the counter it is now. */
export async function wasCounter(counterId: string | undefined): Promise<boolean> {
  const store = await cookies();
  return Boolean(store.get(STOPPED_COOKIE) ?? (counterId === undefined && store.get(COUNTER_COOKIE)));
}
