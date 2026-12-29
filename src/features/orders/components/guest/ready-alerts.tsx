'use client';

import { Bell, BellRing, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { allowSound } from './chime';
import { saveNotify } from './order-api';
import { findOrder, updateOrder } from './phone-storage';

/** The browser keeps the screen awake while the page is open, so the chime isn't lost to a sleeping phone. */
function useAwake(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const hold = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (stopped) return void lock.release();
        setHeld(true);
      } catch {
        // Low battery, or not allowed: the page then says only what it can still do.
        setHeld(false);
      }
    };
    void hold();
    // The browser lets go whenever the page is hidden.
    document.addEventListener('visibilitychange', hold);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
    };
  }, [on]);
  return held;
}

const canNotify = (): boolean => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

/** Its own scope, so it never replaces the TV's service worker (/s/). */
async function subscribe(secret: string, pushKey: string): Promise<boolean> {
  const registration = await navigator.serviceWorker.register('/order-sw.js', { scope: '/o/' });
  const existing = await registration.pushManager.getSubscription();
  // A new worker can't be subscribed until it is active.
  if (!registration.active) await becameActive(registration);
  const subscription = existing ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) }));
  return saveNotify(secret, subscription.toJSON());
}

const becameActive = (registration: ServiceWorkerRegistration): Promise<void> =>
  new Promise((resolve) => {
    const worker = registration.installing ?? registration.waiting;
    if (!worker) return resolve();
    worker.addEventListener('statechange', () => worker.state === 'activated' && resolve());
  });

type NotifyState = 'off' | 'asking' | 'on' | 'blocked' | 'failed';

interface ReadyAlertsProps {
  readonly secret: string;
  readonly pushKey: string | null;
  readonly soundOn: boolean;
  readonly onSound: (on: boolean) => void;
}

/** How this phone can tell the guest: a chime while the page is open, and a notification where the phone allows one. */
export function ReadyAlerts({ secret, pushKey, soundOn, onSound }: ReadyAlertsProps) {
  const [noSound, setNoSound] = useState(false);
  const [notify, setNotify] = useState<NotifyState>(() => (findOrder(secret)?.notify && canNotify() && Notification.permission === 'granted' ? 'on' : 'off'));
  const awake = useAwake(soundOn);
  const offerNotify = pushKey !== null && canNotify();

  const turnOnNotify = async (): Promise<void> => {
    if (!pushKey) return;
    setNotify('asking');
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'denied') return setNotify('blocked');
      if (permission !== 'granted') return setNotify('off');
      const saved = await subscribe(secret, pushKey);
      setNotify(saved ? 'on' : 'failed');
      if (saved) updateOrder(secret, { notify: true });
    } catch {
      setNotify('failed');
    }
  };

  return (
    <section className="od-alerts" aria-label="Tell me when it’s ready">
      {offerNotify && notify !== 'on' ? (
        <button type="button" className="od-primary" onClick={() => void turnOnNotify()} disabled={notify === 'asking' || notify === 'blocked'}>
          <Bell aria-hidden="true" />
          Notify me when it’s ready
        </button>
      ) : null}
      {soundOn || noSound ? null : (
        <button type="button" className={offerNotify ? 'od-quiet' : 'od-primary'} onClick={() => (allowSound() ? onSound(true) : setNoSound(true))}>
          <Volume2 aria-hidden="true" />
          Turn on sound
        </button>
      )}
      <p role="status">
        {notify === 'on' ? (
          <span className="od-alert-on">
            <BellRing aria-hidden="true" />
            We’ll notify you, even if you leave this page.
          </span>
        ) : null}
        {notify === 'blocked' ? <span>Notifications are blocked for this site on your phone.</span> : null}
        {notify === 'failed' ? <span>We couldn’t set up the notification. Try again, or turn on sound.</span> : null}
        {soundOn ? (
          <span className="od-alert-on">
            <Volume2 aria-hidden="true" />
            {awake ? 'Sound is on, and your screen will stay awake.' : 'Sound is on.'} Keep this page open.
          </span>
        ) : null}
        {!soundOn && notify !== 'on' ? <span>{noSound ? 'This browser can’t play sound. Keep this page open and watch for Ready.' : 'Hear a chime when it’s ready. Keep this page open.'}</span> : null}
      </p>
    </section>
  );
}
