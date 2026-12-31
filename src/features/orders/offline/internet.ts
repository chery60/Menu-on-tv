/** Whether there is internet (MT-115). A Wi-Fi without any hangs rather than fails, so a small request with a short wait decides, not the browser. */

const PING_MS = 4_000;
const BETWEEN_PINGS_MS = 1_000;
const CHANGED = 'menuontv-internet';

/** Null until we know. */
let isOnline: boolean | null = null;
let checking: Promise<boolean> | null = null;

const ping = (): Promise<boolean> =>
  fetch('/order-sw.js', { method: 'HEAD', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(PING_MS) }).then(
    () => true,
    () => false,
  );

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function setInternet(on: boolean): void {
  if (isOnline === on) return;
  isOnline = on;
  window.dispatchEvent(new Event(CHANGED));
}

export const hasInternet = (): boolean | null => isOnline;

/** Two misses in a row mean there is none; one answer means it is back. */
async function look(): Promise<boolean> {
  let on = await ping();
  if (!on && isOnline !== false) {
    await pause(BETWEEN_PINGS_MS);
    on = await ping();
  }
  setInternet(on);
  return on;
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
