import type { ApiResponse } from '@/lib/api-response';
import type { GuestMenu, GuestOrder, OrderRefusal, PlacedOrder } from '../../contract';
import type { PlaceOrderInput } from '../../schema';

/** The guest's requests, for the phone and the kiosk. `base` is `/api/t/<link>` or `/api/kiosk/<token>`. */

const TIMEOUT_MS = 15_000;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
export const OFFLINE = 'You seem to be offline. Check your connection and try again.';

/** The key to one order: 32 random bytes, made on the guest's device. The server keeps only its hash. */
export function newOrderSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

interface Reply<T> {
  readonly status: number;
  readonly body: (ApiResponse<T> & { readonly refusal?: OrderRefusal }) | null;
  /** Our clock when we answered; NaN without an answer. */
  readonly at?: number;
}

/** Status 0 means no answer: offline, too slow, or the connection dropped. */
async function ask<T>(url: string, init: RequestInit = {}): Promise<Reply<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { cache: 'no-cache', ...init, signal: controller.signal });
    const body = (await response.json().catch(() => null)) as Reply<T>['body'];
    return { status: response.status, body, at: Date.parse(response.headers.get('Date') ?? '') };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(url: string, body?: unknown): Promise<Reply<T>> => ask<T>(url, { method: 'POST', headers: JSON_HEADERS, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** `gone`: the link no longer works. `failed`: no useful answer this time. */
export type Loaded<T> = { readonly kind: 'ok'; readonly data: T; readonly at?: number } | { readonly kind: 'gone' } | { readonly kind: 'failed' };

const loaded = <T>({ status, body, at }: Reply<T>): Loaded<T> => (body?.success && body.data ? { kind: 'ok', data: body.data, at } : { kind: status === 404 ? 'gone' : 'failed' });

/** The browser revalidates by ETag, so an unchanged menu costs a few bytes. */
export const loadMenu = async (base: string): Promise<Loaded<GuestMenu>> => loaded(await ask<GuestMenu>(`${base}/menu`));
export const loadOrder = async (secret: string): Promise<Loaded<GuestOrder>> => loaded(await ask<GuestOrder>(`/api/o/${secret}`));

export async function cancelOrder(secret: string): Promise<{ readonly order: GuestOrder } | { readonly message: string }> {
  const { status, body } = await post<GuestOrder>(`/api/o/${secret}/cancel`);
  if (body?.success && body.data) return { order: body.data };
  return { message: status === 0 ? OFFLINE : (body?.error ?? 'We couldn’t cancel it. Please ask at the counter.') };
}

export const saveNotify = async (secret: string, subscription: PushSubscriptionJSON): Promise<boolean> => (await post(`/api/o/${secret}/notify`, subscription)).body?.success === true;

export type PlaceResult =
  /** `totalPaise` is what that order costs, which isn't the cart's total if the guest changed it after a lost reply. */
  | { readonly kind: 'placed'; readonly number: number; readonly totalPaise: number }
  | { readonly kind: 'refused'; readonly refusal: OrderRefusal }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'gone' }
  /** No answer: the order may exist. Trying again with the same secret can't make a second one. */
  | { readonly kind: 'unsure'; readonly message: string };

const UNSURE = { kind: 'unsure', message: 'We couldn’t reach the kitchen. Check your connection and try again. It won’t order twice.' } as const satisfies PlaceResult;

/** The restaurant is taking so many orders at once that ours wasn't saved: wait a little longer each time. */
const BUSY_WAITS_MS: readonly number[] = [1_000, 2_500, 5_000];
/** Apart from each other, or every phone in the room would come back at the same moment. */
const spread = (ms: number): number => ms * (0.5 + Math.random());
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends the order, and again while the answer is "busy". The same secret can only ever make one order. */
async function send(base: string, order: PlaceOrderInput): Promise<Reply<PlacedOrder>> {
  for (const wait of BUSY_WAITS_MS) {
    const reply = await post<PlacedOrder>(`${base}/orders`, order);
    if (reply.status !== 503) return reply;
    await pause(spread(wait));
  }
  return post<PlacedOrder>(`${base}/orders`, order);
}

/** Finds out what became of an order that got no answer. Null: it was never made. */
export async function recoverOrder(secret: string): Promise<PlaceResult | null> {
  const found = await loadOrder(secret);
  if (found.kind === 'ok') return { kind: 'placed', number: found.data.number, totalPaise: found.data.totalPaise };
  return found.kind === 'gone' ? null : UNSURE;
}

/**
 * Places an order. After a try that got no answer (`retry`), it first asks whether that one went through: the guest may
 * have changed the cart since, and the same secret would only return the first order.
 */
export async function placeOrder(base: string, order: PlaceOrderInput, retry: boolean): Promise<PlaceResult> {
  if (retry) {
    const earlier = await recoverOrder(order.secret);
    if (earlier) return earlier;
  }
  const { status, body } = await send(base, order);
  if (body?.success && body.data) return { kind: 'placed', number: body.data.number, totalPaise: order.seenTotalPaise };
  if (status === 409 && body?.refusal) return { kind: 'refused', refusal: body.refusal };
  if (status === 404) return { kind: 'gone' };
  if (status >= 400 && status < 500) return { kind: 'invalid', message: body?.details?.[0]?.replace(/^[\w.]+: /, '') ?? body?.error ?? 'We couldn’t place your order. Please ask at the counter.' };
  return (await recoverOrder(order.secret)) ?? (status === 503 && body?.error ? { ...UNSURE, message: body.error } : UNSURE);
}
