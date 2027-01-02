'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { quiet } from '@/components/owner/ui';
import { UnsentWarning, useUnsent } from './sign-out';

/** A screen that becomes a kitchen display or a kiosk signs this browser out, so its unsent sales are named first (MT-115). */
export default function PairWarning({ onGoOn }: { readonly onGoOn: () => void }) {
  const router = useRouter();
  const unsent = useUnsent();
  // All sent by now, or only kept to tell orders apart.
  useEffect(() => {
    if (unsent === 0) onGoOn();
  }, [unsent, onGoOn]);
  if (unsent === 0) return null;
  return (
    <div className="site text-left">
      <UnsentWarning title="Connecting it signs you out here." count={unsent} onStay={() => router.push('/studio')}>
        <button type="button" className={`${quiet} h-12! w-full`} onClick={onGoOn}>
          Connect this screen anyway
        </button>
      </UnsentWarning>
    </div>
  );
}
