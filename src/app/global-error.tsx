'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { card, heading, primary } from '@/components/owner/ui';
import { afterFailure, isOwnerPage } from '@/features/orders/offline/after-failure';
import { OFFLINE_PAGE } from '@/features/orders/offline/page-cache';
import { fonts } from './fonts';
import './globals.css';

const never = () => () => undefined;

/**
 * Every page that breaks ends here, in place of Next's own black page: there is no other error boundary, and only this
 * one also covers the root layout. Next writes the error to the console itself.
 */
export default function PageFailed() {
  const isOwners = useSyncExternalStore(never, isOwnerPage, () => false);

  useEffect(() => {
    let isOn = true;
    void afterFailure().then((next) => {
      if (!isOn) return;
      // Never the router: it is what broke, and it asks the server for the page.
      if (next === 'offline') window.location.replace(OFFLINE_PAGE);
      if (next === 'again') window.location.reload();
    });
    return () => {
      isOn = false;
    };
  }, []);

  return (
    <html lang="en" className={`${fonts} antialiased`}>
      <body className="site min-h-dvh">
        <title>This page didn’t load</title>
        <main className="mx-auto max-w-[560px] px-4 pt-10 sm:pt-20">
          <div role="alert" className={card}>
            <h1 className={heading}>This page didn’t load.</h1>
            <p className="mt-3">{isOwners ? 'Your saved orders and payments are safe. ' : ''}Try again, or check the internet on this device.</p>
            <button type="button" onClick={() => window.location.reload()} className={`mt-6 ${primary}`}>
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
