'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openLiveStream } from '@/features/screen/live-stream';
import type { BoardTicket, KitchenBoard } from '../../contract';
import type { KitchenMove } from '../../schema';
import { applyMove, arrivals, openLines, reverse } from './board-view';
import { chimeReady, playChime, unlockChime } from './chime';

/** Asking for the board also says this display is on; two quiet minutes would pause ordering (MT-107). */
const REFRESH_MS = 25_000;
const REQUEST_TIMEOUT_MS = 12_000;
/** Streams are cut and reopened in the normal run of things; only a gap this long is worth saying. */
const RECONNECT_GRACE_MS = 3_000;
/** How long a finished ticket keeps its slot, with its own Undo. */
const LEAVING_MS = 5_000;
/** An old Undo is a trap: after this it goes away. */
const UNDO_MS = 30_000;
const PROBLEM_MS = 8_000;
/** A tap the restaurant was too busy to save is sent once more after this. */
const BUSY_WAIT_MS = 1_500;

interface Envelope<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly error?: string;
}

export interface LastTap {
  readonly text: string;
  readonly moves: readonly KitchenMove[];
}

/** A ticket just finished here. It holds its slot for a moment, with its own Undo. */
export interface Leaving {
  readonly ticket: BoardTicket;
  /** The ticket before the tap, shown again the moment Undo is tapped. */
  readonly before: BoardTicket;
  readonly moves: readonly KitchenMove[];
  readonly undone: boolean;
}

export interface Kitchen {
  readonly board: KitchenBoard | null;
  /** The server's clock minus this device's: tablets in kitchens drift. */
  readonly clockOffset: number;
  readonly leaving: readonly Leaving[];
  readonly gone: boolean;
  readonly reconnecting: boolean;
  readonly soundOn: boolean;
  readonly problem: string | null;
  readonly lastTap: LastTap | null;
  /** `text` says what happened, beside Undo: "Started order 42". */
  readonly act: (move: KitchenMove, text: string) => void;
  readonly undo: (moves: readonly KitchenMove[]) => void;
  readonly turnSoundOn: () => void;
}

class RefusedError extends Error {}

/** A kitchen display's data: the live board, taps shown before the server answers, the chime and the screen kept on. */
export function useKitchen(token: string): Kitchen {
  const base = `/api/kitchen/${encodeURIComponent(token)}`;
  const [served, setServed] = useState<{ readonly board: KitchenBoard; readonly clockOffset: number } | null>(null);
  const [pending, setPending] = useState<readonly KitchenMove[]>([]);
  const [leaving, setLeaving] = useState<readonly Leaving[]>([]);
  const [gone, setGone] = useState(false);
  const [connected, setConnected] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [lastTap, setLastTap] = useState<LastTap | null>(null);
  const versionRef = useRef('');
  const newestRef = useRef(0);
  const seenRef = useRef<ReadonlySet<string> | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const waitingRef = useRef(0);

  const board = useMemo(() => (served ? pending.reduce(applyMove, served.board) : null), [served, pending]);

  const receive = useCallback((next: KitchenBoard): void => {
    if (next.now < newestRef.current) return;
    newestRef.current = next.now;
    versionRef.current = next.version;
    const seen = seenRef.current;
    if (seen && arrivals(seen, next).length > 0) playChime();
    // Every ticket ever shown is remembered, so an undone one doesn't ring again.
    seenRef.current = new Set([...(seen ?? []), ...next.tickets.map((ticket) => ticket.id)]);
    setServed({ board: next, clockOffset: next.now - Date.now() });
  }, []);

  const request = useCallback(
    async (path: 'board' | 'moves', move?: KitchenMove): Promise<KitchenBoard> => {
      const ask = (): Promise<Response> =>
        fetch(`${base}/${path}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          ...(move ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(move) } : {}),
        });
      let response = await ask();
      if (response.status === 503) {
        await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
        response = await ask();
      }
      const body = (await response.json().catch(() => null)) as Envelope<KitchenBoard> | null;
      if (response.status === 404 && path === 'board') setGone(true);
      if (!response.ok || !body?.data) throw response.status >= 400 && response.status < 500 && body?.error ? new RefusedError(body.error) : new Error(`HTTP ${response.status}`);
      return body.data;
    },
    [base],
  );

  const refresh = useCallback(async (): Promise<void> => {
    // A tap's own reply carries the board; an older read in the middle would show the tap undone for a moment.
    if (waitingRef.current > 0) return;
    try {
      const next = await request('board');
      setConnected(true);
      if (waitingRef.current === 0) receive(next);
    } catch {
      setConnected(false);
    }
  }, [receive, request]);

  const send = useCallback(
    (moves: readonly KitchenMove[]): void => {
      waitingRef.current += moves.length;
      setPending((current) => [...current, ...moves]);
      for (const move of moves) {
        queueRef.current = queueRef.current.then(async () => {
          try {
            receive(await request('moves', move));
            setConnected(true);
          } catch (error) {
            setProblem(error instanceof RefusedError ? error.message : 'That tap wasn’t saved. Check the internet, then tap again.');
            setLastTap(null);
            setLeaving([]);
          }
          waitingRef.current -= 1;
          setPending((current) => current.slice(1));
          if (waitingRef.current === 0) void refresh();
        });
      }
    },
    [receive, refresh, request],
  );

  const act = useCallback(
    (move: KitchenMove, text: string): void => {
      if (!board) return;
      const moves = reverse(board, move);
      setProblem(null);
      setLastTap({ text, moves });
      if (move.type === 'done') {
        const after = applyMove(board, move);
        const finished = board.tickets
          .filter((before) => !after.tickets.some((left) => left.id === before.id))
          .map((before): Leaving => ({
            before: { ...before, cooking: true },
            ticket: { ...before, cooking: true, lines: before.lines.map((line) => (openLines(before).includes(line) ? { ...line, state: 'done' } : line)) },
            moves,
            undone: false,
          }));
        if (finished.length > 0) {
          setLeaving((current) => [...current, ...finished]);
          setTimeout(() => setLeaving((current) => current.filter((entry) => !finished.some((mine) => mine.moves === entry.moves))), LEAVING_MS);
        }
      }
      send([move]);
    },
    [board, send],
  );

  const undo = useCallback(
    (moves: readonly KitchenMove[]): void => {
      setLastTap(null);
      setProblem(null);
      setLeaving((current) => current.map((entry) => (entry.moves === moves ? { ...entry, undone: true } : entry)));
      send(moves);
    },
    [send],
  );

  // Live while someone can see it. A hidden display must not count as on, or orders would go unseen.
  useEffect(() => {
    if (gone) return;
    let stop: (() => void) | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const close = (): void => {
      stop?.();
      stop = null;
      if (timer) clearInterval(timer);
      timer = null;
    };
    const follow = (): void => {
      close();
      if (document.hidden) return;
      void refresh();
      timer = setInterval(() => void refresh(), REFRESH_MS);
      stop = openLiveStream({
        url: `${base}/events`,
        onVersion: (version) => {
          if (version !== versionRef.current) void refresh();
        },
        onGone: () => setGone(true),
        open: (url) => {
          const source = new EventSource(url);
          source.addEventListener('open', () => setConnected(true));
          source.addEventListener('error', () => setConnected(false));
          return source;
        },
      });
    };
    const offline = (): void => setConnected(false);
    const first = setTimeout(follow, 0);
    document.addEventListener('visibilitychange', follow);
    window.addEventListener('online', follow);
    window.addEventListener('offline', offline);
    return () => {
      clearTimeout(first);
      close();
      document.removeEventListener('visibilitychange', follow);
      window.removeEventListener('online', follow);
      window.removeEventListener('offline', offline);
    };
  }, [base, gone, refresh]);

  // The first tap anywhere turns sound on; coming back to the page checks it is still on.
  const turnSoundOn = useCallback((): void => {
    void unlockChime().then(setSoundOn);
  }, []);
  useEffect(() => {
    const tapped = (): void => {
      if (!chimeReady()) turnSoundOn();
    };
    const first = setTimeout(turnSoundOn, 0);
    // iOS counts a tap when the finger lifts, others when it lands.
    window.addEventListener('pointerdown', tapped);
    window.addEventListener('click', tapped);
    document.addEventListener('visibilitychange', tapped);
    return () => {
      clearTimeout(first);
      window.removeEventListener('pointerdown', tapped);
      window.removeEventListener('click', tapped);
      document.removeEventListener('visibilitychange', tapped);
    };
  }, [turnSoundOn]);

  // Keep the screen on. The browser drops the lock when the page is hidden, so take it again on return.
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const hold = (): void => {
      if (document.hidden || (lock && !lock.released)) return;
      navigator.wakeLock.request('screen').then(
        (held) => {
          lock = held;
        },
        () => undefined,
      );
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    window.addEventListener('pointerup', hold);
    return () => {
      document.removeEventListener('visibilitychange', hold);
      window.removeEventListener('pointerup', hold);
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setReconnecting(!connected), connected ? 0 : RECONNECT_GRACE_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  useEffect(() => {
    if (!lastTap) return;
    const timer = setTimeout(() => setLastTap(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [lastTap]);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), PROBLEM_MS);
    return () => clearTimeout(timer);
  }, [problem]);

  return { board, clockOffset: served?.clockOffset ?? 0, leaving, gone, reconnecting, soundOn, problem, lastTap, act, undo, turnSoundOn };
}
