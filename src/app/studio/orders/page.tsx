import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, kicker, primary } from '@/components/owner/ui';
import { typedAddress } from '@/config/site';
import { may } from '@/features/accounts/permissions';
import type { Role } from '@/features/accounts/roles';
import { requirePermission } from '@/features/accounts/session';
import { PausedPlaces } from '@/features/orders/components/studio/cancel-waiting';
import { LiveOrders } from '@/features/orders/components/studio/live-orders';
import { Checklist, OrderingOff, TurnOnOrdering } from '@/features/orders/components/studio/start';
import { OrderingStatus } from '@/features/orders/components/studio/status';
import { loadOrderingSetup, ordersTodayFor } from '@/features/orders/studio';
import { CallNumber } from '@/features/pickup/components/call-number';
import { loadPickupDesk } from '@/features/pickup/desk';
import { getScreensRepository } from '@/features/screens/repository';
import { tvStatus } from '@/features/screens/status';
import { requestOrigin } from '@/lib/origin';
import { callNumberAction, collectNumberAction } from '../pickup/actions';
import { billSlipAction, cancelWaitingAction, moveOrderAction, moveToTableAction, pairDeviceAction, sendTestOrderAction, setOrderingModeAction, takePaymentAction, turnOnOrderingAction, useThisDeviceAction } from './actions';

export const metadata: Metadata = {
  title: 'Orders',
  robots: { index: false, follow: false },
};

/** With New order beside it, so taking one is never below a warning on a phone. */
function Title({ children }: { readonly children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className={kicker}>Tables, takeaway and kiosk</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Orders.</h1>
      </div>
      {children}
    </div>
  );
}

interface MorePagesProps {
  readonly role: Role;
  /** Off while ordering is: turning it back on comes first. */
  readonly hasSetup: boolean;
}

/** What is looked up or changed now and then, in one card so today's orders keep the page. */
function MorePages({ role, hasSetup }: MorePagesProps) {
  const pages = [
    may(role, 'bills.totals')
      ? { href: '/studio/bills', name: 'Bills and takings', about: 'Today’s cash, UPI and card.', shows: may(role, 'bills.see') }
      : { href: '/studio/bills', name: 'Bills', about: 'Today’s, and your shift.', shows: may(role, 'bills.see') },
    { href: '/studio/sales', name: 'Sales', about: 'How it went, and what sells.', shows: may(role, 'sales.see') },
    { href: '/studio/orders/past', name: 'Past orders', about: 'The last 30 days, to look one up.', shows: may(role, 'sales.see') },
    { href: '/studio/orders/setup', name: 'Change the setup', about: 'Tables, displays, kiosk and cooking times.', shows: may(role, 'orders.set-up') && hasSetup },
  ].filter((page) => page.shows);
  if (pages.length === 0) return null;
  return (
    <ul className="divide-y divide-hairline border border-hairline bg-page">
      {pages.map(({ href, name, about }) => (
        <li key={href}>
          <Link href={href} className="flex min-h-16 items-center justify-between gap-4 px-5 py-3 hover:bg-telly-soft sm:px-7">
            <span className="min-w-0">
              <span className="block font-semibold">{name}</span>
              <span className="block text-sm text-night-soft">{about}</span>
            </span>
            <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function OrdersContent({ searchParams }: PageProps<'/studio/orders'>) {
  const { pay } = await searchParams;
  const payFor = typeof pay === 'string' ? pay : null;
  const access = await requirePermission('/studio/orders', 'orders.see');
  const { restaurant, role } = access;
  const now = new Date();
  const [setup, origin, desk, screens] = await Promise.all([loadOrderingSetup(restaurant, now), requestOrigin(), loadPickupDesk(restaurant.id, now), getScreensRepository().listScreens(restaurant.id)]);
  const withNumbers = screens.filter(({ readyNumbers }) => readyNumbers);
  const isTvOn = withNumbers.some(({ links }) => links.some(({ lastSeenAt }) => tvStatus(lastSeenAt, now.getTime()).online));
  const isOwner = may(role, 'orders.set-up');
  const hasDisplay = setup.devices.some((device) => device.kind === 'kitchen');

  const orders = await ordersTodayFor(access, now);
  // Turning ordering off stops new orders; today's still have to be handed over and paid for. Finished ones stay too, or Undo and the bill would go with the last one.
  const hasOrders = orders.open.length > 0 || orders.done.length > 0;
  const liveOrders = (
    <LiveOrders key={payFor ?? 'now'} orders={orders} now={now.getTime()} timeZone={restaurant.outlets[0].timeZone} move={moveOrderAction} moveToTable={moveToTableAction} places={setup.tables.map(({ id, name }) => ({ id, name }))} take={takePaymentAction} loadSlip={billSlipAction} canDiscount={may(role, 'bills.discount') || setup.staffDiscounts} can={{ take: may(role, 'orders.take'), pay: may(role, 'bills.take-payment'), cancel: may(role, 'orders.cancel'), cancelPaid: may(role, 'orders.cancel-paid'), giveBack: may(role, 'bills.give-back') }} upi={setup.upi} payFor={payFor} isOff={setup.mode === 'off'} />
  );
  // Without a TV for it there is no button, but it stays on the page: someone may be typing in its sheet.
  const callNumber = (
    <CallNumber
      isMain={setup.mode === 'off' && !isOwner && !hasOrders}
      hasTv={withNumbers.length > 0}
      canTurnOn={isOwner}
      isTvOn={isTvOn}
      showing={desk.showing}
      // Also with ordering off: an order already in the kitchen can be ready and not paid.
      owed={Object.fromEntries(orders.open.filter((order) => !order.paid).map(({ orderId, totalPaise }) => [orderId, totalPaise]))}
      now={now.getTime()}
      actions={{ callNumberAction, collectNumberAction, moveOrderAction }}
    />
  );

  if (setup.mode === 'off') {
    const everSetUp = setup.tables.length > 0 || setup.devices.length > 0;
    return (
      <>
        <Title>{callNumber}</Title>
        <div className="space-y-6 sm:space-y-8">
          {isOwner && !hasOrders ? null : <p className={`${card} text-night-soft`}>{isOwner ? 'Ordering is off. No new orders come in.' : 'Ordering is off. Only an owner can turn it on.'}</p>}
          {hasOrders ? liveOrders : null}
          {!isOwner ? null : everSetUp ? (
            <>
              <OrderingOff turnOn={setOrderingModeAction} />
              <MorePages role={role} hasSetup={false} />
            </>
          ) : (
            <TurnOnOrdering hasMenu={setup.hasMenu} turnOn={turnOnOrderingAction} />
          )}
        </div>
      </>
    );
  }

  // Guests' orders come before anything left to set up.
  const guestsWait = orders.open.some((order) => !order.test);
  const checklist = isOwner ? (
    <Checklist
      restaurantId={restaurant.id}
      // Only what the list needs: the page refreshes often, and every table's QR code would come along.
      setup={{ devices: setup.devices, testOrderDone: setup.testOrderDone, tableCount: setup.tables.length }}
      pairAddress={typedAddress(origin, '/pair')}
      actions={{ useThisDeviceAction, pairDeviceAction, sendTestOrderAction }}
    />
  ) : null;
  return (
    <>
      <Title>
        <div className="flex flex-wrap gap-2">
          {may(role, 'orders.take') ? (
            <Link href="/studio/orders/new" className={primary}>
              New order
            </Link>
          ) : null}
          {callNumber}
        </div>
      </Title>
      <div className="space-y-6 sm:space-y-8">
        <OrderingStatus restaurantId={restaurant.id} isOwner={isOwner} mode={setup.mode} kitchenOn={setup.kitchenOn} hasDisplay={hasDisplay} waiting={orders.waiting} maxWaiting={setup.maxWaiting} actions={{ setOrderingModeAction, useThisDeviceAction }} />
        <PausedPlaces places={[setup.reception, ...setup.tables].filter((place) => place.paused && place.waiting > 0).map(({ id, name, waiting }) => ({ id, name, waiting }))} action={cancelWaitingAction} />
        {guestsWait ? null : checklist}
        {liveOrders}
        {guestsWait ? checklist : null}
        <MorePages role={role} hasSetup />
      </div>
    </>
  );
}

/** Orders at the counter: whether guests can order, what to finish setting up, and today's orders as they move. */
export default function OrdersPage(props: PageProps<'/studio/orders'>) {
  return (
    <OwnerFrame current="orders">
      <Suspense
        fallback={
          <>
            <Title />
            <div className="h-96 animate-pulse bg-page" aria-label="Loading" />
          </>
        }
      >
        <OrdersContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
