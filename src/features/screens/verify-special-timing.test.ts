/**
 * QA checks for MT-25 check 3 (docs/prd/mt-25-quick-actions.md): "within 10 seconds the TV plays a 'Today's special'
 * slide for it, first", and its rule for the side zone: a new special comes up as soon as the TV hears of it, stays for at
 * least one promo's length, and then the loop goes on by the clock.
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
import { sideLoop, sideLoopStart, slideAt, specialShowing, TIMING_CHOICES } from '@/features/screen/loop';
import type { Restaurant } from '@/features/screen/types';
import { localDate } from '@/lib/local-date';
import { getScreensRepository } from './repository';

vi.mock('server-only', () => ({}));

const TEN_SECONDS = 10_000;
/** For the tap to reach the server and the TV to fetch and draw, on slow internet. */
const TRAVEL_MS = 3_000;
const PICKED = Date.parse('2027-01-01T06:30:00.000Z');

const promo = (id: string) => ({ id, kind: 'special' as const, label: id, headline: id });
const withSpecial = (specialSetAt: number) => ({ name: 'Chai Point', tagline: '', categories: [], ads: [], specialId: 'special', specialSetAt, promos: ['special', 'one', 'two', 'three', 'four', 'five'].map(promo) }) as unknown as Restaurant;

const timingOf = (promoSeconds: number) => ({ menuSeconds: 18, promoSeconds });
const at = (restaurant: Restaurant, ms: number, promoSeconds: number) => slideAt(sideLoop(restaurant, timingOf(promoSeconds)), ms, sideLoopStart(restaurant, timingOf(promoSeconds)));

describe('MT-25: a new special comes up as soon as the TV hears of it, whenever it is picked', () => {
  it.each(TIMING_CHOICES.promoSeconds)('with each promo up for %i seconds', (promoSeconds) => {
    const promoMs = promoSeconds * 1_000;
    for (let picked = PICKED; picked < PICKED + promoMs; picked += 250) {
      const restaurant = withSpecial(picked);
      for (const heardMs of [300, 2_100, 3_300, 9_000, 39_600]) {
        const heard = picked + heardMs;
        const { from, until } = specialShowing(restaurant, heard, timingOf(promoSeconds));
        expect(from).toBe(heard);
        // Up for at least one promo's length, then the loop goes on by the clock, from the start of one of its slides.
        expect(until - from).toBeGreaterThanOrEqual(promoMs);
        const next = at(restaurant, until, promoSeconds);
        expect(next.elapsedMs).toBe(0);
        expect(next.slide.kind === 'promo' && next.slide.promo.id).not.toBe('special');
      }
    }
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

  // The worst moment: right after a stream's last check, as the next one falls when the stream ends.
  it('hears in time of a special picked right after the last check of a stream', async () => {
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
    expect(heard + TRAVEL_MS).toBeLessThanOrEqual(TEN_SECONDS);
  });
});
