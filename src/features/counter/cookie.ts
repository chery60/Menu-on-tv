/** What makes a browser the shared counter: a random key, stored on our side only as a hash. Beside the session's cookie, so the proxy can read it. */
export const COUNTER_COOKIE = 'mt_counter';

/** Says that this browser was a counter which has been stopped. It opens nothing. */
export const STOPPED_COOKIE = 'mt_counter_stopped';
