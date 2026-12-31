/** What each job is called and what someone with it can do, in the owner's words (MT-118). Check a sentence against `permissions.ts` before changing it. */

export type Job = 'owner' | 'manager' | 'cashier' | 'kitchen' | 'staff';

export const JOB_NAMES: Readonly<Record<Job, string>> = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', kitchen: 'Kitchen', staff: 'Staff' };

export const JOB_SAYS: Readonly<Record<Job, string>> = {
  manager: 'Runs the day: orders, money back and the menu. Can’t see Sales or change TVs, promos or people.',
  cashier: 'Takes orders and payments. Can’t give money back or change prices.',
  kitchen: 'Cooks orders and marks dishes sold out. Can’t take payments.',
  staff: 'As before: orders, payments, money back and the menu.',
  owner: 'Does everything, like you.',
};

/** What a new person can be. Staff stays for those who have it, and an owner needs their own number or email. */
export const NEW_JOBS: readonly Job[] = ['cashier', 'kitchen', 'manager', 'owner'];
