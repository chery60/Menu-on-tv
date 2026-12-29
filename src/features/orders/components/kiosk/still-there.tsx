'use client';

import { useEffect, useState } from 'react';
import { plural } from '../guest/cart';
import { Panel } from '../guest/panel';

const ANSWER_SECONDS = 15;

/** Nobody has touched the kiosk for a while: keep this order, or clear it for the next guest. */
export function StillThere({ onStay, onLeave }: { readonly onStay: () => void; readonly onLeave: () => void }) {
  const [left, setLeft] = useState(ANSWER_SECONDS);
  useEffect(() => {
    if (left <= 0) return onLeave();
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, onLeave]);
  return (
    <Panel
      title="Still there?"
      onClose={onStay}
      foot={
        <div className="od-panel-actions">
          <button type="button" className="od-quiet" onClick={onLeave}>
            Start over
          </button>
          <button type="button" className="od-primary" onClick={onStay}>
            Keep my order
          </button>
        </div>
      }
    >
      <p className="ok-still">This order clears in {plural(left, 'second', 'seconds')}.</p>
    </Panel>
  );
}
