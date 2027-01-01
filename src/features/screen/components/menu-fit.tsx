'use client';

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/** A badge with no room beside its name stands under it, and the row grows. */
const isUnderName = (badge: HTMLElement): boolean => {
  const name = badge.previousElementSibling as HTMLElement;
  return badge.offsetTop >= name.offsetTop + name.offsetHeight;
};

/**
 * Keeps every dish on the page. Rows can be drawn taller than loop.ts counts them, and a browser puts what is left over in
 * a column past the edge of the TV. Only such a page changes, and by as little as it takes: its rows close up, then its
 * columns fill one after the other. Then, from the last dish up and one at a time, badges that stand under a name go, and
 * Hindi names keep to one line.
 */
export function fitColumns(columns: HTMLElement): void {
  const all = (selector: string): HTMLElement[] => [...columns.querySelectorAll<HTMLElement>(selector)].reverse();
  const isWhole = (): boolean => columns.scrollWidth <= columns.clientWidth + 1;
  columns.classList.remove('is-close', 'is-filled');
  all('.scr-badge[hidden]').forEach((badge) => (badge.hidden = false));
  all('.scr-hi.is-one-line').forEach((name) => name.classList.remove('is-one-line'));
  if (isWhole()) return;
  const steps = [
    () => columns.classList.add('is-close'),
    () => columns.classList.add('is-filled'),
    ...all('.scr-row .scr-badge').filter(isUnderName).map((badge) => () => void (badge.hidden = true)),
    ...all('.scr-row .scr-hi').map((name) => () => name.classList.add('is-one-line')),
  ];
  for (const step of steps) {
    step();
    if (isWhole()) return;
  }
}

export function MenuFit({ style, children }: { readonly style: CSSProperties; readonly children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const columns = ref.current;
    if (!columns) return;
    const fit = (): void => fitColumns(columns);
    fit();
    // As in promo-line.tsx: again when the menu says something else, when the TV's fonts come, and at a new size.
    const changed = new MutationObserver(fit);
    changed.observe(columns, { childList: true, characterData: true, subtree: true });
    document.fonts?.addEventListener('loadingdone', fit);
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    resized?.observe(columns);
    return () => {
      changed.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
      resized?.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className="scr-columns" style={style}>
      {children}
    </div>
  );
}
