import type { Allergen } from '@/features/menu/schema';
import type { Badge } from '@/features/screen/types';
import type { Deal } from './deals';
import type { LineState, OrderService, OrderSource, OrderState } from './schema';
import type { TicketReason } from './sequence';

/**
 * What the ordering routes answer (MT-107), inside the usual `{ success, data, error }` envelope. Types only, so the
 * guest's phone, the kitchen display and the kiosk share one contract with the server.
 *
 *   GET  /api/t/<link>/menu            GuestMenu (ETag; poll every 30 s)
 *   POST /api/t/<link>/orders          PlaceOrderInput → PlacedOrder, or OrderRefusal in `refusal` with 409
 *   GET  /api/o/<secret>               GuestOrder
 *   POST /api/o/<secret>/cancel        GuestOrder (only while nothing has started)
 *   GET  /api/o/<secret>/events        server-sent "version" and "revoked", for openLiveStream
 *   POST /api/o/<secret>/notify        a PushSubscription's JSON; DELETE stops it
 *   GET  /api/kiosk/<token>/menu       GuestMenu
 *   POST /api/kiosk/<token>/orders     as for a link; service is always takeaway
 *   GET  /api/kitchen/<token>/board    KitchenBoard (also says the display is on)
 *   GET  /api/kitchen/<token>/events   server-sent "version" and "revoked"
 *   POST /api/kitchen/<token>/moves    KitchenMove → KitchenBoard
 */

export interface GuestPrice {
  /** Empty when the dish has one price. */
  readonly size: string;
  readonly paise: number;
}

export interface GuestDish {
  readonly id: string;
  readonly name: string;
  readonly nameHi: string;
  readonly description: string;
  readonly prices: readonly GuestPrice[];
  readonly diet: 'veg' | 'nonveg';
  readonly badges: readonly Badge[];
  readonly photo: string | null;
  readonly emoji: string;
  readonly soldOut: boolean;
  /** Only while the restaurant shows them (MT-29). */
  readonly kcal: number | null;
  readonly serving: string;
  readonly allergens: readonly Allergen[];
}

export interface GuestCategory {
  readonly id: string;
  readonly name: string;
  readonly nameHi: string;
  readonly dishes: readonly GuestDish[];
}

export interface GuestTable {
  readonly id: string;
  readonly name: string;
}

export interface GuestMenu {
  readonly restaurant: string;
  readonly source: OrderSource;
  /** Set for a table's own QR. */
  readonly table: GuestTable | null;
  /** The tables a reception guest can pick from; empty for tables and kiosks. Never carries links. */
  readonly tables: readonly GuestTable[];
  /** What this guest may choose; one entry means don't ask. */
  readonly services: readonly OrderService[];
  /** `ahead`: about how many orders the kitchen has, once there are enough to be worth saying. */
  readonly ordering: { readonly open: true; readonly ahead?: number } | { readonly open: false; readonly message: string };
  readonly payFirst: boolean;
  readonly specialId: string | null;
  readonly fssai: boolean;
  readonly categories: readonly GuestCategory[];
  /** Combo and happy-hour prices on the TV now, which the cart charges too. */
  readonly deals: readonly Deal[];
  readonly businessDay: string;
}

export interface PlacedOrder {
  readonly number: number;
}

/** Why an order was refused, so the cart can point at the line. `message` is ready to show. */
export interface OrderRefusal {
  readonly kind: 'closed' | 'busy' | 'dish' | 'total' | 'table';
  readonly message: string;
  readonly itemId?: string;
  /** With `total`: what the order costs now. */
  readonly totalPaise?: number;
}

export interface GuestOrderLine {
  readonly name: string;
  readonly nameHi: string;
  readonly size: string;
  readonly quantity: number;
  readonly paise: number;
  readonly note: string;
  readonly state: LineState;
  /** The promo whose price this is. */
  readonly deal?: string;
}

export interface GuestUpi {
  readonly id: string;
  /** To copy: rupees and nothing else, like "340.00". */
  readonly amount: string;
  /** Opens the guest's UPI app with the amount filled in. Many iPhones don't open it, so the ID and the amount stay beside it. */
  readonly link: string;
}

export interface GuestOrder {
  readonly version: string;
  readonly restaurant: string;
  readonly number: number;
  readonly service: OrderService;
  readonly table: string | null;
  /** Staff moved it to `table` from the one it was placed at (MT-103). */
  readonly moved?: true;
  readonly pickupName: string;
  readonly state: OrderState;
  readonly awaitingPayment: boolean;
  readonly paid: boolean;
  /** Paid, then cancelled or a dish ran out, and not refunded yet. */
  readonly refundDue: boolean;
  readonly reason: string | null;
  readonly lines: readonly GuestOrderLine[];
  readonly totalPaise: number;
  /** Orders in the kitchen's queue before this one; null once it is started. */
  readonly ahead: number | null;
  readonly canCancel: boolean;
  readonly placedAt: string;
  readonly readyAt: string | null;
  /** The web push public key, or null when push isn't set up: then only the open page rings. */
  readonly pushKey: string | null;
  /** Paying by UPI (MT-93). Only on an order that can be paid now; we never know whether the guest did. */
  readonly upi?: GuestUpi;
  /**
   * About when it will be ready, while the kitchen has it, from how long orders really take (MT-41). Past that time: "Taking
   * a little longer than usual." Null when we can't say yet; not set when there is nothing to say.
   */
  readonly readyAround?: string | null;
}

export interface BoardLine {
  readonly id: string;
  readonly itemId: string;
  readonly name: string;
  readonly nameHi: string;
  readonly size: string;
  readonly diet: 'veg' | 'nonveg';
  readonly quantity: number;
  readonly note: string;
  readonly state: LineState;
  readonly startedAt: string | null;
}

/** One order's dishes at one station: what a cook works on. */
export interface BoardTicket {
  /** `<order id>:<station id>` */
  readonly id: string;
  readonly orderId: string;
  readonly number: number;
  /** Taken without internet: its reference on paper, like KTP-2. */
  readonly ref?: string;
  readonly service: OrderService;
  readonly source: OrderSource;
  readonly table: string | null;
  /** The table it was placed at, while it is at another one: "Was Table 4" (MT-103). */
  readonly firstTable?: string;
  readonly pickupName: string;
  readonly station: string;
  /** This display is standing in for the ticket's station, which has no display on. */
  readonly covering: boolean;
  readonly test: boolean;
  readonly lines: readonly BoardLine[];
  readonly cooking: boolean;
  readonly queuedAt: string;
  /** When this ticket should be finished; past it, the ticket is late. */
  readonly dueAt: string;
  readonly reason: TicketReason | null;
  /** What other stations still have to do for this order, like "Grill". */
  readonly waitingOn: readonly string[];
}

/** One dish across every ticket on this display, most first. */
export interface BoardTotal {
  readonly key: string;
  readonly name: string;
  readonly size: string;
  readonly quantity: number;
  /** The waiting lines, to start them together. */
  readonly waitingLineIds: readonly string[];
}

export interface BoardOrder {
  readonly orderId: string;
  readonly number: number;
  /** Taken without internet: its reference on paper, like KTP-2. */
  readonly ref?: string;
  readonly service: OrderService;
  readonly table: string | null;
  /** As on a ticket, until it is served. */
  readonly firstTable?: string;
  readonly pickupName: string;
  readonly totalPaise: number;
  readonly paid: boolean;
  readonly test: boolean;
  /** Ready since, or placed at for orders waiting for payment. */
  readonly since: string;
  /** This display's line ids, to undo from Ready. */
  readonly lineIds: readonly string[];
}

export interface KitchenBoard {
  readonly version: string;
  readonly restaurant: string;
  readonly display: string;
  readonly stations: readonly string[];
  readonly now: number;
  /** In cooking order: the first one that isn't cooking is what to make next. */
  readonly tickets: readonly BoardTicket[];
  readonly totals: readonly BoardTotal[];
  readonly ready: readonly BoardOrder[];
  readonly awaitingPayment: readonly BoardOrder[];
  /** The last few finished, newest first, to bring one back. */
  readonly recent: readonly BoardOrder[];
}
