'use client';

import { ArrowLeft, Check } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { textLink } from '@/components/owner/ui';
import type { RecordKind, StockActions, StockIngredient } from '../contract';
import { RecordButtons } from './record-buttons';
import { RecordForm } from './record-form';
import { isRecordKind, RECORDS } from './words';

/**
 * A Stock page with its three buttons. Bought, Wasted and Count turn what is below them into boxes; the address says
 * which, so Back leaves them (MT-116). For the whole list, or for one ingredient.
 */
export function StockBoard({ title, up, ingredients, record, children }: { readonly title: string; readonly up: { readonly href: string; readonly name: string } | null; readonly ingredients: readonly StockIngredient[]; readonly record: StockActions['recordStockAction']; readonly children: ReactNode }) {
  const asked = useSearchParams().get('record');
  const kind = isRecordKind(asked) ? asked : null;
  const [saved, setSaved] = useState<string | null>(null);
  const only = ingredients.length === 1 ? ingredients[0] : undefined;

  const heading = useRef<HTMLHeadingElement>(null);
  const last = useRef(kind);
  useEffect(() => {
    if (last.current === kind) return;
    last.current = kind;
    window.scrollTo(0, 0);
    // One ingredient's box takes focus itself, so the number keyboard is up.
    if (!kind || !only) heading.current?.focus({ preventScroll: true });
  }, [kind, only]);

  // Back undoes the step that opened the boxes; from a reload or a link there may be nothing of ours to go back to.
  const opened = useRef(false);
  const open = (next: RecordKind): void => {
    setSaved(null);
    opened.current = true;
    window.history.pushState(null, '', `?record=${next}`);
  };
  const close = (): void => {
    if (opened.current) window.history.back();
    else window.history.replaceState(null, '', window.location.pathname);
    opened.current = false;
  };

  return (
    <>
      {kind || up ? (
        <Link
          href={up?.href ?? '/studio/stock'}
          className={`${textLink} inline-flex min-h-11 items-center gap-2`}
          onClick={(event) => {
            if (!kind) return;
            event.preventDefault();
            close();
          }}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {kind ? title.replace(/\.$/, '') : up?.name}
        </Link>
      ) : null}
      <h1 ref={heading} tabIndex={-1} className="mt-1 mb-5 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.98] break-words outline-none">
        {kind ? (only ? RECORDS[kind].titleOne(only) : RECORDS[kind].title) : title}
      </h1>
      {kind ? (
        <div className="max-w-2xl">
          <RecordForm
            key={kind}
            kind={kind}
            ingredients={ingredients}
            record={record}
            onCancel={close}
            onSaved={() => {
              setSaved(RECORDS[kind].saved);
              close();
            }}
          />
        </div>
      ) : (
        <>
          <div className="max-w-md">
            <RecordButtons onPick={open} />
          </div>
          <p role="status" className={saved ? 'mt-3 flex items-center gap-2 font-semibold' : 'sr-only'}>
            {saved ? <Check className="size-5" aria-hidden="true" /> : null}
            {saved}
          </p>
          <div className="mt-5 sm:mt-6">{children}</div>
        </>
      )}
    </>
  );
}
