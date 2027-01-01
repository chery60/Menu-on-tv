/** What makes a browser the shared counter: a random key, stored on our side only as a hash. Beside the session's cookie, so the proxy can read it. */
export const COUNTER_COOKIE = 'mt_counter';

/** Says that this browser was a counter which has been stopped. It opens nothing. */
export const STOPPED_COOKIE = 'mt_counter_stopped';

/** Says that the counter's screen is locked, so a request from it is nobody's. Set in the browser: in a cut we can't hear of the lock, and the first page after it has to know. It only takes rights away. */
export const LOCKED_COOKIE = 'mt_counter_locked';
/** Longer than anyone stays in without a tap. */
const LOCKED_SECONDS = 24 * 60 * 60;
/** In the browser only. */
export function markLocked(isLocked: boolean): void {
  document.cookie = `${LOCKED_COOKIE}=${isLocked ? 1 : ''}; path=/; max-age=${isLocked ? LOCKED_SECONDS : 0}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`;
}
