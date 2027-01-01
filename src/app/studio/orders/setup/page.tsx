import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { textLink } from '@/components/owner/ui';
import { typedAddress } from '@/config/site';
import { SetUpCounter } from '@/features/accounts/components/set-up-counter';
import { requirePermission } from '@/features/accounts/session';
import { loadCounters, loadNameTags } from '@/features/counter/studio';
import { BillSettings } from '@/features/orders/components/billing/bill-settings';
import { UpiSettings } from '@/features/orders/components/billing/upi-settings';
import { Devices } from '@/features/orders/components/studio/devices';
import { CookingTimes, Options, Stations } from '@/features/orders/components/studio/kitchen-setup';
import { Places } from '@/features/orders/components/studio/places';
import { loadOrderingSetup } from '@/features/orders/studio';
import { PickupSettings } from '@/features/pickup/components/ready-switches';
import { loadPickupDesk } from '@/features/pickup/desk';
import { requestOrigin } from '@/lib/origin';
import { pickMyPinAction, stopCounterAction } from '../../counter/actions';
import { setReadyNumbersAction } from '../../pickup/actions';
import { changePersonAction } from '../../restaurant/actions';
import * as actions from '../actions';

export const metadata: Metadata = {
  title: 'Orders setup',
  robots: { index: false, follow: false },
};

async function SetupContent({ searchParams }: PageProps<'/studio/orders/setup'>) {
  const query = await searchParams;
  const code = typeof query.code === 'string' ? query.code.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) : '';
  const kind = query.kind === 'kiosk' ? 'kiosk' : 'kitchen';
  const access = await requirePermission(code ? `/studio/orders/setup?kind=${kind}&code=${code}` : '/studio/orders/setup', 'orders.set-up');
  const { restaurant, user } = access;
  const now = new Date();
  const [setup, origin, desk, people, counters] = await Promise.all([loadOrderingSetup(restaurant, now), requestOrigin(), loadPickupDesk(restaurant.id, now), loadNameTags(access), loadCounters(access, now)]);
  return (
    <div className="space-y-6 sm:space-y-8">
      <Devices
        restaurantId={restaurant.id}
        devices={setup.devices}
        stations={setup.stations}
        pairAddress={typedAddress(origin, '/pair')}
        pairing={code ? { kind, code } : null}
        actions={{ useThisDeviceAction: actions.useThisDeviceAction, pairDeviceAction: actions.pairDeviceAction, updateDeviceAction: actions.updateDeviceAction, removeDeviceAction: actions.removeDeviceAction }}
      />
      <Places
        reception={setup.reception}
        tables={setup.tables}
        actions={{ addTablesAction: actions.addTablesAction, renameTableAction: actions.renameTableAction, removeTableAction: actions.removeTableAction, replaceLinkAction: actions.replaceLinkAction, pausePlaceAction: actions.pausePlaceAction, cancelWaitingAction: actions.cancelWaitingAction }}
      />
      <Options setup={{ dineIn: setup.dineIn, takeaway: setup.takeaway, payFirst: setup.payFirst, startNumber: setup.startNumber, maxWaiting: setup.maxWaiting, mode: setup.mode }} actions={{ updateOrderingAction: actions.updateOrderingAction, setOrderingModeAction: actions.setOrderingModeAction }} />
      <PickupSettings screens={desk.screens} tellWait={setup.tellWait} setReadyNumbers={setReadyNumbersAction} updateOrdering={actions.updateOrderingAction} />
      <UpiSettings upi={setup.upi} restaurantName={restaurant.name} canSet={setup.canSetUpi} save={actions.saveUpiAction} />
      <BillSettings details={setup.bill} staffDiscounts={setup.staffDiscounts} actions={{ saveBillDetailsAction: actions.saveBillDetailsAction, setStaffDiscountsAction: actions.setStaffDiscountsAction }} />
      <SetUpCounter
        people={people}
        you={user.id}
        counters={counters ?? []}
        timeZone={restaurant.outlets[0].timeZone}
        now={now.toISOString()}
        actions={{ changePersonAction, pickMyPinAction, stopCounterAction }}
      />
      <CookingTimes categories={setup.categories} usual={setup.defaultPrepMinutes} save={actions.setPrepMinutesAction} />
      <Stations stations={setup.stations} categories={setup.categories} actions={{ saveStationAction: actions.saveStationAction, removeStationAction: actions.removeStationAction }} />
    </div>
  );
}

/** Everything about ordering an owner sets once, kept off the counter's page. */
export default function OrdersSetupPage(props: PageProps<'/studio/orders/setup'>) {
  return (
    <OwnerFrame current="orders">
      <Link href="/studio/orders" className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        Orders
      </Link>
      <h1 className="mt-1 mb-6 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Orders setup.</h1>
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading" />}>
        <SetupContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
