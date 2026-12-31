'use client';

import { useState, type ReactNode } from 'react';

/** A `<details>` that makes its content only when it is first opened: for previews and pickers that would slow a cheap phone. */
export function OpenLater({ summary, className = '', children }: { readonly summary: ReactNode; readonly className?: string; readonly children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  const check = (element: HTMLDetailsElement | null): void => {
    if (element?.open) setOpened(true);
  };
  return (
    // The ref catches one opened before the page was ready.
    <details ref={check} className={className} onToggle={(event) => check(event.currentTarget)}>
      {summary}
      {opened ? children : null}
    </details>
  );
}
