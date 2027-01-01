import { BookOpenText, Megaphone, Package, ReceiptText, Store, Sun, Tv, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { Job } from '@/features/accounts/components/jobs';

export type OwnerSection = 'demos' | 'today' | 'orders' | 'menu' | 'promos' | 'tvs' | 'restaurant';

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


/** A cashier and a cook can't open the menu, promos or TVs. Stock takes Menu's place: they record it, and it is under Menu for everyone else (MT-118). */
const STOCK: Section = { id: 'menu', href: '/studio/stock', label: 'Stock', Icon: Package };
const COUNTER = ['today', 'orders', 'menu', 'restaurant'];
/** A rep in one of their demos has what they show an owner (MT-35). The way back to Demos is in the demo's band. */
const SHOWN = ['menu', 'promos', 'tvs'];
/** Whose tabs: someone's by their job, or a rep's. */
export type TabsOf = Job | 'rep';
export function sectionsFor(job: TabsOf): readonly Section[] {
  if (job === 'rep') return SECTIONS.filter(({ id }) => SHOWN.includes(id));
  if (job === 'cashier' || job === 'kitchen') return SECTIONS.filter(({ id }) => COUNTER.includes(id)).map((section) => (section.id === 'menu' ? STOCK : section));
  return SECTIONS;
}

/** Six sections and Sign out share the bar from 768px, so cells stay narrow until there's room. */
export const cell = 'flex h-full items-center gap-2 whitespace-nowrap border-l border-hairline px-3 text-[0.95rem] font-medium transition-colors hover:bg-telly-soft lg:px-5';

/** The sections: framed cells in the bar on a computer, a tab bar under the thumb on a phone. */
export function OwnerTabs({ current, job, isPhone = false }: { readonly current: OwnerSection; readonly job: TabsOf; readonly isPhone?: boolean }) {
  // A rep's list of demos: no demo is being shown there, so there is nothing to switch to.
  if (current === 'demos') return null;
  const sections = sectionsFor(job);
  if (!isPhone) {
    return (
      <nav aria-label="Owner app" className="ml-auto hidden md:flex">
        {sections.map(({ id, href, label }) => (
          <Link key={id} href={href} aria-current={id === current ? 'page' : undefined} className={`${cell} ${id === current ? 'text-night' : 'text-night-soft'}`}>
            {id === current ? <span aria-hidden="true" className="size-[7px] bg-chilli" /> : null}
            {label}
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label="Owner app" className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-mist/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {/* "Restaurant" needs more than a sixth of a 375px phone at a readable size, so its column is wider. */}
      <ul className={`grid ${sections.length === 3 ? 'grid-cols-3' : sections.length === 4 ? 'grid-cols-4' : 'grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.3fr)]'}`}>
        {sections.map(({ id, href, label, Icon }) => (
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
  );
}
