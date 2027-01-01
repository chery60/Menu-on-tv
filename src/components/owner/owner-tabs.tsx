import { BookOpenText, Megaphone, Package, ReceiptText, Store, Sun, Tv, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { Job } from '@/features/accounts/components/jobs';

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


/** A cashier and a cook can't open the menu, promos or TVs. Stock takes Menu's place: they record it, and it is under Menu for everyone else (MT-118). */
const STOCK: Section = { id: 'menu', href: '/studio/stock', label: 'Stock', Icon: Package };
const COUNTER = ['today', 'orders', 'menu', 'restaurant'];
export const sectionsFor = (job: Job): readonly Section[] => (job === 'cashier' || job === 'kitchen' ? SECTIONS.filter(({ id }) => COUNTER.includes(id)).map((section) => (section.id === 'menu' ? STOCK : section)) : SECTIONS);

/** Six sections and Sign out share the bar from 768px, so cells stay narrow until there's room. */
export const cell = 'flex h-full items-center gap-2 whitespace-nowrap border-l border-hairline px-3 text-[0.95rem] font-medium transition-colors hover:bg-telly-soft lg:px-5';

/** The sections: framed cells in the bar on a computer, a tab bar under the thumb on a phone. */
export function OwnerTabs({ current, job, isPhone = false }: { readonly current: OwnerSection; readonly job: Job; readonly isPhone?: boolean }) {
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
      <ul className={`grid ${sections.length === 4 ? 'grid-cols-4' : 'grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.3fr)]'}`}>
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
