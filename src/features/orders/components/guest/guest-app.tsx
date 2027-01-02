'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import type { GuestDish, GuestMenu } from '../../contract';
import { Arrival, ServiceChoice, TableChoice } from './arrival';
import { DishPanel } from './dish-panel';
import { SpecialCard } from './dish-row';
import { FindDish, NothingFound } from './find-dish';
import { CategoryTabs, MenuFoot, MenuList, useCategories } from './menu-list';
import { filterCategories, isFiltering, NO_FILTER } from './menu-filter';
import { OrderBar } from './order-bar';
import { PlaceOrder, SlipLines } from './order-slip';
import { Panel } from './panel';
import { ordersToday, readVisit, rememberOrder, saveVisit, type Visit } from './phone-storage';
import { LoadingMenu, Message } from './states';
import { useGuestMenu } from './use-guest-menu';
import { useOrdering, type Ordering, type Placed } from './use-ordering';

const TABS_HEIGHT = 52;

/** The menu behind a table's or the reception's QR code. */
export function GuestApp({ link }: { readonly link: string }) {
  const base = `/api/t/${link}`;
  const { state, refresh } = useGuestMenu(base);
  if (state.kind === 'loading') return <LoadingMenu />;
  if (state.kind === 'gone') return <Message title="This QR code no longer works." line="Ask the staff for the menu." />;
  if (state.kind === 'failed') return <Message title="The menu didn’t load." line="Check your connection. We’ll keep trying." action={{ label: 'Try again', run: () => void refresh() }} />;
  // A new business day starts a fresh visit.
  return <Visiting key={state.menu.businessDay} link={link} base={base} menu={state.menu} refresh={refresh} />;
}

interface VisitingProps {
  readonly link: string;
  readonly base: string;
  readonly menu: GuestMenu;
  readonly refresh: () => Promise<void>;
}

type Open = { readonly kind: 'dish'; readonly id: string } | { readonly kind: 'order' | 'where' | 'table' } | null;

function Visiting({ link, base, menu, refresh }: VisitingProps) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const day = menu.businessDay;
  const close = (): void => setOpen(null);

  const keep = useCallback((visit: Visit) => saveVisit(link, visit), [link]);
  const onPlaced = useCallback(
    ({ secret, number }: Placed) => {
      rememberOrder({ secret, number, link, day, notify: false });
      // Closed before leaving: Next.js keeps this page alive for Back, open sheets included.
      setOpen(null);
      window.scrollTo(0, 0);
      router.push(`/o/${secret}`);
    },
    [link, day, router],
  );
  const ordering = useOrdering({ base, menu, refresh, start: () => readVisit(link, day), keep, onPlaced });
  const { service, table } = ordering;
  const needsTable = service === 'dine-in' && !table && menu.tables.length > 0;

  if (menu.ordering.open && (!service || needsTable)) {
    return (
      <Arrival
        restaurant={menu.restaurant}
        services={menu.services}
        tables={menu.tables}
        service={service}
        lost={ordering.lost}
        onService={ordering.chooseService}
        onTable={ordering.chooseTable}
        onBack={menu.services.length > 1 ? () => ordering.chooseService(null) : undefined}
      />
    );
  }

  const openDish = open?.kind === 'dish' ? menu.categories.flatMap((category) => category.dishes).find((dish) => dish.id === open.id) : undefined;
  const where = <Where ordering={ordering} onChange={() => setOpen({ kind: 'where' })} />;
  return (
    <>
      <MenuPage link={link} ordering={ordering} where={where} onOpenDish={(dish) => setOpen({ kind: 'dish', id: dish.id })} onOpenOrder={() => setOpen({ kind: 'order' })} />
      {openDish ? <DishPanel key={openDish.id} dish={openDish} ordering={ordering} onClose={close} /> : null}
      {open?.kind === 'order' ? (
        <Panel title="Your order." onClose={close} foot={<PlaceOrder ordering={ordering} />}>
          <SlipLines ordering={ordering} where={where} />
        </Panel>
      ) : null}
      {open?.kind === 'where' || open?.kind === 'table' ? <WherePanel ordering={ordering} step={open.kind} onTable={() => setOpen({ kind: 'table' })} onClose={close} /> : null}
    </>
  );
}

/** How and where the order will be served, with "Change" while there is a choice. */
function Where({ ordering, onChange }: { readonly ordering: Ordering; readonly onChange: () => void }) {
  const { menu, service, table, problem } = ordering;
  if (!service) return null;
  const canChange = menu.services.length > 1 || menu.tables.length > 1;
  const dineIn = service === 'dine-in';
  return (
    <div className={`od-where ${problem?.kind === 'table' ? 'has-problem' : ''}`}>
      <p>
        <span className="od-where-name">{dineIn ? (table?.name ?? 'Eat here') : 'Take away'}</span>
        <span className="od-where-line">{dineIn ? 'We bring it to you.' : 'Collect it at the counter.'}</span>
      </p>
      {canChange && menu.ordering.open ? (
        <button type="button" className="od-quiet" onClick={onChange} aria-label="Change how you’re served">
          Change
        </button>
      ) : null}
    </div>
  );
}

function WherePanel({ ordering, step, onTable, onClose }: { readonly ordering: Ordering; readonly step: 'where' | 'table'; readonly onTable: () => void; readonly onClose: () => void }) {
  const { menu, service, table } = ordering;
  const askTable = step === 'table' || (menu.services.length === 1 && service === 'dine-in');
  return (
    <Panel key={String(askTable)} title={askTable ? 'Which table are you at?' : 'Take away or eat here?'} onClose={onClose}>
      {askTable ? (
        <TableChoice
          tables={menu.tables}
          chosen={table?.id ?? null}
          onChoose={(tableId) => {
            ordering.chooseTable(tableId);
            onClose();
          }}
        />
      ) : (
        <ServiceChoice
          services={menu.services}
          chosen={service}
          onChoose={(next) => {
            if (next === 'dine-in' && menu.tables.length > 0) return onTable();
            ordering.chooseService(next);
            onClose();
          }}
        />
      )}
    </Panel>
  );
}

interface MenuPageProps {
  readonly link: string;
  readonly ordering: Ordering;
  readonly where: React.ReactNode;
  readonly onOpenDish: (dish: GuestDish) => void;
  readonly onOpenOrder: () => void;
}

function MenuPage({ link, ordering, where, onOpenDish, onOpenOrder }: MenuPageProps) {
  const { menu, priced } = ordering;
  const [filter, setFilter] = useState(NO_FILTER);
  const shown = filterCategories(menu.categories, filter);
  const { current, jump } = useCategories(shown, TABS_HEIGHT);
  // Looking for something else, a guest doesn't need the special first.
  const special = isFiltering(filter) ? undefined : menu.categories.flatMap((category) => category.dishes).find((dish) => dish.id === menu.specialId);
  const placed = ordersToday(link, menu.businessDay);
  return (
    <div className={`od-menu ${priced.dishes > 0 ? 'has-bar' : ''}`}>
      <header className="od-menu-head">
        <h1 className="od-h1">{menu.restaurant}</h1>
        {menu.ordering.open ? where : null}
        {menu.ordering.open && menu.ordering.ahead ? <p className="od-ahead">The kitchen is busy, with about {menu.ordering.ahead} orders ahead of yours.</p> : null}
        {/* With an order started, the bar at the bottom says it. */}
        {!menu.ordering.open && priced.dishes === 0 ? (
          <p className="od-closed" role="status">
            {menu.ordering.message}
          </p>
        ) : null}
        {placed.length > 0 ? (
          <nav className="od-placed" aria-label="Your orders today">
            {placed.map((order) => (
              <Link key={order.secret} href={`/o/${order.secret}`} prefetch={false}>
                <span>Your order {order.number}</span>
                <ArrowRight aria-hidden="true" />
              </Link>
            ))}
          </nav>
        ) : null}
      </header>
      <FindDish menu={menu} filter={filter} onFilter={setFilter} />
      {shown.length > 1 ? <CategoryTabs categories={shown} current={current} onJump={jump} /> : null}
      <main>
        {special ? <SpecialCard dish={special} ordering={ordering} onOpen={onOpenDish} /> : null}
        {menu.categories.length === 0 ? <p className="od-note">There’s nothing on the menu right now.</p> : null}
        {shown.length === 0 && isFiltering(filter) ? <NothingFound filter={filter} onClear={() => setFilter(NO_FILTER)} /> : null}
        <MenuList categories={shown} ordering={ordering} onOpen={onOpenDish} />
      </main>
      <MenuFoot menu={menu} />
      <p className="sr-only" role="status">
        {ordering.said}
      </p>
      {priced.dishes > 0 ? <OrderBar ordering={ordering} onOpen={onOpenOrder} /> : null}
    </div>
  );
}
