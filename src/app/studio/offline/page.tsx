import type { Metadata } from 'next';
import { OfflineCounter } from '@/features/orders/components/offline/offline-counter';

export const metadata: Metadata = {
  title: 'No internet',
  robots: { index: false, follow: false },
};

/** Opens without internet, from the copy each device keeps (MT-115, ADR-014). Static: no session and no data, everything comes from the device. */
export default function OfflinePage() {
  return <OfflineCounter />;
}
