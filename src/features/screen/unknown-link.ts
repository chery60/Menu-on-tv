import { pageReachable } from './daily-reload';
import { keepForOffline } from './offline-copy';

/** How long the card waits before it asks again. */
const ASK_EVERY_MS = 30_000;

/**
 * Runs on the card that our server sends for a link it doesn't know: opens the page again once the link plays. It
 * also has the card saved over an old menu, again when a newer service worker takes over, as an older one can't do that.
 */
export function waitForLink(reload = (): void => window.location.reload()): void {
  const ask = async (): Promise<void> => {
    if (await pageReachable(window.location.href)) reload();
    else setTimeout(() => void ask(), ASK_EVERY_MS);
  };
  keepForOffline();
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', () => keepForOffline());
  void ask();
}
