import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireRestaurant } from '@/features/accounts/session';
import { SetUp } from '@/features/stock/components/set-up';
import { StockPage } from '@/features/stock/components/stock-page';
import { loadStock } from '@/features/stock/studio';
import { addIngredientAction, changeIngredientAction, copyRecipeAction, recordStockAction, saveUsesAction, sellOutDishesAction, stopTrackingAction, undoSellOutAction } from '../actions';

export const metadata: Metadata = {
  title: 'Add to stock',
  robots: { index: false, follow: false },
};

async function AddContent() {
  const stock = await loadStock(await requireRestaurant('/studio/stock/add'), new Date());
  // Staff see what's left; owners say what is tracked.
  if (stock.role !== 'owner') redirect('/studio/stock');
  return <SetUp stock={stock} actions={{ addIngredientAction, changeIngredientAction, copyRecipeAction, recordStockAction, saveUsesAction, sellOutDishesAction, stopTrackingAction, undoSellOutAction }} />;
}

/** Three questions for each ingredient. Owners only (MT-116). */
export default function AddToStockPage() {
  return (
    <StockPage>
      <AddContent />
    </StockPage>
  );
}
