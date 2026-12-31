import { isPaidHere, isStuck, type KeptSale, type Sales } from '@/features/orders/offline/sales';
import type { CountShift } from './contract';

/** Never goes by itself: an order it is for has to be sorted out first. */
const isHeldUp = ({ sale }: KeptSale, sales: Sales): boolean => sale.kind === 'payment' && sale.orders.some((order) => 'secret' in order && isStuck(order.secret, sales));

const cashIn = ({ sale }: KeptSale): number => (sale.kind === 'payment' ? sale.payments.reduce((sum, { method, paise }) => (method === 'cash' ? sum + paise : sum), 0) : 0);

/** What `countShiftAction` asks for, from `useSales()`. A payment and its order that both need a look are one sale. */
export function onDeviceNow(sales: Sales, startedAt: string): CountShift['onDevice'] {
  const heldUp = sales.waiting.filter((kept) => isHeldUp(kept, sales));
  const stuck = [...sales.needsLook, ...heldUp].filter(({ sale }) => sale.at > startedAt);
  const orders = stuck.filter(({ sale }) => sale.kind === 'order');
  const alone = stuck.filter((kept) => kept.sale.kind === 'payment' && !orders.some(({ id }) => isPaidHere(id, [kept])));
  return {
    waiting: sales.waiting.length + sales.paying.length - heldUp.length,
    // One we can't read doesn't say when it was made or what was paid.
    needsLook: { sales: orders.length + alone.length + sales.unreadable.length, cashPaise: stuck.reduce((sum, kept) => sum + cashIn(kept), 0) },
  };
}
