import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requirePermission } from '@/features/accounts/session';
import { PageTop } from '@/features/orders/components/sales/page-parts';
import { DishView } from '@/features/stock/components/dish-view';
import { StockPage } from '@/features/stock/components/stock-page';
import { loadStock } from '@/features/stock/studio';
import { addIngredientAction, changeIngredientAction, copyRecipeAction, saveUsesAction, stopTrackingAction } from '../../actions';

export const metadata: Metadata = {
  title: 'What goes in a dish',
  robots: { index: false, follow: false },
};

type Params = PageProps<'/studio/stock/dish/[itemId]'>['params'];

async function DishContent({ params }: { readonly params: Params }) {
  const [access, { itemId }] = await Promise.all([requirePermission('/studio/stock', 'stock.set-up', '/studio/stock'), params]);
  const stock = await loadStock(access, new Date());
  const dish = stock.role === 'owner' ? stock.dishes.find((one) => one.itemId === decodeURIComponent(itemId)) : undefined;
  if (stock.role !== 'owner' || !dish) redirect('/studio/stock');
  return (
    <>
      <PageTop title={`${dish.name}.`} up={{ href: '/studio/stock', name: 'Stock' }} />
      <DishView dish={dish} stock={stock} actions={{ addIngredientAction, changeIngredientAction, copyRecipeAction, saveUsesAction, stopTrackingAction }} />
    </>
  );
}

/** What goes in a dish, and what that costs. Owners only (MT-116). */
export default function DishPage({ params }: PageProps<'/studio/stock/dish/[itemId]'>) {
  return (
    <StockPage>
      <DishContent params={params} />
    </StockPage>
  );
}
