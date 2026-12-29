import { z } from 'zod';

/** Where a guest's browser asked to be told their order is ready (MT-107): a PushSubscription's JSON, from a real push service only. */

/** The push services of Chrome and Android, Firefox, Safari, and Edge. Anything else could make our server call a stranger's address. */
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com'];
const PUSH_DOMAINS = ['.push.apple.com', '.notify.windows.com'];

function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  return protocol === 'https:' && port === '' && username === '' && password === '' && (PUSH_HOSTS.includes(hostname) || PUSH_DOMAINS.some((domain) => hostname.endsWith(domain)));
}

const key = z.string().regex(/^[A-Za-z0-9_-]+=*$/).max(200);

export const pushTargetSchema = z.object({
  endpoint: z.string().max(2048).refine(isPushService, { error: 'That isn’t a push service we know.' }),
  keys: z.object({ p256dh: key, auth: key }),
});
export type PushTarget = z.infer<typeof pushTargetSchema>;
