import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { Blocks, PageTop } from '@/features/orders/components/sales/page-parts';

/** The frame every Stock page has: Menu lit in the tabs, and its shape held while it is read. */
export function StockPage({ children }: { readonly children: ReactNode }) {
  return (
    <OwnerFrame current="menu">
      {/* Room for the bar that sticks at the foot, so a box reached with Tab is never under it. */}
      <div className="[&_:is(input,select,button,a)]:scroll-my-48">
        <Suspense
          fallback={
            <>
              <PageTop title="Stock." up={{ href: '/studio/menu', name: 'Menu' }} />
              <Blocks heights={['h-12 max-w-md', 'h-[50vh]']} />
            </>
          }
        >
          {children}
        </Suspense>
      </div>
    </OwnerFrame>
  );
}
