/**
 * Where on the page for a cut someone lands (MT-115). It travels behind the #, which the worker and the server never
 * see. An order goes by our id or its reference: its secret opens the guest's page, so it is never in an address.
 */
export type Place =
  /** The order being taken. `sent`: it was sent once and got no answer, so we may have it. */
  | { readonly at: 'order'; readonly sent: boolean }
  /** The payment for a table, or for one order. */
  | { readonly at: 'pay'; readonly id: string }
  /** What was just kept, and the change still to give for it. */
  | { readonly at: 'kept'; readonly ref: string; readonly changePaise: number };

export function hashOf(place: Place): string {
  switch (place.at) {
    case 'order':
      return place.sent ? '#order-sent' : '#order';
    case 'pay':
      return `#pay=${place.id}`;
    case 'kept':
      return `#kept=${place.ref}${place.changePaise > 0 ? `,${place.changePaise}` : ''}`;
  }
}

/** Null for anything else: someone may have typed it. */
export function placeFrom(hash: string): Place | null {
  if (hash === '#order' || hash === '#order-sent') return { at: 'order', sent: hash === '#order-sent' };
  const [, pay] = /^#pay=([\w-]{1,64})$/.exec(hash) ?? [];
  if (pay) return { at: 'pay', id: pay };
  const [, ref, change = '0'] = /^#kept=([A-Z]{3}-\d{1,7})(?:,(\d{1,10}))?$/.exec(hash) ?? [];
  return ref ? { at: 'kept', ref, changePaise: Number(change) } : null;
}
