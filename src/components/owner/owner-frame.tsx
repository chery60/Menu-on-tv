import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand/brand-mark';
import { siteConfig } from '@/config/site';
import { currentAccess } from '@/features/accounts/session';
import { loadCounter } from '@/features/counter/studio';
import { DemoBand } from '@/features/demos/components/demo-band';
import { OwnerBar } from '@/features/orders/components/offline/owner-bar';
import { CounterKeeper } from '@/features/orders/offline';
import { DemoHere } from './demo-here';
import { CornerHere, TabsHere } from './frame-here';
import type { OwnerSection } from './owner-tabs';

export type { OwnerSection };

const Logo = ({ href, label }: { readonly href: string; readonly label: string }) => (
  <Link href={href} aria-label={label} className="flex items-center px-4 sm:px-6">
    <BrandLogo />
  </Link>
);

/** For a rep in a demo, and nobody else (MT-35). */
async function RepsDemo() {
  const access = await currentAccess();
  return access?.role === 'rep' && access.restaurant ? <DemoHere demoId={access.restaurant.id} /> : null;
}

interface TabsProps {
  readonly current: OwnerSection;
  readonly isPhone?: boolean;
}
const JobTabs = async (props: TabsProps) => <TabsHere {...props} job={(await currentAccess())?.role ?? undefined} />;
const Tabs = (props: TabsProps) => (
  <Suspense fallback={<TabsHere {...props} />}>
    <JobTabs {...props} />
  </Suspense>
);
const Corner = async () => <CornerHere counter={await loadCounter()} />;

interface OwnerFrameProps {
  readonly current?: OwnerSection;
  readonly children: ReactNode;
}

/**
 * The owner app's frame, in the site's brand. On a computer the sections sit in the top bar as framed
 * cells, the way the site's bar does; on a phone they move to a tab bar under the thumb. Sign-in and
 * setup get the logo only. Who is here decides the tabs, and on a shared counter the corner has their
 * name and the lock (MT-118).
 */
export function OwnerFrame({ current, children }: OwnerFrameProps) {
  return (
    <div data-owner={current ? true : undefined} className="site min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-hairline bg-mist/90 backdrop-blur">
        {current ? (
          <OwnerBar
            corner={
              <Suspense fallback={<CornerHere />}>
                <Corner />
              </Suspense>
            }
          >
            <Logo href={current === 'demos' ? '/studio/demos' : '/studio'} label={current === 'demos' ? 'Demos' : 'Today'} />
            <Tabs current={current} />
            {/* Keeps this device ready to sell without internet, and sends what it sold (MT-115). */}
            <CounterKeeper />
            <Suspense fallback={null}>
              <RepsDemo />
            </Suspense>
          </OwnerBar>
        ) : (
          <div className="mx-auto flex h-14 max-w-[1100px] items-stretch border-x border-hairline sm:h-16">
            <Logo href="/" label={`${siteConfig.name} home`} />
          </div>
        )}
      </header>

      <main className={`mx-auto max-w-[1100px] px-4 pt-6 sm:px-6 sm:pt-10 ${current && current !== 'demos' ? 'pb-28 md:pb-16' : 'pb-16'}`}>
        {current && current !== 'demos' ? (
          <Suspense fallback={null}>
            <DemoBand />
          </Suspense>
        ) : null}
        {children}
      </main>

      {current ? <Tabs current={current} isPhone /> : null}
    </div>
  );
}
