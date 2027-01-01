import { checkInternet, pause } from './internet';
import { whileNoted } from './noted';
import { hasOfflinePage } from './page-cache';
import { saveSale, type KeptSale, type SaleDraft } from './sales';
import { readSnapshot } from './snapshot';

/** What a live action came to (MT-115): its answer, or the sale kept on this device because the internet went. */
export type OrKept<T> = { readonly kept: false; readonly result: T } | { readonly kept: true; readonly sale: KeptSale };

/** Without an answer for this long, we look whether there is internet at all. */
const NO_ANSWER_MS = 8_000;

type Ended<T> = { readonly result: T } | { readonly error: unknown };

/** A device that has never taken the menu along, or can't open the page for a cut, has nowhere to go on from. */
const canGoOn = async (): Promise<boolean> => readSnapshot() !== null && (await hasOfflinePage());

const isOk = (result: unknown): boolean => typeof result === 'object' && result !== null && 'status' in result && result.status === 'ok';

/**
 * Runs a live action. If it gets no answer or an error of ours, and the internet is gone or our server keeps failing, keeps exactly what was sent, with the same secret
 * or key, so it counts once even if we had it after all. Otherwise it answers or throws as the action does.
 * A payment is noted on this device meanwhile, in case the page goes. An order has its draft for that (`sendDraft`).
 */
export const orKeep = <T>(action: () => Promise<T>, sale: SaleDraft): Promise<OrKept<T>> => (sale.kind === 'payment' ? whileNoted(sale, () => waitOrKeep(action, sale), (done) => !done.kept && isOk(done.result)) : waitOrKeep(action, sale));

async function waitOrKeep<T>(action: () => Promise<T>, sale: SaleDraft): Promise<OrKept<T>> {
  let ended: Ended<T> | null = null;
  const running = action().then(
    (result) => void (ended = { result }),
    (error: unknown) => void (ended = { error }),
  );
  const answer = (): Ended<T> | null => ended;
  for (;;) {
    await Promise.race([running, pause(NO_ANSWER_MS)]);
    const before = answer();
    if (before && 'result' in before) return { kept: false, result: before.result };
    // Also after an error of ours: it may be saved all the same, and while our server keeps failing the next try ends like this one.
    if (!(await checkInternet()) && (await canGoOn())) {
      const late = answer();
      if (late && 'result' in late) return { kept: false, result: late.result };
      const saved = await saveSale(sale, { tried: true });
      if (saved.ok) return { kept: true, sale: saved.sale };
    }
    // Still on its way: a slow answer is worth waiting for.
    if (before) throw before.error;
  }
}
