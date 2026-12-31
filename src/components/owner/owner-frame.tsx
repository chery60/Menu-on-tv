import { LogOut } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/brand/brand-mark';
import { siteConfig } from '@/config/site';
import { OwnerBar } from '@/features/orders/components/offline/owner-bar';
import { SignOut } from '@/features/orders/components/offline/sign-out';
import { CounterKeeper } from '@/features/orders/offline';
import type { Job } from '@/features/accounts/components/jobs';
import { cell, OwnerTabs, type OwnerSection } from './owner-tabs';

export type { OwnerSection };

const Logo = ({ href, label }: { readonly href: string; readonly label: string }) => (
  <Link href={href} aria-label={label} className="flex items-center px-4 sm:px-6">
    <BrandLogo />
  </Link>
);

interface OwnerFrameProps {
  readonly current?: OwnerSection;
  readonly job?: Job;
  /** Who is in on a shared counter, with Switch, in Sign out's place. It stays in a cut too (MT-118). */
  readonly person?: ReactNode;
  readonly children: ReactNode;
}

/**
 * The owner app's frame, in the site's brand. On a computer the sections sit in the top bar as framed
 * cells, the way the site's bar does; on a phone they move to a tab bar under the thumb. Sign-in and
 * setup get the logo only.
 */
export function OwnerFrame({ current, job = 'owner', person, children }: OwnerFrameProps) {
  return (
    <div data-owner={current ? true : undefined} className="site min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-hairline bg-mist/90 backdrop-blur">
        {current ? (
          <OwnerBar person={person}>
            <Logo href="/studio" label="Today" />
            <OwnerTabs current={current} job={job} />
            {person ? null : (
              <SignOut formClass="ml-auto flex md:ml-0" className={`${cell} text-night-soft`}>
                <LogOut className="size-4" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Sign out</span>
              </SignOut>
            )}
            {/* Keeps this device ready to sell without internet, and sends what it sold (MT-115). */}
            <CounterKeeper />
          </OwnerBar>
        ) : (
          <div className="mx-auto flex h-14 max-w-[1100px] items-stretch border-x border-hairline sm:h-16">
            <Logo href="/" label={`${siteConfig.name} home`} />
          </div>
        )}
      </header>

      <main className={`mx-auto max-w-[1100px] px-4 pt-6 sm:px-6 sm:pt-10 ${current ? 'pb-28 md:pb-16' : 'pb-16'}`}>{children}</main>

      {current ? (
        <OwnerTabs current={current} job={job} isPhone />
      ) : null}
    </div>
  );
}
