/**
 * QA checks for MT-25 check 3 (docs/prd/mt-25-quick-actions.md): "within 10 seconds the TV plays a 'Today's special'
 * slide for it, first", in the side zone, whichever moment it is picked. The loop decides when the slide is due, the
 * stream decides when the TV hears; a TV that hears after the slide is due waits a whole pass.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as EVENTS } from '@/app/api/s/[token]/events/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import { applyEdit } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import { sampleMenu } from '@/features/menu/sample';
import { sideLoop, sideLoopStart, slideAt, TIMING_CHOICES } from '@/features/screen/loop';
import type { Restaurant } from '@/features/screen/types';
import { localDate } from '@/lib/local-date';
import { getScreensRepository } from './repository';

vi.mock('server-only', () => ({}));

const TEN_SECONDS = 10_000;
/** What is left after the server has the pick, for the tap to reach it and the TV to fetch and draw. */
const TRAVEL_MS = 250;
const PICKED = Date.parse('2027-01-01T06:30:00.000Z');

const promo = (id: string) => ({ id, kind: 'special' as const, label: id, headline: id });
const withSpecial = (specialSetAt: number) => ({ name: 'Chai Point', tagline: '', categories: [], ads: [], specialId: 'special', specialSetAt, promos: ['special', 'one', 'two', 'three', 'four', 'five'].map(promo) }) as unknown as Restaurant;

/** How long after it was picked the special comes up, for a TV that heard about it `heardMs` after. */
function waitFor(pickedAt: number, heardMs: number, promoSeconds: number): number {
  const timing = { menuSeconds: 18, promoSeconds };
  const restaurant = withSpecial(pickedAt);
  const slides = sideLoop(restaurant, timing);
  const start = sideLoopStart(restaurant, timing);
  for (let ms = heardMs; ms <= 120_000; ms += 50) {
    const now = slideAt(slides, pickedAt + ms, start);
    if (now.slide.kind === 'promo' && now.slide.promo.id === 'special') return ms;
  }
  return Infinity;
}

/** The longest wait over every moment of a promo beat it could be picked at. */
const longest = (promoSeconds: number): number => Math.max(...Array.from({ length: promoSeconds * 20 }, (_, step) => waitFor(PICKED + step * 50, 2_100, promoSeconds)));

describe('MT-25 check 3: a new special is up within 10 seconds, whenever it is picked', () => {
  it('on a screen with the usual timing, never waits a whole pass', () => {
    expect(longest(7)).toBeLessThanOrEqual(TEN_SECONDS);
  });

  it.fails('on a screen with the usual timing, with time left for the tap to reach us and the TV to draw it', () => {
    expect(longest(7)).toBeLessThanOrEqual(TEN_SECONDS - TRAVEL_MS);
  });

  it.fails.each(TIMING_CHOICES.promoSeconds.filter((seconds) => seconds > 7))('on a screen whose owner keeps each promo up for %i seconds', (seconds) => {
    expect(longest(seconds)).toBeLessThanOrEqual(TEN_SECONDS);
  });
});

describe('MT-25 check 3: a TV between two streams', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'menutelly-special-'));
    for (const name of ['screens', 'accounts', 'menus', 'promos']) vi.stubEnv(`${name.toUpperCase()}_DATA_FILE`, join(directory, `${name}.json`));
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  async function screen() {
    const accounts = getAccountsRepository();
    const started = await accounts.startSignIn({ channel: 'phone', value: '+919876500009' }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    const { id } = await accounts.createRestaurant(verified.userId, { name: 'Chai Point', city: 'Indiranagar', tagline: '' }, new Date());
    let next = 0;
    const menu = await getMenusRepository().update(id, () => sampleMenu(new Date(), () => `id-${(next += 1)}`), new Date());
    const { token } = await getScreensRepository().createScreen(id, { name: 'Counter TV', layout: 'split', theme: 'night', language: 'en' }, new Date());
    return { id, token, itemId: menu.categories[0].items[0].id };
  }

  function listen(token: string) {
    let text = '';
    let ended = false;
    void EVENTS(new Request('http://localhost', { headers: { 'x-forwarded-for': '203.0.113.90' } }), { params: Promise.resolve({ token }) }).then(async (response) => {
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) text += decoder.decode(chunk.value);
      ended = true;
    });
    return { versions: () => (text.match(/event: version/g) ?? []).length, retryMs: () => Number(text.match(/retry: (\d+)/)?.[1]), ended: () => ended };
  }

  // The worst moment: right after a stream's last check, as the next one falls when the stream ends. Then 2 s and the 1 s to
  // reopen use up the whole lead, so a TV on slow internet can miss the slide and wait a pass. Rare: a few picks in ten thousand.
  it.fails('hears of a special picked right after the last check before its slide can be due', async () => {
    const { id, token, itemId } = await screen();
    const stream = listen(token);
    await vi.waitFor(() => expect(stream.versions()).toBe(1));
    const STEP_MS = 100;
    let clock = 0;
    const step = async () => {
      await vi.advanceTimersByTimeAsync(STEP_MS);
      clock += STEP_MS;
    };
    // Find when a stream ends, then pick on the next one, just after its last check.
    while (!stream.ended() && clock < 60_000) await step();
    const endsAt = clock;
    const checkMs = 2_000;
    const second = listen(token);
    await vi.waitFor(() => expect(second.versions()).toBe(1));
    clock = 0;
    while (clock < endsAt - checkMs + STEP_MS) await step();
    const pickedAt = clock;
    await getMenusRepository().update(id, (menu) => applyEdit(menu, { type: 'set-special', itemId }, { today: localDate(new Date(), 'Asia/Kolkata'), now: new Date(), newId: () => 'x' }), new Date());
    while (second.versions() < 2 && !second.ended() && clock < 60_000) await step();
    const heard = second.versions() >= 2 ? clock - pickedAt : clock - pickedAt + second.retryMs();
    // Its slide is due 3 seconds after the pick at the earliest; the TV still has to fetch the menu.
    expect(heard + TRAVEL_MS).toBeLessThanOrEqual(3_000);
  });
});
