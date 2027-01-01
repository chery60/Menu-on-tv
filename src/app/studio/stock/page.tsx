import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { card, heading, quiet } from '@/components/owner/ui';
import { may } from '@/features/accounts/permissions';
import { requirePermission, type RestaurantAccess } from '@/features/accounts/session';
import { PageTop } from '@/features/orders/components/sales/page-parts';
import { TryAgain } from '@/features/orders/components/sales/try-again';
import { RecipesCard } from '@/features/stock/components/recipes-card';
import { SET_UP } from '@/features/stock/components/set-up-href';
import { StockBoard } from '@/features/stock/components/stock-board';
import { StockList } from '@/features/stock/components/stock-list';
import { StockPage } from '@/features/stock/components/stock-page';
import { loadStock } from '@/features/stock/studio';
import { logger } from '@/lib/logger';
import { recordStockAction } from './actions';

export const metadata: Metadata = {
  title: 'Stock',
  robots: { index: false, follow: false },
};

const MENU = { href: '/studio/menu', name: 'Menu' } as const;

async function load(access: RestaurantAccess) {
  try {
    return await loadStock(access, new Date());
  } catch (error) {
    logger.error('stock.load_failed', error, { restaurantId: access.restaurant.id });
    return null;
  }
}

async function StockContent() {
  const access = await requirePermission('/studio/stock', 'stock.record');
  // Whoever can't open Menu has Stock as a tab, with nothing above it.
  const up = may(access.role, 'menu.edit') ? MENU : null;
  const stock = await load(access);
  if (!stock) {
    return (
      <>
        <PageTop title="Stock." up={up} />
        <TryAgain says="We couldn’t read your stock." />
      </>
    );
  }
  const isOwner = stock.role === 'owner';
  if (stock.ingredients.length === 0) {
    // Nothing yet: the first question is the page.
    if (isOwner) redirect(SET_UP);
    return (
      <>
        <PageTop title="Stock." up={up} />
        <section className={card}>
          <h2 className={heading}>An owner sets up stock.</h2>
          <p className="mt-2 text-night-soft">Then you can see what’s left here, and say what was bought, wasted and counted.</p>
        </section>
      </>
    );
  }
  return (
    <StockBoard title="Stock." up={up} ingredients={stock.ingredients} record={recordStockAction}>
      <div className={isOwner ? 'grid items-start gap-6 lg:grid-cols-2 lg:gap-8' : 'max-w-2xl'}>
        <div className="min-w-0">
          <StockList ingredients={stock.ingredients} isOwner={isOwner} />
          {isOwner ? (
            <Link href={SET_UP} className={`${quiet} mt-4 h-12! w-full`}>
              Add an ingredient
            </Link>
          ) : null}
        </div>
        {isOwner ? <RecipesCard stock={stock} /> : null}
      </div>
    </StockBoard>
  );
}

/** What's left of the few things a restaurant runs out of. Owners and staff (MT-116). */
export default function StockListPage() {
  return (
    <StockPage>
      <StockContent />
    </StockPage>
  );
}
