import 'server-only';
import { formatPerson } from '@/features/accounts/identifier';
import { getAccountsRepository } from '@/features/accounts/repository';
import { dishText } from './components/order-name';
import type { DoneBy } from './done-by';
import { sameDishTogether } from './same-dish';
import type { Order } from './schema';
import type { OrderWho } from './setup-contract';

/** Who did what, ready to show an owner (MT-118). */

/** Null: not recorded. */
export type ShowWho = (by: DoneBy | undefined) => DoneBy | null;

/** Someone who had no name yet shows as People shows them now, and without one once they have left. A name from that day stays. */
export async function readWho(restaurantId: string): Promise<ShowWho> {
  const { members } = await getAccountsRepository().team(restaurantId);
  const named = <P extends { readonly id: string; readonly name: string | null }>(person: P): P => {
    if (person.name !== null) return person;
    const member = members.find(({ userId }) => userId === person.id);
    return { ...person, name: member ? formatPerson(member) : null };
  };
  return (by) => (by?.kind === 'person' ? { ...named(by), ...(by.sentBy ? { sentBy: named(by.sentBy) } : {}), ...(by.noted ? { noted: named(by.noted) } : {}) } : (by ?? null));
}

function dishesOff({ lines, takenOff = [] }: Order, show: ShowWho): OrderWho['dishesOff'] {
  // A deal can split one dish into two lines, and the kitchen ran out of both.
  const ranOut = sameDishTogether(lines.filter((line) => line.state === 'unavailable').map((line) => ({ ...line, note: '' })));
  return [...ranOut.map((line) => ({ text: dishText(line), by: show(line.offBy) })), ...takenOff.map((dish) => ({ text: dishText(dish), by: show(dish.by) }))];
}

export function whoOf(order: Order, show: ShowWho): OrderWho {
  const { source, placedBy, paidAt, payment, refundedAt, refundedBy, state, cancelledBy, allowedBy } = order;
  return {
    ...(source === 'counter' ? { placedBy: show(placedBy) } : {}),
    ...(allowedBy ? { allowed: show(allowedBy) } : {}),
    ...(paidAt ? { paidBy: show(payment?.by) } : {}),
    ...(refundedAt ? { refundedBy: show(refundedBy) } : {}),
    ...(state === 'cancelled' ? { cancelledBy: show(cancelledBy) } : {}),
    // Only the clock closes one.
    ...(state === 'closed' ? { cancelledBy: { kind: 'clock' } } : {}),
    dishesOff: dishesOff(order, show),
  };
}
