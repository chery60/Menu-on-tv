import { BookOpenText, LogOut, Megaphone, ReceiptText, Store, Sun, Tv, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand/brand-mark';
import { siteConfig } from '@/config/site';
import { currentAccess } from '@/features/accounts/session';
import { OwnerBar } from '@/features/orders/components/offline/owner-bar';
import { SignOut } from '@/features/orders/components/offline/sign-out';
import { CounterKeeper } from '@/features/orders/offline';
import { DemoHere } from './demo-here';

export type OwnerSection = 'today' | 'orders' | 'menu' | 'promos' | 'tvs' | 'restaurant';

interface Section {
  readonly id: OwnerSection;
  readonly href: string;
  readonly label: string;
  readonly Icon: LucideIcon;
}

/** The owner's six jobs, most frequent first: today's changes, orders, the menu, promos, the TVs, the restaurant. */
const SECTIONS: readonly Section[] = [
  { id: 'today', href: '/studio', label: 'Today', Icon: Sun },
  { id: 'orders', href: '/studio/orders', label: 'Orders', Icon: ReceiptText },
  { id: 'menu', href: '/studio/menu', label: 'Menu', Icon: BookOpenText },
  { id: 'promos', href: '/studio/promos', label: 'Promos', Icon: Megaphone },
  { id: 'tvs', href: '/studio/tvs', label: 'TVs', Icon: Tv },
  { id: 'restaurant', href: '/studio/restaurant', label: 'Restaurant', Icon: Store },
];

/** Six sections and Sign out share the bar from 768px, so cells stay narrow until there's room. */
const cell = 'flex h-full items-center gap-2 whitespace-nowrap border-l border-hairline px-3 text-[0.95rem] font-medium transition-colors hover:bg-telly-soft lg:px-5';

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

/**
 * The owner app's frame, in the site's brand. On a computer the sections sit in the top bar as framed
 * cells, the way the site's bar does; on a phone they move to a tab bar under the thumb. Sign-in and
 * setup get the logo only.
 */
export function OwnerFrame({ current, children }: { readonly current?: OwnerSection; readonly children: ReactNode }) {
  return (
    <div className="site min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-hairline bg-mist/90 backdrop-blur">
        {current ? (
          <OwnerBar>
            <Logo href="/studio" label="Today" />
            <nav aria-label="Owner app" className="ml-auto hidden md:flex">
              {SECTIONS.map((section) => (
                <Link key={section.id} href={section.href} aria-current={section.id === current ? 'page' : undefined} className={`${cell} ${section.id === current ? 'text-night' : 'text-night-soft'}`}>
                  {section.id === current ? <span aria-hidden="true" className="size-[7px] bg-chilli" /> : null}
                  {section.label}
                </Link>
              ))}
            </nav>
            <SignOut formClass="ml-auto flex md:ml-0" className={`${cell} text-night-soft`}>
              <LogOut className="size-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Sign out</span>
            </SignOut>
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

      <main className={`mx-auto max-w-[1100px] px-4 pt-6 sm:px-6 sm:pt-10 ${current ? 'pb-28 md:pb-16' : 'pb-16'}`}>{children}</main>

      {current ? (
        <nav aria-label="Owner app" className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-mist/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {/* "Restaurant" needs more than a sixth of a 375px phone at a readable size, so its column is wider. */}
          <ul className="grid grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.3fr)]">
            {SECTIONS.map(({ id, href, label, Icon }) => (
              <li key={id} className="border-l border-hairline first:border-l-0">
                <Link href={href} aria-current={id === current ? 'page' : undefined} className={`relative flex h-16 flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold min-[360px]:text-[0.78rem] ${id === current ? 'text-night' : 'text-night-dim'}`}>
                  {id === current ? <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-chilli" /> : null}
                  <Icon className="size-5" aria-hidden="true" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
