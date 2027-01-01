import { readSnapshot, SALES_API } from './snapshot';
import { visitCounter } from './visit-counter';

/** Whether there is internet (MT-115). A Wi-Fi without any hangs rather than fails, so a small request with a short wait decides, not the browser. */

const PING_MS = 4_000;
/** Our server may have to start first. */
const SERVER_MS = 10_000;
const BETWEEN_PINGS_MS = 1_000;
/** A short fault of ours is over by then, and nobody notices it. */
const AFTER_FAULT_MS = 3_000;
/** How long our server has to work after it failed. One that comes and goes would have them type a PIN, then pick a name, then type a PIN. */
const STEADY_MS = 60_000;
const CHANGED = 'menuontv-internet';

/** `our-fault`: there is internet, and our server fails. */
type Line = 'on' | 'off' | 'our-fault';

/** Null until we know. */
let now: Line | null = null;
/** Since when our server works again after a fault, by `performance`. Null while it fails. */
let worksSince: number | null = null;
let checking: Promise<boolean> | null = null;

const reach = (): Promise<boolean> =>
  fetch('/order-sw.js', { method: 'HEAD', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(PING_MS) }).then(
    () => true,
    () => false,
  );

/** At a shared counter nothing may be asked before what was taken in a cut is told, so there it says that it is back, with nothing to report. That changes nothing. */
async function askServer(isCounter: boolean): Promise<Line> {
  if (isCounter) {
    const answer = await visitCounter({ what: 'back', discounts: [] }, SERVER_MS);
    return answer === 'fault' ? 'our-fault' : answer === 'no-answer' ? 'off' : 'on';
  }
  return fetch(SALES_API, { method: 'HEAD', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(SERVER_MS) }).then(
    ({ status }) => (status >= 500 ? 'our-fault' : 'on'),
    () => 'off',
  );
}

/**
 * A device that sells needs our server as well (MT-118): only it takes a live order or checks a PIN, and nobody may stand
 * in front of a counter that answers with an error each time. While it fails, they go on as in a cut.
 * shortcut: a server that reads but can't save passes this, and then live sales and PINs fail without a way on; have it save something here if that ever happens.
 */
async function ping(): Promise<Line> {
  if (!(await reach())) return 'off';
  const snapshot = readSnapshot();
  return snapshot ? askServer(snapshot.counter !== undefined) : 'on';
}

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function note(line: Line): void {
  if (now === line) return;
  now = line;
  worksSince = null;
  window.dispatchEvent(new Event(CHANGED));
}
export const setInternet = (on: boolean): void => note(on ? 'on' : 'off');

/** False too on a device that sells while our server fails: see `ping`. */
export const hasInternet = (): boolean | null => now && now === 'on';
/** There is internet, and it is our server that fails. */
export const isOurFault = (): boolean => now === 'our-fault';

/** After a fault of ours, one answer isn't enough. */
function isSteady(): boolean {
  worksSince ??= performance.now();
  return performance.now() - worksSince >= STEADY_MS;
}

/** Two misses in a row mean there is none; one answer means it is back, or a minute of them after a fault of ours. */
async function look(): Promise<boolean> {
  let line = await ping();
  if (line !== 'on' && (now === null || now === 'on')) {
    await pause(line === 'off' ? BETWEEN_PINGS_MS : AFTER_FAULT_MS);
    line = await ping();
  }
  if (line === 'on' && now === 'our-fault' && !isSteady()) return false;
  if (line !== 'on') worksSince = null;
  note(line);
  return line === 'on';
}

/** Finds out now. Asked twice at once, it looks once. */
export const checkInternet = (): Promise<boolean> =>
  (checking ??= look().finally(() => {
    checking = null;
  }));

export function followInternet(changed: () => void): () => void {
  window.addEventListener(CHANGED, changed);
  return () => window.removeEventListener(CHANGED, changed);
}
