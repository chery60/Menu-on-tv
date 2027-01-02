'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** A sheet's last row (its action and any error): sticks to the bottom so it is in reach however long the form is. */
export const sheetFooter = 'sticky bottom-0 -mx-5 -mb-6 mt-6 border-t border-hairline bg-page px-5 pt-3 pb-5';

/** Closed by its page, not by the browser. */
const DONE = 'done';

/**
 * A modal sheet: slides up from the bottom on a phone, a centred dialog on a larger screen. Esc and the X close it,
 * except while `held`: something is being saved, and its answer shows here.
 */
export function Sheet({ title, onClose, held = false, children }: { readonly title: string; readonly onClose: () => void; readonly held?: boolean; readonly children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const away = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    away.current = false;
    if (dialog && !dialog.open) dialog.showModal();
    // showModal focuses the first button, Close. Start on what is marked to take focus, or on the title, so Close never wears the ring.
    (dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog?.querySelector<HTMLElement>('#sheet-title'))?.focus();
    // Next hides a page someone leaves instead of removing it, and a hidden modal still blocks every tap on the next one.
    return () => {
      away.current = true;
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      // A shared counter doesn't lock over an answer that is on its way (MT-118).
      data-held={held || undefined}
      onCancel={(event) => {
        if (held) event.preventDefault();
      }}
      onClose={() => {
        const dialog = ref.current;
        // Only when someone closed it, not when its page was left.
        if (away.current || !dialog || dialog.open) return;
        // A browser refuses only the first Esc or Back. What is being saved still has its answer to show.
        if (held && dialog.returnValue !== DONE) dialog.showModal();
        else onClose();
      }}
      aria-labelledby="sheet-title"
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-panel bg-page p-0 text-night backdrop:bg-night/50 sm:m-auto sm:max-w-xl sm:rounded-panel"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-hairline bg-page px-5 py-3">
        <h2 id="sheet-title" tabIndex={-1} className="text-lg font-bold outline-none">
          {title}
        </h2>
        <button type="button" disabled={held} onClick={() => ref.current?.close()} className="grid size-11 place-items-center rounded-control hover:bg-mist disabled:opacity-40" aria-label="Close">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="px-5 pt-4 pb-6">{children}</div>
    </dialog>
  );
}

export function closeSheet(element: HTMLElement | null): void {
  element?.closest('dialog')?.close(DONE);
}
