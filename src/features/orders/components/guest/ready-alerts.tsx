'use client';

import { Bell, BellRing, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { allowSound } from './chime';
import { saveNotify } from './order-api';
import { findOrder, updateOrder } from './phone-storage';
import { useAwake } from './use-awake';

const canNotify = (): boolean => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

const scopeOf = (secret: string): string => `/o/${secret}`;

/** The scope is this order's own page: that's how the worker knows what to open when the notification is tapped. */
async function subscribe(secret: string, pushKey: string): Promise<boolean> {
  const registration = await navigator.serviceWorker.register('/order-sw.js', { scope: scopeOf(secret) });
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

/** A finished order needs no worker on the guest's phone. */
export async function stopNotify(secret: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.filter((one) => new URL(one.scope).pathname === scopeOf(secret)).map((one) => one.unregister()));
}

type NotifyState = 'off' | 'asking' | 'on' | 'blocked' | 'failed';

interface ReadyAlertsProps {
  readonly secret: string;
  readonly pushKey: string | null;
  readonly soundOn: boolean;
  /** The page has something else to do first, like paying. */
  readonly isQuiet: boolean;
  readonly onSound: (on: boolean) => void;
}

/** How this phone can tell the guest: a chime while the page is open, and a notification where the phone allows one. */
export function ReadyAlerts({ secret, pushKey, soundOn, isQuiet, onSound }: ReadyAlertsProps) {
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
        <button type="button" className={isQuiet ? 'od-quiet' : 'od-primary'} onClick={() => void turnOnNotify()} disabled={notify === 'asking' || notify === 'blocked'}>
          <Bell aria-hidden="true" />
          Notify me when it’s ready
        </button>
      ) : null}
      {soundOn || noSound ? null : (
        <button type="button" className={offerNotify || isQuiet ? 'od-quiet' : 'od-primary'} onClick={() => (allowSound() ? onSound(true) : setNoSound(true))}>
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
