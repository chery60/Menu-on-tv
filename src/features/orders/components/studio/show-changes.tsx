'use client';

import { useRouter } from 'next/navigation';
import { textLink } from '@/components/owner/ui';
import { reachable } from './use-fresh';

/** After a refusal, beside what is typed: the page as it is now, when someone asks for it. By itself it never refreshes under them. */
export function ShowChanges() {
  const router = useRouter();
  return (
    <button type="button" className={`${textLink} min-h-11`} onClick={() => void reachable().then((can) => can && router.refresh())}>
      Show what changed
    </button>
  );
}
