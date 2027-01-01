import Link from 'next/link';
import { card, heading, quiet } from '@/components/owner/ui';

interface CantOpenProps {
  /** As it reads in a sentence: "Sales". */
  readonly page: string;
  readonly opens: 'owner' | 'manager' | 'counter';
  /** An owner who came in with a PIN has a manager's rights on the counter. */
  readonly isOwnerByPin?: boolean;
}

const SAYS = {
  owner: ['Only an owner can open', 'If you need something from it, ask them.'],
  manager: ['Only a manager or an owner can open', 'If you need something from it, ask them.'],
  counter: ['Only people who take orders and payments can open', 'If you need something from it, ask one of them.'],
} as const;

/** A page someone can't open: who can, and where to go instead (MT-118). Nothing went wrong, so nothing looks like it. */
export function CantOpen({ page, opens, isOwnerByPin = false }: CantOpenProps) {
  const [who, ask] = SAYS[opens];
  const [title, next] = isOwnerByPin ? [`You can’t open ${page} with a PIN.`, 'Open it on your own phone, where you sign in with your number or email.'] : [`${who} ${page}.`, ask];
  return (
    <section className={`${card} max-w-xl`}>
      <h1 className={heading}>{title}</h1>
      <p className="mt-2 text-night-soft">{next}</p>
      <Link href="/studio/orders" className={`${quiet} mt-5 h-12`}>
        Go to Orders
      </Link>
    </section>
  );
}
