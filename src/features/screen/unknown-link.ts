import { pageReachable } from './daily-reload';
import { keepForOffline } from './offline-copy';

/** How long the card waits before it asks again. */
const ASK_EVERY_MS = 30_000;

/**
 * Runs on the card that our server sends for a link it doesn't know: opens the page again once the link plays. Each time
 * it also has the card saved over an old menu, as the worker that loaded this page may be one that couldn't.
 */
export function waitForLink(reload = (): void => window.location.reload()): void {
  const ask = async (): Promise<void> => {
    keepForOffline();
    if (await pageReachable(window.location.href)) reload();
    else setTimeout(() => void ask(), ASK_EVERY_MS);
  };
  void ask();
}
