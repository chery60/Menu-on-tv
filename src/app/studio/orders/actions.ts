'use server';

import { z } from 'zod';
import { may, MOVE_NEEDS, refusalOf } from '@/features/accounts/permissions';
import { anyoneCanSignIn } from '@/features/accounts/send-code';
import { revokeSession, sessionHash, type RestaurantAccess } from '@/features/accounts/session';
import { getMenusRepository } from '@/features/menu/repository';
import { MENU_LIMITS } from '@/features/menu/schema';
import { billDetailsSchema, type BillDetails } from '@/features/orders/bill';
import { billFor, takePayment } from '@/features/orders/billing';
import type { BillSlipState, PaymentState } from '@/features/orders/billing-contract';
import { personOf } from '@/features/orders/done-by';
import { billSlip } from '@/features/orders/print/slip';
import { changeCounterOrder, placeCounterOrder, wasPlaced } from '@/features/orders/counter';
import { orderChangeSchema, type CounterState, type OrderChange } from '@/features/orders/counter-contract';
import { cancelWaiting, moveOrders } from '@/features/orders/kitchen';
import { OrderingError } from '@/features/orders/lifecycle';
import { moveToTable, tableMoveSchema, type TableMove } from '@/features/orders/move-table';
import { getOrderingRepository, mint } from '@/features/orders/ordering-repository';
import { kitchenMoveSchema, placeOrderSchema, type KitchenMove, type Order, type PlaceOrderInput } from '@/features/orders/schema';
import { payRequestSchema, type PayRequest } from '@/features/orders/settle';
import { addTypedTables, checkDeviceRoom, GONE, pausePlace, readStations, removeDevice, removeStation, removeTable, renameTable, replaceLink, saveStation, setMode, setPrepMinutes, turnOn, updateDevice, type Ordering } from '@/features/orders/settings';
import { UPI_LOCKED, upiSchema, type Upi } from '@/features/orders/upi';
import { DEVICE_KINDS, MIN_WAITING, ORDERING_LIMITS, type DeviceActionState, type DeviceKind, type OrderingMode } from '@/features/orders/setup-contract';
import { sendTestOrder } from '@/features/orders/studio';
import { getScreensRepository, type ClaimResult } from '@/features/screens/repository';
import { isPairingCode } from '@/features/screens/tokens';
import { requestOrigin } from '@/lib/origin';
import type { ActionState } from '../action-state';
import { failed, guarded } from '../guard';

/** Ordering's changes (MT-110). The types say what a page sends; a browser can send anything, so each action reads its own input. */

const id = z.string().min(1).max(64);
const minutesMessage = `Use 1 to ${ORDERING_LIMITS.prepMinutes} minutes.`;
const waitingMessage = `Use ${MIN_WAITING} to ${ORDERING_LIMITS.maxWaiting} orders.`;
const tableCountSchema = z.number().int().min(0).max(ORDERING_LIMITS.tables, { error: `You can have up to ${ORDERING_LIMITS.tables} tables.` });
const optionsSchema = z.object({
  dineIn: z.boolean().optional(),
  takeaway: z.boolean().optional(),
  payFirst: z.boolean().optional(),
  tellWait: z.boolean().optional(),
  startNumber: z.number({ error: 'Use a whole number.' }).int({ error: 'Use a whole number.' }).min(1, { error: 'Start from 1 or more.' }).max(ORDERING_LIMITS.startNumber, { error: `Start from ${ORDERING_LIMITS.startNumber} or less.` }).optional(),
  maxWaiting: z.number({ error: 'Use a whole number.' }).int({ error: 'Use a whole number.' }).min(MIN_WAITING, { error: waitingMessage }).max(ORDERING_LIMITS.maxWaiting, { error: waitingMessage }).optional(),
});
const stationSchema = z.object({
  id: id.nullable(),
  name: z.string().trim().min(1, { error: 'Give the station a name, like “Grill”.' }).max(ORDERING_LIMITS.stationName, { error: `Keep the name to ${ORDERING_LIMITS.stationName} characters.` }),
  categoryIds: z.array(id).max(MENU_LIMITS.categories),
});
const deviceChangesSchema = z.object({
  name: z.string().trim().min(1, { error: 'Give the device a name, like “Kitchen tablet”.' }).max(ORDERING_LIMITS.deviceName, { error: `Keep the name to ${ORDERING_LIMITS.deviceName} characters.` }),
  stationIds: z.array(id).max(ORDERING_LIMITS.stations).nullable(),
});
const deviceSchema = deviceChangesSchema.extend({ kind: z.enum(DEVICE_KINDS) });

const problem = (error: z.ZodError): ActionState => failed(error.issues[0]?.message ?? 'Check it and try again.');
const done = (message: string): ActionState => ({ status: 'ok', message });

/** Reads the input, changes the owner's own ordering settings and says so. */
function changeSetup<T>(event: string, schema: z.ZodType<T>, input: unknown, change: (ordering: Ordering, input: T) => Ordering, message: string): Promise<ActionState> {
  return guarded('orders.set-up', event, async ({ restaurant }) => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) return problem(parsed.error);
    await getOrderingRepository().update(restaurant.id, (ordering) => change(ordering, parsed.data));
    return done(message);
  });
}

export async function turnOnOrderingAction(tableCount: number): Promise<ActionState> {
  return changeSetup('orders.turn_on_failed', tableCountSchema, tableCount, (ordering, count) => turnOn(ordering, count, mint), 'Ordering is on. Print your cards and open a kitchen display.');
}

const MODE_MESSAGES: Readonly<Record<OrderingMode, string>> = {
  on: 'Ordering is on.',
  paused: 'Ordering is paused. Guests are asked to order at the counter.',
  off: 'Ordering is off. Your QR codes still show the menu.',
};

export async function setOrderingModeAction(mode: OrderingMode): Promise<ActionState> {
  return guarded('orders.pause', 'orders.mode_failed', async ({ restaurant, role }) => {
    const parsed = z.enum(['off', 'on', 'paused']).safeParse(mode);
    if (!parsed.success) return problem(parsed.error);
    let allowed = true;
    await getOrderingRepository().update(restaurant.id, (ordering) => {
      const changed = setMode(ordering, parsed.data, may(role, 'orders.set-up'));
      allowed = changed !== null;
      return changed ?? ordering;
    });
    return allowed ? done(MODE_MESSAGES[parsed.data]) : failed(refusalOf('orders.set-up'));
  });
}

export async function updateOrderingAction(changes: { dineIn?: boolean; takeaway?: boolean; payFirst?: boolean; startNumber?: number; maxWaiting?: number; tellWait?: boolean }): Promise<ActionState> {
  return changeSetup('orders.options_failed', optionsSchema, changes, (ordering, options) => ({ ...ordering, ...options }), 'Saved.');
}

export async function addTablesAction(typed: string): Promise<ActionState> {
  return changeSetup('orders.add_tables_failed', z.string().max(200), typed, (ordering, text) => addTypedTables(ordering, text, mint), 'Added. Print the new cards.');
}

export async function renameTableAction(tableId: string, name: string): Promise<ActionState> {
  return changeSetup('orders.rename_table_failed', z.object({ tableId: id, name: z.string().max(200) }), { tableId, name }, (ordering, input) => renameTable(ordering, input.tableId, input.name), 'Renamed. Print its card again.');
}

export async function removeTableAction(tableId: string): Promise<ActionState> {
  return changeSetup('orders.remove_table_failed', id, tableId, removeTable, 'Removed. Its card no longer works.');
}

export async function replaceLinkAction(placeId: string): Promise<ActionState> {
  return changeSetup('orders.replace_link_failed', id, placeId, (ordering, place) => replaceLink(ordering, place, mint), 'New QR code made. The old card stopped working, so print this one.');
}

export async function pausePlaceAction(placeId: string, paused: boolean): Promise<ActionState> {
  return guarded('orders.pause', 'orders.pause_place_failed', async ({ restaurant }) => {
    const parsed = z.object({ placeId: id, paused: z.boolean() }).safeParse({ placeId, paused });
    if (!parsed.success) return problem(parsed.error);
    await getOrderingRepository().update(restaurant.id, (ordering) => pausePlace(ordering, parsed.data.placeId, parsed.data.paused));
    return done(parsed.data.paused ? 'Paused. Its QR code still shows the menu.' : 'Taking orders again.');
  });
}

export async function cancelWaitingAction(placeId: string): Promise<ActionState> {
  return guarded('orders.cancel', 'orders.cancel_waiting_failed', async ({ restaurant, ...access }) => {
    const parsed = id.safeParse(placeId);
    if (!parsed.success) return problem(parsed.error);
    const count = await cancelWaiting(restaurant, parsed.data, new Date(), personOf(access));
    return done(count === 0 ? 'No orders were waiting.' : `Cancelled ${count} ${count === 1 ? 'order' : 'orders'}.`);
  });
}

export async function saveStationAction(station: { id: string | null; name: string; categoryIds: readonly string[] }): Promise<ActionState> {
  return changeSetup('orders.save_station_failed', stationSchema, station, (ordering, input) => saveStation(ordering, input, mint), 'Station saved.');
}

export async function removeStationAction(stationId: string): Promise<ActionState> {
  return changeSetup('orders.remove_station_failed', id, stationId, removeStation, 'Station removed. The first station cooks its dishes now.');
}

export async function setPrepMinutesAction(categoryId: string, minutes: number | null): Promise<ActionState> {
  return guarded('orders.set-up', 'orders.prep_minutes_failed', async ({ restaurant }) => {
    const parsed = z.object({ categoryId: id, minutes: z.number({ error: minutesMessage }).int({ error: minutesMessage }).min(1, { error: minutesMessage }).max(ORDERING_LIMITS.prepMinutes, { error: minutesMessage }).nullable() }).safeParse({ categoryId, minutes });
    if (!parsed.success) return problem(parsed.error);
    const menu = await getMenusRepository().get(restaurant.id, new Date());
    if (!menu.categories.some((category) => category.id === parsed.data.categoryId)) return failed(GONE);
    await getOrderingRepository().update(restaurant.id, (ordering) => setPrepMinutes(ordering, parsed.data.categoryId, parsed.data.minutes));
    return done('Cooking time saved.');
  });
}

const DEVICE_PATHS: Readonly<Record<DeviceKind, string>> = { kitchen: '/k/', kiosk: '/kiosk/' };

export async function useThisDeviceAction(device: { kind: DeviceKind; name: string; stationIds: readonly string[] | null; signOut?: boolean; held?: string }): Promise<DeviceActionState> {
  const run = async ({ restaurant }: RestaurantAccess): Promise<DeviceActionState> => {
    const parsed = deviceSchema.extend({ signOut: z.boolean().optional(), held: z.string().max(64).optional() }).safeParse(device);
    if (!parsed.success) return problem(parsed.error);
    const { signOut, held, ...input } = parsed.data;
    const devices = getOrderingRepository();
    const known = held ? await devices.findDevice(input.kind, held) : null;
    // Only the key this browser sent ever goes back to it: we keep no other, just hashes.
    const token = held && known?.restaurantId === restaurant.id ? held : await devices.addDevice(restaurant.id, input, new Date());
    // The owner chooses. Guests hold a kiosk, so without a choice it signs out.
    if (signOut ?? input.kind === 'kiosk') await revokeSession();
    return { status: 'ok', url: `${await requestOrigin()}${DEVICE_PATHS[input.kind]}${token}` };
  };
  // The page opens the device's own next. Refreshing it first would send a signed-out owner to sign-in instead.
  return guarded('orders.set-up', 'orders.use_device_failed', run, { leaving: true });
}

const CLAIM_MESSAGES: Readonly<Record<ClaimResult, ActionState>> = {
  claimed: done('Connected. It opens in a few seconds.'),
  unknown: failed('No screen is showing that code. Check the code and try again.'),
  expired: failed('That code has expired. The screen will show a new one; enter that instead.'),
  'already-claimed': failed('That screen is already connected.'),
  'no-screen': failed('Check it and try again.'),
  'too-many-links': failed('Check it and try again.'),
};

export async function pairDeviceAction(device: { code: string; kind: DeviceKind; name: string; stationIds: readonly string[] | null }): Promise<ActionState> {
  return guarded('orders.set-up', 'orders.pair_device_failed', async ({ restaurant }) => {
    const parsed = deviceSchema.extend({ code: z.string().max(20) }).safeParse(device);
    if (!parsed.success) return problem(parsed.error);
    const code = parsed.data.code.toUpperCase().replace(/[\s-]/g, '');
    if (!isPairingCode(code)) return failed('Enter the 6-character code shown on the screen.');
    const { kind, name } = parsed.data;
    const ordering = await getOrderingRepository().get(restaurant.id);
    // Checked again when the screen collects; saying it now lets the owner fix it.
    checkDeviceRoom(ordering);
    const stationIds = readStations(ordering, parsed.data);
    return CLAIM_MESSAGES[await getScreensRepository().claimPairingForDevice(code, { restaurantId: restaurant.id, kind, name, stationIds, claimedBy: await sessionHash() }, new Date())];
  });
}

export async function updateDeviceAction(deviceId: string, changes: { name: string; stationIds: readonly string[] | null }): Promise<ActionState> {
  return changeSetup('orders.update_device_failed', z.object({ deviceId: id, changes: deviceChangesSchema }), { deviceId, changes }, (ordering, input) => updateDevice(ordering, input.deviceId, input.changes), 'Saved.');
}

export async function removeDeviceAction(deviceId: string): Promise<ActionState> {
  return changeSetup('orders.remove_device_failed', id, deviceId, removeDevice, 'Removed. Its link no longer works.');
}

export async function sendTestOrderAction(): Promise<ActionState> {
  const run = async ({ restaurant }: RestaurantAccess): Promise<ActionState> => {
    await sendTestOrder(restaurant, new Date());
    return done('Test order sent. Look at your kitchen display, then tap Start and Done.');
  };
  return guarded('orders.set-up', 'orders.test_order_failed', run, { changesNothing: true });
}

export async function moveOrderAction(move: KitchenMove): Promise<ActionState> {
  const parsed = kitchenMoveSchema.safeParse(move);
  // Someone signed out hears that first, whatever they sent.
  return guarded(parsed.success ? MOVE_NEEDS[parsed.data.type] : 'orders.see', 'orders.move_failed', async ({ restaurant, role, ...access }) => {
    if (!parsed.success) return failed('That didn’t work. Reload the page and try again.');
    await moveOrders(restaurant, parsed.data, may(role, 'orders.cancel-paid'), new Date(), personOf(access));
    return { status: 'ok' };
  });
}

export async function moveToTableAction(move: TableMove): Promise<ActionState> {
  return guarded('orders.take', 'orders.move_table_failed', async ({ restaurant }) => {
    const parsed = tableMoveSchema.safeParse(move);
    return parsed.success ? done(await moveToTable(restaurant, parsed.data, new Date())) : problem(parsed.error);
  });
}

const sentOrder = ({ id: orderId, number, totalPaise, table }: Order, madeAt: string, now: Date): CounterState => ({ status: 'ok', sent: { orderId, number, totalPaise, table: table?.name ?? null, again: madeAt !== now.toISOString() } });

export async function placeCounterOrderAction(order: PlaceOrderInput): Promise<CounterState> {
  return guarded('orders.take', 'orders.counter_failed', async ({ restaurant, ...access }): Promise<CounterState> => {
    const parsed = placeOrderSchema.safeParse(order);
    const now = new Date();
    if (!parsed.success) return { ...problem(parsed.error), ...((await wasPlaced(restaurant, order, now)) ? {} : { notPlaced: true }) };
    try {
      const placed = await placeCounterOrder(restaurant, parsed.data, now, personOf(access));
      return sentOrder(placed, placed.placedAt, now);
    } catch (error) {
      // It looks for the order before anything else, so any other refusal says there is none.
      if (!(error instanceof OrderingError)) throw error;
      const { message, refusal } = error;
      return { ...failed(message), ...(refusal?.kind === 'other-dishes' ? { exists: { orderId: refusal.orderId, number: refusal.orderNumber } } : { notPlaced: true }) };
    }
  });
}

export async function changeOrderAction(change: OrderChange): Promise<CounterState> {
  return guarded('orders.take', 'orders.change_failed', async ({ restaurant, ...access }): Promise<CounterState> => {
    const parsed = orderChangeSchema.safeParse(change);
    if (!parsed.success) return problem(parsed.error);
    const now = new Date();
    const changed = await changeCounterOrder(restaurant, parsed.data, now, personOf(access));
    return sentOrder(changed, changed.updatedAt, now);
  });
}

export async function takePaymentAction(request: PayRequest): Promise<PaymentState> {
  return guarded('bills.take-payment', 'bills.payment_failed', async ({ restaurant, role, ...access }): Promise<PaymentState> => {
    const parsed = payRequestSchema.safeParse(request);
    if (!parsed.success) return problem(parsed.error);
    const { id: billId, number, totalPaise } = await takePayment(restaurant, parsed.data, may(role, 'bills.discount'), new Date(), personOf(access));
    return { status: 'ok', bill: { billId, number, totalPaise } };
  });
}

export async function billSlipAction(billId: string): Promise<BillSlipState> {
  return guarded('bills.take-payment', 'bills.slip_failed', async (access): Promise<BillSlipState> => {
    const parsed = z.string().min(1).max(64).safeParse(billId);
    const found = parsed.success ? await billFor(access, parsed.data, new Date()) : null;
    if (!found) return { status: 'error', message: 'That bill isn’t here.' };
    return { status: 'ok', slip: billSlip(found) };
  });
}

export async function saveBillDetailsAction(details: BillDetails): Promise<ActionState> {
  return changeSetup('bills.details_failed', billDetailsSchema, details, (ordering, bill) => ({ ...ordering, bill: { ...ordering.bill, ...bill } }), 'Saved. It shows on new bills.');
}

export async function setStaffDiscountsAction(allowed: boolean): Promise<ActionState> {
  return changeSetup('bills.staff_discounts_failed', z.boolean(), allowed, (ordering, staffDiscounts) => ({ ...ordering, staffDiscounts }), 'Saved.');
}

export async function saveUpiAction(upi: Upi | null): Promise<ActionState> {
  if (upi !== null && anyoneCanSignIn()) return guarded('orders.set-up', 'orders.upi_failed', async () => failed(UPI_LOCKED));
  return changeSetup('orders.upi_failed', upiSchema.nullable(), upi, (ordering, saved) => ({ ...ordering, upi: saved && { ...ordering.upi, ...saved } }), upi === null ? 'Removed. Guests pay at the counter.' : 'Saved. Scan the QR code to check whose account it is.');
}
