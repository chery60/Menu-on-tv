import type { BillDetails } from './bill';
import type { ActionState } from '@/app/studio/action-state';
import type { DoneBy } from './done-by';
import type { TableMove } from './move-table';
import type { KitchenMove, Order, OrderService, OrderSource, OrderState } from './schema';
import type { Upi } from './upi';

/**
 * What the owner app's Orders page reads and calls (MT-110). Types only.
 * `loadOrderingSetup(restaurant, now)` and `ordersTodayFor(access, now)` live in `src/features/orders/studio.ts`;
 * the actions live in `src/app/studio/orders/actions.ts` and have the shape of `OrderingActions`.
 */

export const DEVICE_KINDS = ['kitchen', 'kiosk'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];
export type OrderingMode = 'off' | 'on' | 'paused';

export const ORDERING_LIMITS = { tables: 100, tableName: 40, stations: 8, stationName: 24, devices: 12, counters: 12, deviceName: 40, prepMinutes: 120, startNumber: 9000, maxWaiting: 200 } as const;

/** Orders that may wait at once: the fewest an owner can set, and what a new restaurant starts with. */
export const MIN_WAITING = 5;
export const DEFAULT_WAITING = 60;

export interface SetupPlace {
  readonly id: string;
  readonly name: string;
  /** The address its QR opens. Only ever sent to this restaurant's own members. */
  readonly url: string;
  readonly qrSvg: string;
  readonly paused: boolean;
  /** Orders from here that nobody has started or paid for: what `cancelWaitingAction` would cancel. */
  readonly waiting: number;
}

export interface SetupStation {
  readonly id: string;
  readonly name: string;
  /** Empty for the first station, which also cooks every category nobody claimed. */
  readonly categoryIds: readonly string[];
  /** A kitchen display that shows it is on right now. */
  readonly covered: boolean;
}

export interface SetupCategory {
  readonly id: string;
  readonly name: string;
  readonly stationId: string;
  /** Null uses the default. */
  readonly prepMinutes: number | null;
}

export interface SetupDevice {
  readonly id: string;
  readonly kind: DeviceKind;
  readonly name: string;
  /** Null shows every station. Always null for a kiosk. */
  readonly stationIds: readonly string[] | null;
  readonly online: boolean;
  /** "Online", or "Offline, last seen 5 minutes ago". */
  readonly status: string;
}

export interface OrderingSetup {
  readonly mode: OrderingMode;
  readonly dineIn: boolean;
  readonly takeaway: boolean;
  readonly payFirst: boolean;
  readonly startNumber: number;
  /** Orders nobody has started that may wait before guests are asked to hold on. */
  readonly maxWaiting: number;
  readonly defaultPrepMinutes: number;
  /** The restaurant has at least one dish a guest could order. */
  readonly hasMenu: boolean;
  /** Off for 2 minutes means ordering has paused itself. */
  readonly kitchenOn: boolean;
  readonly reception: SetupPlace;
  readonly tables: readonly SetupPlace[];
  readonly stations: readonly SetupStation[];
  readonly categories: readonly SetupCategory[];
  readonly devices: readonly SetupDevice[];
  /** Checklist: a test order has reached Ready at least once. */
  readonly testOrderDone: boolean;
  readonly bill: BillDetails;
  readonly staffDiscounts: boolean;
  /** Null until an owner sets it. The setup form is for owners; the payment sheet needs it for staff too, for `upiLink`. */
  readonly upi: Upi | null;
  /** False: `saveUpiAction` only removes one, so the form says `UPI_LOCKED` instead of showing its fields. */
  readonly canSetUpi: boolean;
  /** "Tell guests how long it takes", on their page and on the TVs. */
  readonly tellWait: boolean;
}

export interface OrderRow {
  readonly orderId: string;
  readonly number: number;
  readonly source: OrderSource;
  readonly service: OrderService;
  readonly table: string | null;
  readonly tableId: string | null;
  readonly pickupName: string;
  readonly state: OrderState;
  readonly awaitingPayment: boolean;
  readonly paid: boolean;
  readonly refundDue: boolean;
  /** With `refundDue`: how much to give back. */
  readonly refundPaise?: number;
  readonly test: boolean;
  readonly reason: string | null;
  readonly placedAt: string;
  readonly totalPaise: number;
  /** Completed today. An older one would count as today's sale when it was completed again. */
  readonly canReopen: boolean;
  /** Taken without internet, or its paper was printed then: its reference on paper is like KTP-2. The rest is explained in `orderSchema`. */
  readonly offline?: Order['offline'];
  /** "2 × Masala dosa (Large)", with the note when there is one. */
  readonly dishes: readonly { readonly text: string; readonly note: string; readonly unavailable: boolean }[];
  /** Only for someone who may see it (`bills.who`). */
  readonly who?: OrderWho;
}

/** Who did what to an order (MT-118). What isn't there didn't happen; null: it did, and nobody recorded who. */
export interface OrderWho {
  /** For an order staff took at the counter. */
  readonly placedBy?: DoneBy | null;
  /** Set when someone had to say yes to it: it came from a shared counter that had been stopped. */
  readonly allowed?: DoneBy | null;
  readonly paidBy?: DoneBy | null;
  /** The last one who gave money back. The bill has each. */
  readonly refundedBy?: DoneBy | null;
  /** Cancelled, or closed by the clock. */
  readonly cancelledBy?: DoneBy | null;
  /** Dishes the kitchen ran out of, and those staff took off: "2 × Masala dosa (Large)". */
  readonly dishesOff: readonly { readonly text: string; readonly by: DoneBy | null }[];
}

export interface OrdersToday {
  /** Waiting for payment, waiting for the kitchen, being made and ready; oldest first. */
  readonly open: readonly OrderRow[];
  /** Completed, cancelled and closed; newest first. */
  readonly done: readonly OrderRow[];
  /** Completed orders only, never test orders. */
  readonly completedCount: number;
  /** Only for someone who may see what a day came to (`bills.totals`). */
  readonly completedPaise?: number;
  /** Orders nobody has started: what the owner's limit counts. */
  readonly waiting: number;
}

/** With `url`: the device's own page, to open on this device. Shown once. */
export interface DeviceActionState extends ActionState {
  readonly url?: string;
}

export interface OrderingActions {
  /** Makes the tables ("Table 1" to "Table n"), the reception QR and the Kitchen station, and turns ordering on. */
  turnOnOrderingAction(tableCount: number): Promise<ActionState>;
  /** Staff may only switch between on and paused; everything else here is for owners. */
  setOrderingModeAction(mode: OrderingMode): Promise<ActionState>;
  updateOrderingAction(changes: { dineIn?: boolean; takeaway?: boolean; payFirst?: boolean; startNumber?: number; maxWaiting?: number; tellWait?: boolean }): Promise<ActionState>;
  /** One name ("Terrace 2") or a range ("Tables 13 to 20"). */
  addTablesAction(typed: string): Promise<ActionState>;
  renameTableAction(tableId: string, name: string): Promise<ActionState>;
  removeTableAction(tableId: string): Promise<ActionState>;
  /** A new QR for a table or the reception; the old card stops working. */
  replaceLinkAction(placeId: string): Promise<ActionState>;
  /** Staff may do this too. */
  pausePlaceAction(placeId: string, paused: boolean): Promise<ActionState>;
  /** Cancels every order from a table or the reception that nobody has started or paid for, and says how many. Staff may do this too. */
  cancelWaitingAction(placeId: string): Promise<ActionState>;
  saveStationAction(station: { id: string | null; name: string; categoryIds: readonly string[] }): Promise<ActionState>;
  removeStationAction(stationId: string): Promise<ActionState>;
  setPrepMinutesAction(categoryId: string, minutes: number | null): Promise<ActionState>;
  /**
   * Makes a kitchen display or kiosk of the device the owner is holding, and gives its page to open at once.
   * `signOut` is the owner's choice for this browser. Without one, a kiosk signs out and a kitchen display doesn't.
   * `held` is the token of a display this browser already has: while it works, that one is given back instead of another.
   */
  useThisDeviceAction(device: { kind: DeviceKind; name: string; stationIds: readonly string[] | null; signOut?: boolean; held?: string }): Promise<DeviceActionState>;
  /** Pairs another device by the code it shows at /pair. */
  pairDeviceAction(device: { code: string; kind: DeviceKind; name: string; stationIds: readonly string[] | null }): Promise<ActionState>;
  updateDeviceAction(deviceId: string, changes: { name: string; stationIds: readonly string[] | null }): Promise<ActionState>;
  removeDeviceAction(deviceId: string): Promise<ActionState>;
  sendTestOrderAction(): Promise<ActionState>;
  /** The counter's moves on an order, for owners and staff. */
  moveOrderAction(move: KitchenMove): Promise<ActionState>;
  /**
   * Moves unpaid orders to another table, all or none, for owners and staff (MT-103). `message` says where they are now,
   * or why nothing moved. The tables to pick from are in `OrderingSetup`, and `unpaidTabs` has what each has to pay.
   */
  moveToTableAction(move: TableMove): Promise<ActionState>;
}
