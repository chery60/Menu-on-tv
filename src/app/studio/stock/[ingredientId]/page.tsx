import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requirePermission } from '@/features/accounts/session';
import { kicker } from '@/components/owner/ui';
import { IngredientSettings } from '@/features/stock/components/ingredient-settings';
import { IngredientView } from '@/features/stock/components/ingredient-view';
import { StockBoard } from '@/features/stock/components/stock-board';
import { StockList } from '@/features/stock/components/stock-list';
import { StockPage } from '@/features/stock/components/stock-page';
import { businessDay } from '@/features/orders/day';
import { loadIngredient, loadStock } from '@/features/stock/studio';
import { changeIngredientAction, recordStockAction, stopTrackingAction } from '../actions';

export const metadata: Metadata = {
  title: 'Stock',
  robots: { index: false, follow: false },
};

type Params = PageProps<'/studio/stock/[ingredientId]'>['params'];

async function IngredientContent({ params }: { readonly params: Params }) {
  const [access, { ingredientId }] = await Promise.all([requirePermission('/studio/stock', 'stock.record'), params]);
  const now = new Date();
  const [page, stock] = await Promise.all([loadIngredient(access, decodeURIComponent(ingredientId), now), loadStock(access, now)]);
  // Not tracked any more, or never this restaurant's.
  if (!page) redirect('/studio/stock');
  const { timeZone } = access.restaurant.outlets[0];
  const { ingredient } = page;
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-10">
      <nav aria-label="Everything in stock" className="hidden lg:block">
        <p className={`${kicker} mb-3 flex min-h-11 items-center`}>Everything in stock</p>
        <StockList ingredients={stock.ingredients} isOwner={stock.role === 'owner'} openId={ingredient.id} />
      </nav>
      <div className="min-w-0">
        <StockBoard key={ingredient.id} title={`${ingredient.name}.`} up={{ href: '/studio/stock', name: 'Stock' }} ingredients={[ingredient]} record={recordStockAction}>
          <IngredientView page={page} today={businessDay(now, timeZone)} timeZone={timeZone} settings={page.role === 'owner' ? <IngredientSettings ingredient={page.ingredient} change={changeIngredientAction} stop={stopTrackingAction} /> : undefined} />
        </StockBoard>
      </div>
    </div>
  );
}

/** One ingredient: what's left, where it goes, and the last 30 days (MT-116). */
export default function IngredientPage({ params }: PageProps<'/studio/stock/[ingredientId]'>) {
  return (
    <StockPage>
      <IngredientContent params={params} />
    </StockPage>
  );
}
