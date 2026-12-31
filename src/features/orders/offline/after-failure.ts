import { checkInternet } from './internet';
import { hasOfflinePage, OFFLINE_PAGE } from './page-cache';

/** What a page that broke does without a tap: opens the page for a cut, loads itself again, or stays at its message. */
export type AfterFailure = 'offline' | 'again' | 'stay';

const TRIED = 'menuontv-loaded-again';
/** A page can load well and break on a later refresh: without a wait it would go round for ever. */
const AGAIN_AFTER_MS = 5 * 60_000;

export const isOwnerPage = (): boolean => /^\/studio(\/|$)/.test(window.location.pathname);

/** Notes the try before it is made. A browser that keeps nothing can't count, so it doesn't try. */
function mayTryAgain(): boolean {
  try {
    const now = Date.now();
    if (Math.abs(now - Number(sessionStorage.getItem(TRIED))) < AGAIN_AFTER_MS) return false;
    sessionStorage.setItem(TRIED, String(now));
    return true;
  } catch {
    return false;
  }
}

/** A refresh whose answer stops halfway breaks the page it was for (MT-115). So does a bug, and that one mustn't load for ever. */
export async function afterFailure(): Promise<AfterFailure> {
  if (await checkInternet()) return mayTryAgain() ? 'again' : 'stay';
  const canSell = isOwnerPage() && window.location.pathname !== OFFLINE_PAGE && (await hasOfflinePage());
  return canSell ? 'offline' : 'stay';
}
