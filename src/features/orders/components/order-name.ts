interface Named {
  readonly number: number | null;
  readonly ref?: string | null;
}

/** What staff call an order: "Order 47, KTP-1" when it was taken without internet, or only "Order KTP-1" while it has no number (MT-115). */
export const orderName = ({ number, ref }: Named): string => `Order ${[number, ref].filter(Boolean).join(', ')}`;

/** Several together: "Order 12", or "Orders 12, 47 (KTP-1)". */
export const orderNames = (orders: readonly Named[]): string => `${orders.length === 1 ? 'Order' : 'Orders'} ${orders.map(({ number, ref }) => (number && ref ? `${number} (${ref})` : (number ?? ref))).join(', ')}`;
