import 'server-only';
import { cookies } from 'next/headers';
import { COUNTER_COOKIE } from './cookie';

/** As long as a browser keeps any. It is set again each time someone comes in. */
const KEEP_SECONDS = 400 * 24 * 60 * 60;

/** Only in a route handler: in a Server Action Next would read the page again for nobody. */
export async function keepCounter(token: string): Promise<void> {
  (await cookies()).set(COUNTER_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: KEEP_SECONDS });
}
