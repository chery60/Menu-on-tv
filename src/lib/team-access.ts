import { checkBasicAuth } from './basic-auth';

/** Whether a request may use the team area: `locked` when no password is set where one is needed. */
export type TeamAccess = 'open' | 'refused' | 'locked';

/** Asked by the proxy for the team's pages, and by each of their actions, since an action can be called from any page. */
export function teamAccess(authorization: string | null): TeamAccess {
  const password = process.env.TRACKER_PASSWORD;
  // Secure by default: an unprotected team area never ships to production.
  if (!password) return process.env.NODE_ENV === 'production' ? 'locked' : 'open';
  return checkBasicAuth(authorization, password) ? 'open' : 'refused';
}
