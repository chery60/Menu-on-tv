import type { ScreenBundle } from '@/features/screens/bundle';
import { linkAnswer, type LinkAnswer } from '@/features/screens/tv-answer';

/** No request a TV makes waits longer than this. Without a limit, ones that never get an answer fill the browser's connections to us, and everything else waits behind them. */
export const ASK_LIMIT_MS = 15_000;

export type Asked<T> =
  /** Our server's answer. `data` is missing when nothing changed. */
  | { readonly from: 'us'; readonly data?: T }
  /** Our server's word that the link doesn't play: removed, or not known there. */
  | { readonly from: LinkAnswer }
  /** No answer, or not ours: whatever it says, the TV keeps playing. */
  | { readonly from: 'nobody' };

interface Beat {
  readonly version: string;
  readonly serverNow: number;
  /** For the play counts (MT-31). An older build sends neither. */
  readonly hourStart?: number;
  readonly counts?: unknown;
}

/** What each answer of ours always has. Loose, so a TV still understands a newer or an older build. */
export const isBundle = (data: Partial<ScreenBundle> | undefined): data is ScreenBundle => typeof data?.version === 'string' && Array.isArray(data.restaurant?.categories) && Array.isArray(data.restaurant.promos);
export const isBeat = (data: Partial<Beat> | undefined): data is Beat => typeof data?.version === 'string' && Number.isFinite(data.serverNow);

/** Fetches `url`, reads the answer with `read` and hangs up. Throws when that isn't done within ASK_LIMIT_MS. */
export async function fetchInTime<T>(url: string, init: RequestInit, read: (response: Response) => T | Promise<T>): Promise<T> {
  // Old TV browsers have fetch but not AbortController: there the request is left behind, and another may be sent.
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let response: Response | undefined;
  const answered = fetch(url, { ...init, cache: 'no-store', ...(controller ? { signal: controller.signal } : {}) }).then((got) => {
    response = got;
    return read(got);
  });
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('No answer in time')), ASK_LIMIT_MS);
  });
  try {
    return await Promise.race([answered, tooLate]);
  } finally {
    clearTimeout(timer);
    if (controller) controller.abort();
    else void response?.body?.cancel().catch(() => undefined);
  }
}

/** Asks our server for something, and says whether that is what came. Never throws. */
export async function ask<T>(url: string, isOurs: (data: Partial<T> | undefined) => data is T, init: RequestInit = {}): Promise<Asked<T>> {
  try {
    return await fetchInTime<Asked<T>>(url, init, async (response) => {
      const why = await linkAnswer(response);
      if (why) return { from: why };
      if (response.status === 304) return { from: 'us' };
      const { data } = (await response.json()) as { readonly data?: Partial<T> };
      return response.ok && isOurs(data) ? { from: 'us', data } : { from: 'nobody' };
    });
  } catch {
    return { from: 'nobody' };
  }
}

/** Runs one piece of work at a time. One that comes while another is running waits for it, and only the last to come runs: it has the news of all. */
export function oneAtATime(): (work: () => Promise<void>) => Promise<void> {
  let isRunning = false;
  let next: (() => Promise<void>) | null = null;
  return async (work) => {
    next = work;
    if (isRunning) return;
    isRunning = true;
    try {
      while (next) {
        const now = next;
        next = null;
        await now();
      }
    } finally {
      isRunning = false;
    }
  };
}
