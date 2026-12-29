'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';

interface PanelProps {
  readonly title: string;
  /** Hides the title for sighted guests when the content already shows it. */
  readonly quietTitle?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
  /** Stays in reach at the foot, however long the content is. */
  readonly foot?: ReactNode;
}

/**
 * A modal sheet for guests: up from the bottom on a phone, centred on a tablet. It is sized in rem, so the kiosk's larger
 * type also gives it 64 px targets, which the owner app's Sheet doesn't have. Esc, Android's Back, the X and a tap outside close it.
 */
export function Panel({ title, quietTitle = false, onClose, children, foot }: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="od-panel"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="od-panel-box">
        <div className={`od-panel-head ${quietTitle ? 'is-quiet' : ''}`}>
          <h2 id={titleId} className={quietTitle ? 'sr-only' : 'od-panel-title'}>
            {title}
          </h2>
          <button type="button" className="od-icon-button" onClick={() => ref.current?.close()} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="od-panel-body">{children}</div>
        {foot ? <div className="od-panel-foot">{foot}</div> : null}
      </div>
    </dialog>
  );
}
