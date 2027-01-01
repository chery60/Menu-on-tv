// Guests who order from their phones and the kitchen that cooks for them, through the café's own addresses.
import { createHash } from 'node:crypto';
import { kitchenTap, LINE, Stopped } from './stage.mjs';

export const PRICE = { 'Cold coffee': 120, 'Bun maska': 40, 'Bhel puri': 60, 'Vada pav': 45, 'Masala chai': 30 };
export const IDS = { 'Cold coffee': 'cold-coffee', 'Bun maska': 'bun-maska', 'Bhel puri': 'bhel', 'Vada pav': 'vada-pav', 'Masala chai': 'masala-chai' };

export const J = async (path, body) => {
  const reply = await fetch(LINE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', origin: LINE }, body: JSON.stringify(body) } : {});
  const json = await reply.json();
  if (!json.success) throw new Stopped(`${path.replace(/[\w-]{22,}/g, '…')} ${reply.status} ${JSON.stringify(json).slice(0, 200)}`);
  return json.data;
};
export const board = async () => (await Promise.all(['kitchen', 'drinks'].map((id) => J(`/api/kitchen/${id.padEnd(43, 'x')}/board`)))).flatMap((entry) => [...entry.tickets, ...(entry.awaitingPayment ?? [])]);
export const linkOf = (id) => createHash('sha256').update(id).digest('hex').slice(0, 22);
let secrets = 0;
/** `where`: 'rec' for takeaway, 't1' to 't12' for a table. */
export async function guestOrders(where, dishes, total = dishes.reduce((sum, [name, count]) => sum + PRICE[name] * count, 0)) {
  await board();
  const secret = `guest${(secrets += 1)}`.padEnd(42, 'q') + 'A';
  const { number } = await J(`/api/t/${linkOf(where)}/orders`, { secret, service: where === 'rec' ? 'takeaway' : 'dine-in', tableId: null, pickupName: '', lines: dishes.map(([name, quantity]) => ({ itemId: IDS[name], size: '', quantity, note: '' })), seenTotalPaise: total * 100 });
  return { secret, number, id: (await board()).find((ticket) => ticket.number === number)?.orderId };
}
export const linesOf = async (number) => (await board()).filter((ticket) => ticket.number === number).flatMap((ticket) => (ticket.lines ?? []).map((entry) => ({ ...entry, display: ticket.station === 'Drinks' ? 'drinks' : 'kitchen' })));
/** The kitchen taps this on every dish of an order. */
export async function each(number, type) {
  const lines = await linesOf(number);
  for (const display of ['kitchen', 'drinks']) {
    const lineIds = lines.filter((entry) => entry.display === display).map((entry) => entry.id);
    if (lineIds.length > 0) await kitchenTap({ type, lineIds }, display);
  }
}
