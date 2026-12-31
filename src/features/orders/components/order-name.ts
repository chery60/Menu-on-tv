interface Named {
  readonly number: number | null;
  readonly ref?: string | null;
}

/** What staff call an order: "Order 47, KTP-1" when it was taken without internet, or only "Order KTP-1" while it has no number (MT-115). */
export const orderName = ({ number, ref }: Named): string => `Order ${[number, ref].filter(Boolean).join(', ')}`;

/** Several together: "Orders 12, 47 (KTP-1)". */
export const orderNames = (orders: readonly Named[]): string => (orders.length === 1 ? orderName(orders[0]) : `Orders ${orders.map(({ number, ref }) => (number && ref ? `${number} (${ref})` : (number ?? ref))).join(', ')}`);

/** "2 × Noodles (Full)". */
export const dishText = ({ quantity, name, size }: { readonly quantity: number; readonly name: string; readonly size: string }): string => `${quantity} × ${name}${size ? ` (${size})` : ''}`;
