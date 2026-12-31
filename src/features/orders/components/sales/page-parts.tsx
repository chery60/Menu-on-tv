import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { card, heading, textLink } from '@/components/owner/ui';

/** The link up and the page's name, as Bills has them. */
export function PageTop({ title, up = { href: '/studio/orders', name: 'Orders' } }: { readonly title: string; readonly up?: { readonly href: string; readonly name: string } }) {
  return (
    <>
      <Link href={up.href} className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {up.name}
      </Link>
      <h1 className="mt-1 mb-6 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">{title}</h1>
    </>
  );
}

export function OwnersOnly({ says, next = { href: '/studio/bills', name: 'See today’s bills' } }: { readonly says: string; readonly next?: { readonly href: string; readonly name: string } }) {
  return (
    <section className={card}>
      <h2 className={heading}>{says}</h2>
      <Link href={next.href} className={`${textLink} mt-2 inline-flex min-h-11 items-center`}>
        {next.name}
      </Link>
    </section>
  );
}

/** Holds the page's shape while it is added up. */
export function Blocks({ heights }: { readonly heights: readonly string[] }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-6 sm:space-y-8">
      {heights.map((height, index) => (
        <div key={index} className={`${height} animate-pulse bg-page`} />
      ))}
    </div>
  );
}
