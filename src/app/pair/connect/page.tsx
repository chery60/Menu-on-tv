import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { currentAccess } from '@/features/accounts/session';

export const metadata: Metadata = {
  title: 'Connect a screen',
  robots: { index: false, follow: false },
};

interface ConnectPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const KINDS = [
  { href: '/studio/tvs?code=', name: 'A TV for guests', line: 'Shows your menu.' },
  { href: '/studio/orders/setup?kind=kitchen&code=', name: 'A kitchen display', line: 'Shows orders to make.' },
  { href: '/studio/orders/setup?kind=kiosk&code=', name: 'A kiosk', line: 'Guests order takeaway on it.' },
] as const;
/** Connected as the shop's own, a rep's stick would stay with the shop (MT-35). */
const DEMO_TV = { href: '/studio/demos?code=', name: 'My demo TV', line: 'Shows each demo you open.' } as const;

/** What the person who scanned it can connect. For a rep: their own stick, and the shop's TV while they are in its demo. */
async function kindsHere() {
  const access = await currentAccess();
  if (!access?.user.rep) return KINDS;
  return access.restaurant ? [DEMO_TV, { href: KINDS[0].href, name: 'The shop’s own TV', line: `Shows the menu of ${access.restaurant.name}, and stays with them.` }] : [DEMO_TV];
}

async function Choices({ searchParams }: ConnectPageProps) {
  const [{ code }, kinds] = await Promise.all([searchParams, kindsHere()]);
  const safe = typeof code === 'string' ? code.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) : '';
  return (
    <>
      {safe ? (
        <div className="mt-6 border-l-4 border-chilli bg-masala-soft p-4">
          <p className="font-brand-mono text-[2.6rem] leading-none font-bold tracking-[0.12em]">{safe.toUpperCase()}</p>
          <p className="mt-3 font-semibold">Connect only a screen in front of you that shows this same code.</p>
          <p className="mt-1">If someone sent you this link, close it.</p>
        </div>
      ) : null}
      <ul className="mt-6 border-t border-hairline">
        {kinds.map(({ href, name, line }) => (
          <li key={name} className="border-b border-hairline">
            <Link href={`${href}${safe}`} className="flex min-h-20 items-center justify-between gap-4 px-1 py-4 hover:bg-telly-soft">
              <span>
                <span className="block text-lg font-semibold">{name}</span>
                <span className="block text-night-soft">{line}</span>
              </span>
              <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Where a screen's pairing QR lands on the owner's phone: say what the screen is, and its code goes along. */
export default function ConnectPage(props: ConnectPageProps) {
  return (
    <OwnerFrame>
      <div className="mx-auto max-w-lg">
        <h1 className="font-display text-[clamp(2rem,6vw,3rem)] leading-[0.95]">What is this screen?</h1>
        <Suspense fallback={<div className="mt-6 h-60 animate-pulse bg-page" aria-label="Loading" />}>
          <Choices {...props} />
        </Suspense>
      </div>
    </OwnerFrame>
  );
}
