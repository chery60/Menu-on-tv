import Link from 'next/link';
import { card, heading, quiet } from '@/components/owner/ui';

interface CantOpenProps {
  /** The page, as its title names it: "Sales". */
  readonly page: string;
  readonly opens: 'owner' | 'manager';
  /** An owner who came in with a PIN has a manager's rights on the counter. */
  readonly isOwnerByPin?: boolean;
}

/** A page someone can't open: who can, and where to go instead (MT-118). Nothing went wrong, so nothing looks like it. */
export function CantOpen({ page, opens, isOwnerByPin = false }: CantOpenProps) {
  const [title, next] = isOwnerByPin
    ? [`${page} opens on your own phone.`, 'Sign in there with your number. On the counter, a PIN is enough for the day’s work only.']
    : opens === 'owner'
      ? [`Only an owner can open ${page}.`, 'If you need something from it, ask them.']
      : [`Only a manager or an owner can open ${page}.`, 'If you need something from it, ask them.'];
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
