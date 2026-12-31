'use client';

import { CounterKeeper, useInternet, useSales, useSending, useSnapshot } from '@/features/orders/offline';

/** Shows that the page works. Design replaces it. */
export function OfflineStatus() {
  const online = useInternet();
  const snapshot = useSnapshot();
  const { waiting, needsLook } = useSales();
  const { arrived } = useSending();
  return (
    <>
      <CounterKeeper />
      <p>Internet: {online === null ? 'looking' : online ? 'yes' : 'no'}.</p>
      <p>{snapshot ? `Menu from ${snapshot.savedAt}.` : 'This device hasn’t got the menu.'}</p>
      <p>
        Waiting: {waiting.length}. Needs a look: {needsLook.length}. Sent: {arrived.length}.
      </p>
    </>
  );
}
