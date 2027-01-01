'use client';

import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { card, heading, kicker, primary } from '@/components/owner/ui';
import { plural, rupees } from '../guest/cart';
import type { RightNow } from './order-groups';
import { useFresh } from './use-fresh';

/** Slower than the Orders page: this answers "how is it going?", and Orders is where it is worked. */
const REFRESH_MS = 20_000;

interface RightNowProps {
  readonly now: RightNow;
  /** Not set for someone who doesn't see what a day came to. */
  readonly takenPaise?: number;
  readonly canTakeOrders?: boolean;
  readonly paused: boolean;
  readonly kitchenOn: boolean;
  /** An owner goes from what was taken to Sales; staff, who can't open that, to Bills. */
  readonly isOwner?: boolean;
}

/** What is happening in the restaurant, at the top of the page an owner opens first. Every number leads to where it is dealt with. */
export function RightNowCard({ now, takenPaise, canTakeOrders = true, paused, kitchenOn, isOwner = false }: RightNowProps) {
  useFresh(false, REFRESH_MS);
  const cells = [
    { name: 'In the kitchen', value: String(now.kitchen), href: '/studio/orders' },
    { name: 'Ready', value: String(now.ready), href: '/studio/orders', needsYou: now.ready > 0 },
    { name: 'Still to pay', value: rupees(now.toPayPaise), href: '/studio/orders', needsYou: now.toPay > 0 },
    ...(takenPaise === undefined ? [] : [{ name: 'Taken today', value: rupees(takenPaise), href: isOwner ? '/studio/sales' : '/studio/bills' }]),
  ];
  return (
    <section aria-labelledby="now-title" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="now-title" className={heading}>
          Right now.
        </h2>
        {canTakeOrders ? (
          <Link href="/studio/orders/new" className={primary}>
            New order
          </Link>
        ) : null}
      </div>
      {paused || !kitchenOn || now.refunds > 0 ? (
        <ul className="mt-4 space-y-2">
          {[
            paused ? 'Ordering is paused, so guests can’t order.' : kitchenOn ? null : 'No kitchen display is on, so guests can’t order.',
            now.refunds > 0 ? `${plural(now.refunds, 'refund', 'refunds')} to give back.` : null,
          ].map((text) =>
            text ? (
              <li key={text}>
                <Link href="/studio/orders" className="flex items-start gap-3 border-l-4 border-masala bg-masala-soft p-3 font-semibold hover:underline">
                  <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                  {text}
                </Link>
              </li>
            ) : null,
          )}
        </ul>
      ) : null}
      <ul className={`mt-5 grid grid-cols-2 gap-px border border-hairline bg-hairline ${takenPaise === undefined ? 'sm:grid-cols-3' : 'lg:grid-cols-4'}`}>
        {cells.map(({ name, value, href, needsYou }) => (
          <li key={name} className="flex">
            <Link href={href} className="flex min-h-24 w-full flex-col justify-between gap-2 bg-page p-4 hover:bg-telly-soft">
              <span className={`${kicker} flex items-center gap-2`}>
                {needsYou ? <span aria-hidden="true" className="size-[7px] shrink-0 bg-chilli" /> : null}
                {name}
              </span>
              <span className="tabular font-display text-[1.7rem] leading-none sm:text-[2rem]">{value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
