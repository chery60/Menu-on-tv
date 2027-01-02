/** What makes a browser the shared counter: a random key, stored on our side only as a hash. Beside the session's cookie, so the proxy can read it. */
export const COUNTER_COOKIE = 'mt_counter';

/** Says that this browser was a counter which has been stopped. It opens nothing. */
export const STOPPED_COOKIE = 'mt_counter_stopped';

/**
 * Says that the last person is out, so a request from this counter is nobody's. The browser sets it the moment the counter locks or a
 * name is picked: in a cut we can't hear of it, and the first page after the cut has to know. Only our server takes it away, in the
 * answer that lets somebody in with a PIN. It only takes rights away, and only at a counter.
 */
export const LOCKED_COOKIE = 'mt_counter_locked';
/** As long as a browser keeps any. */
const LOCKED_SECONDS = 400 * 24 * 60 * 60;
/** In the browser only. */
export function markLocked(): void {
  document.cookie = `${LOCKED_COOKIE}=1; path=/; max-age=${LOCKED_SECONDS}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`;
}
