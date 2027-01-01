'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScreenBundle } from '@/features/screens/bundle';
import { ask, isBeat, isBundle, oneAtATime } from '../ask';
import { nextClockOffset } from '../clock';
import { openLiveStream } from '../live-stream';
import { bundleLanguage } from '../language';
import { isNewerBundle } from '../newer-bundle';
import { ScreenPlayer } from './screen-player';

/** Heartbeat interval: marks the TV online, checks the version, corrects the clock. */
const BEAT_MS = 60_000;
const FIRST_BEAT_MS = 2_000;
/** After a heartbeat that nobody answered. */
const RETRY_BEAT_MS = 15_000;
/** If no slide boundary comes within this long, apply a new bundle anyway. */
const SWAP_DEADLINE_MS = 20_000;

interface LivePlayerProps {
  readonly token: string;
  readonly initialBundle: ScreenBundle;
  readonly pairUrl: string;
}

/**
 * A restaurant TV's player. It plays the bundle it has, listens for "version changed" (server-sent
 * events, with the heartbeat as a safety net), and swaps new content in between slides, never mid-slide. Nothing stops it
 * but our own server saying that someone removed this TV: whatever else answers, or doesn't, it plays on with what it has
 * and asks again.
 */
export function LivePlayer({ token, initialBundle, pairUrl }: LivePlayerProps) {
  const [bundle, setBundle] = useState(initialBundle);
  const [offline, setOffline] = useState(false);
  const [gone, setGone] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const versionRef = useRef(initialBundle.version);
  const servedAtRef = useRef(initialBundle.servedAt);
  const pendingRef = useRef<ScreenBundle | null>(null);
  const slideRef = useRef<string | null>(null);
  const deadlineRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [oneFetch] = useState(oneAtATime);
  const base = `/api/s/${encodeURIComponent(token)}`;

  const apply = useCallback((next: ScreenBundle): void => {
    pendingRef.current = null;
    if (deadlineRef.current) clearTimeout(deadlineRef.current);
    deadlineRef.current = null;
    versionRef.current = next.version;
    servedAtRef.current = next.servedAt;
    setBundle(next);
  }, []);

  const fetchBundle = useCallback(
    (): Promise<void> =>
      oneFetch(async () => {
        const answer = await ask(`${base}/bundle`, isBundle, { headers: { 'If-None-Match': `"${versionRef.current}"` } });
        if (answer.from === 'us-removed') return setGone(true);
        if (answer.from === 'nobody') return setOffline(true);
        setOffline(false);
        const next = answer.data;
        if (!next || !isNewerBundle(next, { version: versionRef.current, servedAt: servedAtRef.current })) return;
        pendingRef.current = next;
        deadlineRef.current ??= setTimeout(() => pendingRef.current && apply(pendingRef.current), SWAP_DEADLINE_MS);
      }),
    [apply, base, oneFetch],
  );

  // At start, offline too: after a reload the service worker may hold a newer bundle than the one in this page.
  useEffect(() => {
    const first = setTimeout(() => void fetchBundle(), 0);
    return () => clearTimeout(first);
  }, [fetchBundle]);

  // Live updates: server-sent events say when the version changes, reopened whenever the browser gives up on them.
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    return openLiveStream({
      url: `${base}/events`,
      onVersion: (version) => {
        if (version !== versionRef.current) void fetchBundle();
      },
      onGone: () => setGone(true),
    });
  }, [base, fetchBundle]);

  // Heartbeat: the safety net for dropped streams, plus screen health and clock correction.
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    const oneBeat = oneAtATime();
    const beat = (): Promise<void> => oneBeat(async () => {
      clearTimeout(retry);
      const sentAt = Date.now();
      const answer = await ask(`${base}/beat`, isBeat, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: versionRef.current, slide: slideRef.current, sentAt }),
      });
      if (answer.from === 'us-removed') return setGone(true);
      if (answer.from === 'nobody' || !answer.data) {
        retry = setTimeout(() => void beat(), RETRY_BEAT_MS);
        return setOffline(true);
      }
      const { version, serverNow } = answer.data;
      setOffline(false);
      setClockOffsetMs((current) => nextClockOffset(current, { sentAt, serverNow, receivedAt: Date.now() }));
      if (version !== versionRef.current) void fetchBundle();
    });
    const first = setTimeout(() => void beat(), FIRST_BEAT_MS);
    const every = setInterval(() => void beat(), BEAT_MS);
    const markOffline = (): void => setOffline(true);
    const markOnline = (): void => void beat();
    window.addEventListener('offline', markOffline);
    window.addEventListener('online', markOnline);
    return () => {
      clearTimeout(first);
      clearTimeout(retry);
      clearInterval(every);
      window.removeEventListener('offline', markOffline);
      window.removeEventListener('online', markOnline);
    };
  }, [base, fetchBundle]);

  // Offline playback: the service worker keeps this page, its assets and the last bundle.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js', { scope: '/s/' })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        // The standalone player's script, styles and fonts, or the Next.js chunks when it runs inside the site.
        const assets = performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((url) => url.startsWith(window.location.origin) && /\/(_next\/static|player|fonts)\//.test(new URL(url).pathname));
        registration.active?.postMessage({ type: 'cache', urls: [window.location.pathname, `${base}/bundle`, ...assets] });
      })
      .catch(() => undefined);
  }, [base]);

  // Dishes that come up when the last promo ends, perhaps with no network: their photos have to be here by then.
  const { featured } = bundle.restaurant;
  useEffect(() => {
    featured?.forEach(({ photo }) => {
      if (photo) new Image().src = photo;
    });
  }, [featured]);

  const onBoundary = useCallback(
    (slide: string): void => {
      slideRef.current = slide;
      if (pendingRef.current) apply(pendingRef.current);
    },
    [apply],
  );

  if (gone) {
    return (
      <div className="scr-message" role="alert">
        <p className="scr-message-title">This screen link no longer works.</p>
        <p className="scr-message-body">
          Open <strong>{pairUrl}</strong> on this TV to connect it again.
        </p>
      </div>
    );
  }

  return (
    // The version a TV is playing, for support and checks: compare it with the console's latest.
    <div data-version={bundle.version} style={{ display: 'contents' }}>
      <ScreenPlayer
        restaurant={bundle.restaurant}
        layout={bundle.layout}
        theme={bundle.theme}
        language={bundleLanguage(bundle)}
        timing={bundle.timing}
        qrCodes={bundle.qrCodes}
        clockOffsetMs={clockOffsetMs}
        onBoundary={onBoundary}
        label={`${bundle.name}: ${bundle.restaurant.name} menu screen`}
      >
        {offline ? <span className="scr-offline" role="status" aria-label="Offline: playing the last menu" /> : null}
      </ScreenPlayer>
    </div>
  );
}
