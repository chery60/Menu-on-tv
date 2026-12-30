'use client';

import { useCallback, useState } from 'react';
import type { GuestDish, GuestMenu } from '../../contract';
import { rupees } from '../guest/cart';
import { DishPanel } from '../guest/dish-panel';
import { SpecialCard } from '../guest/dish-row';
import { NothingFound, VegOnly } from '../guest/find-dish';
import { MenuFoot, MenuList, useCategories } from '../guest/menu-list';
import { filterCategories, isFiltering, NO_FILTER } from '../guest/menu-filter';
import { OrderBar } from '../guest/order-bar';
import { PlaceOrder, SlipLines } from '../guest/order-slip';
import { Panel } from '../guest/panel';
import { emptyVisit } from '../guest/phone-storage';
import { LoadingMenu, Message } from '../guest/states';
import { useAwake } from '../guest/use-awake';
import { useGuestMenu } from '../guest/use-guest-menu';
import { useOrdering, type Ordering, type Placed } from '../guest/use-ordering';
import { KioskDone } from './kiosk-done';
import { KioskStart } from './kiosk-start';
import { StillThere } from './still-there';
import { useIdle } from './use-idle';

const IDLE_MS = 60_000;

/** A tablet by the counter that takes orders to take away, one guest after another. */
export function KioskApp({ token }: { readonly token: string }) {
  const base = `/api/kiosk/${token}`;
  const { state, refresh } = useGuestMenu(base);
  const [guest, setGuest] = useState(0);
  const next = useCallback(() => setGuest((before) => before + 1), []);
  useAwake(true);
  if (state.kind === 'loading') return <LoadingMenu />;
  if (state.kind === 'gone') return <Message title="This kiosk is no longer connected." line="Open Orders in MenuOnTV to connect it again." />;
  if (state.kind === 'failed') return <Message title="The menu didn’t load." line="Please order at the counter. We’ll keep trying." />;
  // A new key throws away everything the last guest did: cart, name, secret, open sheets and any order still being sent.
  return <KioskGuest key={guest} base={base} menu={state.menu} refresh={refresh} onLeave={next} />;
}

interface KioskGuestProps {
  readonly base: string;
  readonly menu: GuestMenu;
  readonly refresh: () => Promise<void>;
  readonly onLeave: () => void;
}

type Stage = { readonly kind: 'start' } | { readonly kind: 'menu' } | { readonly kind: 'done'; readonly placed: Placed; readonly payFirst: string | null };

/** One guest, from the first touch to their number. Nothing here is ever stored. */
function KioskGuest({ base, menu, refresh, onLeave }: KioskGuestProps) {
  const [stage, setStage] = useState<Stage>({ kind: 'start' });
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<{ readonly dishId: string } | 'order' | null>(null);
  const { payFirst } = menu;
  const onPlaced = useCallback(
    (placed: Placed) => {
      setOpen(null);
      setAsking(false);
      setStage({ kind: 'done', placed, payFirst: payFirst ? rupees(placed.totalPaise) : null });
    },
    [payFirst],
  );
  const ordering = useOrdering({ base, menu, refresh, start: () => emptyVisit(menu.businessDay), onPlaced });
  useIdle(stage.kind === 'menu' && !ordering.sending && !asking ? IDLE_MS : null, () => setAsking(true));

  if (stage.kind === 'start') return <KioskStart menu={menu} onStart={() => setStage({ kind: 'menu' })} />;
  if (stage.kind === 'done') return <KioskDone placed={stage.placed} payFirst={stage.payFirst} onDone={onLeave} />;

  const dish = open && open !== 'order' ? menu.categories.flatMap((category) => category.dishes).find((candidate) => candidate.id === open.dishId) : undefined;
  return (
    <>
      <KioskMenu ordering={ordering} onOpenDish={(chosen) => setOpen({ dishId: chosen.id })} onOpenOrder={() => setOpen('order')} onLeave={onLeave} />
      {dish ? <DishPanel key={dish.id} dish={dish} ordering={ordering} onClose={() => setOpen(null)} /> : null}
      {open === 'order' ? (
        <Panel title="Your order." onClose={() => setOpen(null)} foot={<PlaceOrder ordering={ordering} />}>
          <SlipLines ordering={ordering} />
        </Panel>
      ) : null}
      {asking ? <StillThere onStay={() => setAsking(false)} onLeave={onLeave} /> : null}
    </>
  );
}

interface KioskMenuProps {
  readonly ordering: Ordering;
  readonly onOpenDish: (dish: GuestDish) => void;
  readonly onOpenOrder: () => void;
  readonly onLeave: () => void;
}

const HEADER_HEIGHT = 100;

function KioskMenu({ ordering, onOpenDish, onOpenOrder, onLeave }: KioskMenuProps) {
  const { menu, priced } = ordering;
  const [filter, setFilter] = useState(NO_FILTER);
  const shown = filterCategories(menu.categories, filter);
  const { current, jump } = useCategories(shown, HEADER_HEIGHT);
  // Looking for something else, a guest doesn't need the special first.
  const special = isFiltering(filter) ? undefined : menu.categories.flatMap((category) => category.dishes).find((dish) => dish.id === menu.specialId);
  return (
    <div className="ok-menu">
      <header className="ok-head">
        <h1>{menu.restaurant}</h1>
        <VegOnly menu={menu} filter={filter} onFilter={setFilter} />
        <button type="button" className="od-quiet" onClick={onLeave} disabled={ordering.sending}>
          Start over
        </button>
      </header>
      <nav className="ok-rail" aria-label="Menu">
        {shown.map((category) => (
          <button key={category.id} type="button" aria-current={category.id === current ? 'true' : undefined} onClick={() => jump(category.id)}>
            {category.name}
          </button>
        ))}
      </nav>
      <main className="ok-dishes">
        {special ? <SpecialCard dish={special} ordering={ordering} onOpen={onOpenDish} /> : null}
        {shown.length === 0 && isFiltering(filter) ? <NothingFound filter={filter} onClear={() => setFilter(NO_FILTER)} /> : null}
        <MenuList categories={shown} ordering={ordering} onOpen={onOpenDish} />
        <MenuFoot menu={menu} />
      </main>
      <aside className="ok-side" aria-label="Your order">
        <h2 className="od-panel-title">Your order.</h2>
        <SlipLines ordering={ordering} />
        <PlaceOrder ordering={ordering} />
      </aside>
      <p className="sr-only" role="status">
        {ordering.said}
      </p>
      {priced.dishes > 0 || !menu.ordering.open ? <OrderBar ordering={ordering} onOpen={onOpenOrder} className="ok-bar" /> : null}
    </div>
  );
}
