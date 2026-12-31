'use client';

import { useState, type ReactNode } from 'react';
import { signOutAction } from '@/app/sign-in/actions';
import { primary, quiet } from '@/components/owner/ui';
import { closeSheet, Sheet } from '@/features/menu/components/sheet';
import { forgetSnapshot, useInternet, useSales } from '../../offline';
import { unsentCount, unsentText } from './words';

/** Before this browser is signed out, wherever that happens: sales made without internet stay on it (MT-115). `children` is the way to go through with it. */
export function UnsentWarning({ count, onStay, children }: { readonly count: number; readonly onStay: () => void; readonly children: ReactNode }) {
  return (
    <Sheet title="Sign out before they’re sent?" onClose={onStay}>
      <p className="text-lg font-semibold">{unsentText(count)}</p>
      <p className="mt-2">They stay on this device. They’re sent when someone from the same restaurant signs in here again. Until then they aren’t in your orders or takings.</p>
      <div className="mt-5 grid gap-2">
        <button type="button" data-autofocus className={primary} onClick={(event) => closeSheet(event.currentTarget)}>
          Stay signed in
        </button>
        {children}
      </div>
    </Sheet>
  );
}

/** Without the menu this device can't sell in a cut, so it goes only when signing out can work. */
export function useForget(): () => void {
  const online = useInternet();
  return () => {
    if (online !== false) forgetSnapshot();
  };
}

export const useUnsent = (): number => unsentCount(useSales());

export function SignOut({ className, formClass, children }: { readonly className: string; readonly formClass?: string; readonly children: ReactNode }) {
  const unsent = useUnsent();
  const forget = useForget();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <form
        action={signOutAction}
        className={formClass}
        onSubmit={(event) => {
          if (unsent === 0) return forget();
          event.preventDefault();
          setAsking(true);
        }}
      >
        <button type="submit" className={className}>
          {children}
        </button>
      </form>
      {asking ? (
        <UnsentWarning count={unsent} onStay={() => setAsking(false)}>
          <form action={signOutAction} onSubmit={forget}>
            <button type="submit" className={`${quiet} h-12 w-full`}>
              Sign out anyway
            </button>
          </form>
        </UnsentWarning>
      ) : null}
    </>
  );
}
