import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { Restaurant } from '@/features/accounts/schema';
import { loadOpenShift } from '../studio';
import { dayText } from './words';

/** For Today, in one line: that a shift has been open since yesterday or longer, and nothing otherwise. */
export async function ShiftStillOpen({ restaurant, now }: { readonly restaurant: Restaurant; readonly now: Date }) {
  const open = await loadOpenShift(restaurant, now);
  if (!open?.isLong) return null;
  return (
    <Link href="/studio/bills/shifts" className="flex min-h-14 items-center gap-4 border border-hairline bg-page px-5 py-3 font-semibold hover:bg-mist sm:px-7">
      <span className="min-w-0 flex-1">The shift from {dayText(open.startedAt, restaurant.outlets[0].timeZone)} is still open. Count the drawer.</span>
      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}
