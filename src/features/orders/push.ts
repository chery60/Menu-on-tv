import 'server-only';
import { sendNotification, WebPushError } from 'web-push';
import { logger } from '@/lib/logger';
import { READY_COMPLETES_MS } from './lifecycle';
import type { PushTarget } from './push-target';
import type { Order } from './schema';

/** "Your order is ready" on a guest's locked phone. Silent until the founder sets the three VAPID values (.env.example). */

/** A cook's tap waits for this, so a slow push service is given up on quickly. */
const TIMEOUT_MS = 3_000;

function vapidDetails(): { readonly publicKey: string; readonly privateKey: string; readonly subject: string } | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = process.env;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export const pushPublicKey = (): string | null => vapidDetails()?.publicKey ?? null;

/** Tells the guest's browser. A failure is logged without the address and never stops the kitchen's move. */
export async function sendReadyAlert(target: PushTarget, order: Order): Promise<void> {
  const details = vapidDetails();
  if (!details) return;
  const body = order.service === 'takeaway' ? 'Collect it at the counter.' : 'It’s on its way to your table.';
  try {
    await sendNotification(target, JSON.stringify({ title: `Order ${order.number} is ready`, body, tag: order.id }), {
      vapidDetails: details,
      timeout: TIMEOUT_MS,
      TTL: READY_COMPLETES_MS / 1000,
      urgency: 'high',
    });
  } catch (error) {
    logger.warn('orders.push_failed', { orderId: order.id, status: error instanceof WebPushError ? error.statusCode : null });
  }
}
