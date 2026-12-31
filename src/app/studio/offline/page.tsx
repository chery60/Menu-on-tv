import type { Metadata } from 'next';
import { OfflineStatus } from './status';

export const metadata: Metadata = {
  title: 'No internet',
  robots: { index: false, follow: false },
};

/** Opens without internet, from the copy each device keeps (MT-115, ADR-014). Static: no session and no data, everything comes from the device. */
export default function OfflinePage() {
  return (
    <main className="site min-h-dvh p-6">
      <h1 className="font-display text-3xl">Sell without internet.</h1>
      <OfflineStatus />
    </main>
  );
}
