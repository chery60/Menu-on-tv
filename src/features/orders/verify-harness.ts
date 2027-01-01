import { vi } from 'vitest';
import { GET as KIOSK_MENU } from '@/app/api/kiosk/[token]/menu/route';
import { POST as KIOSK_ORDER } from '@/app/api/kiosk/[token]/orders/route';
import { GET as BOARD } from '@/app/api/kitchen/[token]/board/route';
import { POST as MOVE } from '@/app/api/kitchen/[token]/moves/route';
import { POST as CANCEL } from '@/app/api/o/[secret]/cancel/route';
import { GET as STATUS } from '@/app/api/o/[secret]/route';
import { GET as MENU } from '@/app/api/t/[link]/menu/route';
import { POST as ORDER } from '@/app/api/t/[link]/orders/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { applyEdit } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import type { Menu } from '@/features/menu/schema';
import { generateToken } from '@/features/screens/tokens';
import type { BoardTicket, GuestMenu, GuestOrder, KitchenBoard, OrderRefusal } from './contract';
import { getOrderingRepository, mint } from './ordering-repository';
import { findKitchen, loadBoard, moveOrders } from './kitchen';
import { answer, KITCHEN_GONE } from './order-api';
import type { KitchenMove, MoneyMove, PlaceOrderInput } from './schema';
import { saveStation, setPrepMinutes, turnOn, type Ordering } from './settings';
import { dish } from './test-fixtures';

/** QA's restaurant for the ordering checks (MT-107), and what a guest's phone, a kiosk and a kitchen display send to it. */

/** 1:00 pm in Bengaluru on 29 December 2026: past breakfast. */
export const START = Date.parse('2026-12-29T07:30:00.000Z');
export const MINUTE = 60_000;

/** Moves only the date, so real I/O still runs. */
export const setClock = (time: number | string): void => void vi.setSystemTime(new Date(time));
export const pass = (minutes: number): void => setClock(Date.now() + minutes * MINUTE);

let caller = 0;
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });
/** Each request from its own address, unless a check is about one shared address. */
const from = (address?: string): string => address ?? `10.${(caller >> 16) & 255}.${(caller >> 8) & 255}.${(caller += 1) & 255}`;
export const get = (address?: string, signal?: AbortSignal): Request => new Request('http://localhost/api', { headers: { 'x-forwarded-for': from(address) }, signal });
export const post = (body: unknown, address?: string): Request => new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': from(address) }, body: JSON.stringify(body) });

export interface Reply<T> {
  readonly status: number;
  readonly data: T;
  readonly error: string;
  readonly refusal: OrderRefusal;
  /** The whole body and headers, to search. */
  readonly text: string;
}

async function read<T>(response: Response): Promise<Reply<T>> {
  const body = await response.text();
  const json = body ? (JSON.parse(body) as { data: T; error: string; refusal: OrderRefusal }) : ({} as { data: T; error: string; refusal: OrderRefusal });
  return { status: response.status, data: json.data, error: json.error, refusal: json.refusal, text: `${body}\n${JSON.stringify([...response.headers])}` };
}

export const menuAt = async (link: string, address?: string): Promise<Reply<GuestMenu>> => read(await MENU(get(address), params({ link })));
export const orderAt = async (link: string, body: unknown, address?: string): Promise<Reply<{ number: number }>> => read(await ORDER(post(body, address), params({ link })));
export const kioskMenu = async (token: string): Promise<Reply<GuestMenu>> => read(await KIOSK_MENU(get(), params({ token })));
export const kioskOrder = async (token: string, body: unknown): Promise<Reply<{ number: number }>> => read(await KIOSK_ORDER(post(body), params({ token })));
export const statusOf = async (secret: string): Promise<Reply<GuestOrder>> => read(await STATUS(get(), params({ secret })));
export const cancelOf = async (secret: string): Promise<Reply<GuestOrder>> => read(await CANCEL(post({}), params({ secret })));
/** What a display does every time it loads: it also says the display is on. */
export const boardOf = async (token: string): Promise<Reply<KitchenBoard>> => read(await BOARD(get(), params({ token })));
/** A money tap in cash, unless the check says how. */
export type Tap = KitchenMove | (Pick<MoneyMove, 'type' | 'orderId' | 'amountPaise'> & Partial<Pick<MoneyMove, 'method' | 'key'>>);
const inFull = (move: Tap): object => (move.type === 'paid' || move.type === 'refunded' ? { method: 'cash', key: generateToken(), ...move } : move);
export const tap = async (token: string, move: Tap): Promise<Reply<KitchenBoard>> => (move.type === 'refunded' ? refund(token, move) : read(await MOVE(post(inFull(move)), params({ token }))));
/** Staff give refunds from the owner app; a display's link can't. Answered like a tap. */
const refund = async (token: string, move: Tap): Promise<Reply<KitchenBoard>> =>
  read(
    await answer('orders.move_failed', KITCHEN_GONE, async () => {
      const kitchen = await findKitchen(token);
      if (!kitchen) return null;
      await moveOrders(kitchen.restaurant, inFull(move) as KitchenMove, true, new Date(), { kind: 'person', id: 'u1', name: null });
      return loadBoard(kitchen, new Date());
    }),
  );

export const linesOf = (ticket: BoardTicket): string[] => ticket.lines.map((line) => line.id);
export function ticketOf(board: KitchenBoard, number: number, station?: string): BoardTicket {
  const found = board.tickets.find((ticket) => ticket.number === number && (station === undefined || ticket.station === station));
  if (!found) throw new Error(`No ticket for order ${number}${station ? ` at ${station}` : ''}. On the board: ${board.tickets.map((ticket) => `${ticket.number} ${ticket.station}`).join(', ') || 'nothing'}.`);
  return found;
}

type Lines = PlaceOrderInput['lines'];
export const PRICES: Readonly<Record<string, number>> = { dosa: 12_000, idli: 6_000, 'thali Half': 9_000, 'thali Full': 15_000, biryani: 25_000, naan: 4_000, kebab: 22_000, chai: 3_000, lassi: 7_000, poha: 5_000 };

/** "2 dosa", "thali Full" or "dosa: less spicy", as cart lines. */
export function dishes(...wanted: readonly string[]): Lines {
  return wanted.map((text) => {
    const [, quantity, itemId, size, note] = /^(?:(\d+) )?([\w-]+)(?: (Half|Full))?(?:: (.*))?$/.exec(text) ?? [];
    return { itemId, size: size ?? '', quantity: Number(quantity ?? 1), note: note ?? '' };
  });
}
const totalOf = (lines: Lines): number => lines.reduce((sum, line) => sum + (PRICES[`${line.itemId}${line.size ? ` ${line.size}` : ''}`] ?? 0) * line.quantity, 0);

export function cart(lines: Lines, change: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return { secret: generateToken(), service: 'dine-in', tableId: null, pickupName: '', lines, seenTotalPaise: totalOf(lines), ...change };
}

/** Breakfast is served 7 to 11 am. */
const breakfast = { from: 7 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] };
const priced = (id: string, change: Parameters<typeof dish>[1] = {}) => dish(id, { prices: [{ label: '', paise: PRICES[id] ?? 1_000 }], ...change });
const category = (id: string, name: string, items: Menu['categories'][number]['items'], change: object = {}) => ({ id, name, nameHi: '', items, ...change }) as Menu['categories'][number];

const menu = (): Menu => ({
  updatedAt: new Date().toISOString(),
  categories: [
    category('mains', 'Mains', [priced('dosa', { name: 'Masala dosa' }), priced('idli', { name: 'Idli' }), dish('thali', { name: 'Thali', prices: [{ label: 'Half', paise: PRICES['thali Half'] }, { label: 'Full', paise: PRICES['thali Full'] }] }), priced('chefs-secret', { name: 'Chefs secret', hidden: true })]),
    category('rice', 'Rice', [priced('biryani', { name: 'Biryani' })]),
    category('tandoor', 'Tandoor', [priced('naan', { name: 'Naan' }), priced('kebab', { name: 'Kebab' })]),
    category('drinks', 'Drinks', [priced('chai', { name: 'Chai' }), priced('lassi', { name: 'Lassi' })]),
    category('breakfast', 'Breakfast', [priced('poha', { name: 'Poha' })], { daypart: breakfast }),
  ],
});

export interface Cafe {
  readonly id: string;
  readonly restaurant: Restaurant;
  readonly phone: string;
  /** The owner's session. */
  readonly token: string;
  readonly tables: Ordering['tables'];
  readonly reception: string;
  /** A display that shows everything. */
  readonly kitchen: string;
  readonly kiosk: string;
}

let phones = 9_800_000_000;

/** Whose session it is, as a device says who made a sale. */
export const userOf = async (token: string | null): Promise<string | undefined> => (token ? (await getAccountsRepository().access(token, new Date()))?.user.id : undefined);

/** A restaurant that takes orders at 12 tables, the reception and a kiosk, with its kitchen display on. */
export async function openCafe(change: (ordering: Ordering) => Ordering = (ordering) => ordering): Promise<Cafe> {
  const now = new Date();
  const phone = `+91${(phones += 1)}`;
  const accounts = getAccountsRepository();
  const started = await accounts.startSignIn({ channel: 'phone', value: phone }, now);
  if (started.status !== 'sent') throw new Error('expected a code');
  const verified = await accounts.verifySignIn(started.challengeId, started.code, now);
  if (verified.status !== 'signed-in') throw new Error('expected to sign in');
  const restaurant = await accounts.createRestaurant(verified.userId, { name: 'Chai Point', city: 'Indiranagar', tagline: '' }, now);
  await getMenusRepository().update(restaurant.id, menu, now);
  const settings = await getOrderingRepository().update(restaurant.id, (current) => change(turnOn(current, 12, mint)));
  const kitchen = await addDisplay(restaurant.id, null);
  const kiosk = await getOrderingRepository().addDevice(restaurant.id, { kind: 'kiosk', name: 'Counter kiosk', stationIds: null }, now);
  await boardOf(kitchen);
  return { id: restaurant.id, restaurant, phone, token: verified.token, tables: settings.tables, reception: settings.reception.link, kitchen, kiosk };
}

/** A new kitchen display for these stations by name, or for all of them. */
export async function addDisplay(restaurantId: string, stations: readonly string[] | null): Promise<string> {
  const repository = getOrderingRepository();
  const known = (await repository.get(restaurantId)).stations;
  const stationIds = stations && known.filter((station) => stations.includes(station.name)).map((station) => station.id);
  return repository.addDevice(restaurantId, { kind: 'kitchen', name: stations?.join(' and ') ?? 'Pass', stationIds }, new Date());
}

/** Adds a Grill for the tandoor and a Drinks station. Rice takes 25 minutes, drinks 4 and the rest the usual 8. */
export function withStations(ordering: Ordering): Ordering {
  const grill = saveStation(ordering, { id: null, name: 'Grill', categoryIds: ['tandoor'] }, mint);
  return withTimes(saveStation(grill, { id: null, name: 'Drinks', categoryIds: ['drinks'] }, mint));
}
export const withTimes = (ordering: Ordering): Ordering => setPrepMinutes(setPrepMinutes(ordering, 'rice', 25), 'drinks', 4);

export const changeOrdering = (cafe: Pick<Cafe, 'id'>, change: Partial<Ordering> | ((ordering: Ordering) => Ordering)): Promise<Ordering> => getOrderingRepository().update(cafe.id, (ordering) => (typeof change === 'function' ? change(ordering) : { ...ordering, ...change }));

/** An owner's change on the Menu page. */
export const editMenu = (cafe: Pick<Cafe, 'id'>, change: (menu: Menu) => Menu): Promise<Menu> => getMenusRepository().update(cafe.id, change, new Date());
export const sellOut = (cafe: Pick<Cafe, 'id'>, itemId: string, today = '2026-12-29'): Promise<Menu> => editMenu(cafe, (current) => applyEdit(current, { type: 'set-sold-out', itemId, soldOut: true }, { today, now: new Date(), newId: () => 'unused' }));
export const setPrice = (cafe: Pick<Cafe, 'id'>, itemId: string, paise: number): Promise<Menu> =>
  editMenu(cafe, (current) => ({ ...current, categories: current.categories.map((entry) => ({ ...entry, items: entry.items.map((item) => (item.id === itemId ? { ...item, prices: [{ label: '', paise }] } : item)) })) }));

/** Places an order that must be taken, and gives back what the guest and the kitchen know it by. */
export async function placed(link: string, input: PlaceOrderInput): Promise<{ readonly secret: string; readonly number: number }> {
  const reply = await orderAt(link, input);
  if (reply.status !== 201) throw new Error(`The order was refused: ${reply.text}`);
  return { secret: input.secret, number: reply.data.number };
}
