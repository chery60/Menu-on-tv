'use client';

import { KitchenBoardView } from './kitchen-board';
import { useKitchen } from './use-kitchen';

/** A kitchen display on its own link: the board, or why there isn't one. */
export function KitchenDisplay({ token }: { readonly token: string }) {
  const kitchen = useKitchen(token);
  if (kitchen.gone) {
    return (
      <main className="scr-message" role="alert">
        <p className="scr-message-title">This kitchen display was removed.</p>
        <p className="scr-message-body">
          Open{' '}
          <a href="/pair">
            <strong>{window.location.host}/pair</strong>
          </a>{' '}
          on this screen to connect it again.
        </p>
      </main>
    );
  }
  if (!kitchen.board) {
    return (
      <main className="scr-message" role="status">
        <p className="scr-message-title">{kitchen.reconnecting ? 'Reconnecting.' : 'Getting your orders.'}</p>
        {kitchen.reconnecting ? <p className="scr-message-body">Orders show here as soon as the internet is back.</p> : null}
      </main>
    );
  }
  return <KitchenBoardView kitchen={kitchen} board={kitchen.board} fromOrders={new URLSearchParams(window.location.search).get('from') === 'orders'} />;
}
