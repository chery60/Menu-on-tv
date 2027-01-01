import { z } from 'zod';

/**
 * What someone is at a restaurant (MT-118, ADR-017). A new job is saved beside the role, never in it: an older version
 * of the app reads the same file, knows only these two roles and treats a manager, a cashier or a kitchen cook as staff.
 */

/** What is saved, here and with each stock record. It never gets a new value: an older version would refuse the whole file. */
export const STORED_ROLES = ['owner', 'staff'] as const;
export type StoredRole = (typeof STORED_ROLES)[number];

const JOBS = ['manager', 'cashier', 'kitchen'] as const;
type Job = (typeof JOBS)[number];
const isJob = (job: unknown): job is Job => JOBS.some((known) => known === job);

/** The five things someone can be. `staff` is for those who were there before the jobs were. */
export type Role = StoredRole | Job;
/** What an owner can make someone. */
export const GIVEN_ROLES = ['owner', ...JOBS] as const satisfies readonly Role[];

/** As it lies in the file. Any job reads, also one a newer version made up. */
export const storedRoleShape = { role: z.enum(STORED_ROLES), job: z.unknown().optional() };

/** What someone is. A job this version doesn't know gets the one that may do least. */
export function roleOf({ role, job }: { readonly role: StoredRole; readonly job?: unknown }): Role {
  if (role === 'owner' || job === undefined) return role;
  return isJob(job) ? job : 'kitchen';
}

/** The same, to save. */
export const storedAs = (role: Role): { readonly role: StoredRole; readonly job: Job | undefined } => (isJob(role) ? { role: 'staff', job: role } : { role, job: undefined });
