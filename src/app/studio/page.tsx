import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { editMenuAction } from '@/app/studio/menu/actions';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { OpenLater } from '@/components/owner/open-later';
import { card, heading, kicker, quiet } from '@/components/owner/ui';
import { may } from '@/features/accounts/permissions';
import { requirePermission, type RestaurantAccess } from '@/features/accounts/session';
import { screenProfile } from '@/features/menu/to-screen';
import { MenuPreview } from '@/features/menu/components/menu-preview';
import { PricesCard } from '@/features/menu/components/price-sheet';
import { SoldOutCard } from '@/features/menu/components/sold-out-card';
import { TodaysSpecial } from '@/features/menu/components/special-card';
import { canReadMenuPhotos } from '@/features/menu/photo-reader';
import { getMenusRepository } from '@/features/menu/repository';
import { GuidedPath, PathSteps } from '@/features/onboarding/components/guided-path';
import { SpecialNudge } from '@/features/onboarding/components/special-nudge';
import { firstScreenPath } from '@/features/onboarding/path';
import { displaysOn } from '@/features/orders/board';
import { billsFor } from '@/features/orders/billing';
import { rightNow } from '@/features/orders/components/studio/order-groups';
import { RightNowCard } from '@/features/orders/components/studio/right-now-card';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { Ordering } from '@/features/orders/settings';
import { ordersTodayFor } from '@/features/orders/studio';
import { getScreensRepository } from '@/features/screens/repository';
import { tvStatus } from '@/features/screens/status';
import { ShiftStillOpen } from '@/features/shifts/components/shift-still-open';
import { LowStockToday } from '@/features/stock/components/low-stock-today';
import { typedAddress } from '@/config/site';
import { localClock } from '@/lib/local-date';
import { requestOrigin } from '@/lib/origin';

export const metadata: Metadata = {
  title: 'Today',
  robots: { index: false, follow: false },
};

interface StudioPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Only for a restaurant that takes orders; one that only shows its menu on a TV never sees it. */
async function RightNowToday({ access, ordering, now }: { readonly access: RestaurantAccess; readonly ordering: Ordering; readonly now: Date }) {
  const [orders, bills, checkIns] = await Promise.all([ordersTodayFor(access, now), may(access.role, 'bills.totals') ? billsFor(access, null, now) : null, getOrdersRepository().checkIns(access.restaurant.id)]);
  return <RightNowCard now={rightNow(orders)} takenPaise={bills?.takings?.keptPaise} canTakeOrders={may(access.role, 'orders.take')} paused={ordering.mode === 'paused'} kitchenOn={displaysOn(ordering, checkIns, now.getTime()).length > 0} />;
}

async function TodayContent() {
  const access = await requirePermission('/studio', 'orders.see');
  const { restaurant, role } = access;
  const now = new Date();
  const [screens, menu, ordering, origin] = await Promise.all([
    may(role, 'tvs.see') ? getScreensRepository().listScreens(restaurant.id) : [],
    getMenusRepository().get(restaurant.id, now),
    getOrderingRepository().get(restaurant.id),
    requestOrigin(),
  ]);
  const clock = localClock(now, restaurant.outlets[0].timeZone);
  const { today } = clock;
  const changesTvs = may(role, 'tvs.change');
  const editsMenu = may(role, 'menu.edit');
  const takesOrders = ordering.mode !== 'off';
  const dishes = menu.categories.reduce((total, category) => total + category.items.length, 0);
  const hasMenu = dishes > 0;
  const links = screens.flatMap((screen) => screen.links);
  const hasTv = links.some((link) => link.lastSeenAt);
  const onAir = links.filter((link) => tvStatus(link.lastSeenAt, now.getTime()).online).length;
  const [first] = screens;
  const profile = screenProfile(restaurant);
  const path = firstScreenPath({ dishes, look: restaurant.look, screen: first ?? null, hasTv, takesOrders });
  const place = changesTvs ? path.place : 'none';
  const pathProps = {
    path,
    playing: { menu, clock, profile },
    look: restaurant.look,
    screens: screens.map((screen) => ({ id: screen.id, name: screen.name, tvs: screen.links.length })),
    canReadPhotos: canReadMenuPhotos(),
    pairAddress: typedAddress(origin, '/pair'),
    checkAddress: typedAddress(origin, '/tv-check'),
  };
  // Asked once, while a TV is showing the menu. Someone who has already picked a special knows about it.
  const asksForSpecial = editsMenu && hasMenu && onAir > 0 && !restaurant.specialNudgeAnswered && !menu.special;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <p className={kicker}>{restaurant.city}</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[1.15] break-words">{restaurant.name}.</h1>
        {role === 'staff' ? <p className="mt-2 text-night-soft">You’re signed in as staff: you can take orders and payments, mark dishes sold out and edit the menu.</p> : null}
      </div>

      {takesOrders ? (
        <>
          <RightNowToday access={access} ordering={ordering} now={now} />
          {may(role, 'shifts.run') ? <ShiftStillOpen restaurant={restaurant} now={now} /> : null}
          {may(role, 'stock.record') ? <LowStockToday restaurant={restaurant} now={now} /> : null}
        </>
      ) : null}

      {asksForSpecial ? <SpecialNudge menu={menu} today={today} /> : null}

      {place === 'alone' || place === 'first' ? <GuidedPath {...pathProps} takesOrders={takesOrders} /> : null}

      {place === 'alone' ? null : (
        <>
          {hasMenu && editsMenu ? (
            <div className={`grid gap-5 ${asksForSpecial ? '' : 'md:grid-cols-2'}`}>
              {asksForSpecial ? null : <TodaysSpecial menu={menu} clock={clock} onSave={editMenuAction} />}
              <PricesCard menu={menu} onSave={editMenuAction} />
            </div>
          ) : null}

          {first && hasMenu && hasTv ? (
            <section aria-labelledby="live-title" className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <div className="rounded-card bg-night p-3 sm:p-4">
                <MenuPreview menu={menu} clock={clock} profile={profile} screen={{ name: first.name, layout: first.layout, theme: first.theme, language: first.language, timing: first.timing, readyNumbers: first.readyNumbers }} />
              </div>
              <div className={`${card} flex flex-col`}>
                <p className="flex items-center gap-2 font-brand-mono text-[0.8rem]">
                  <span aria-hidden="true" className={`size-2.5 rounded-full ${onAir > 0 ? 'animate-pulse bg-chutney' : 'bg-hairline'}`} />
                  {onAir > 0 ? `On air on ${onAir} ${onAir === 1 ? 'TV' : 'TVs'}` : 'No TV on air'}
                </p>
                <h2 id="live-title" className={`${heading} mt-2`}>
                  {onAir > 0 ? 'On your TVs now.' : 'How it will look on your TV.'}
                </h2>
                <p className="mt-2 text-night-soft">This is {first.name}, playing your menu as guests see it. It changes the moment you save a change.</p>
                <div className="mt-auto flex flex-wrap gap-3 pt-5">
                  <Link href="/studio/menu" className={quiet}>
                    Edit the menu
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                  <Link href="/studio/tvs" className={quiet}>
                    {changesTvs ? 'Manage TVs' : 'See TVs'}
                  </Link>
                </div>
              </div>
            </section>
          ) : null}

          <SoldOutCard menu={menu} today={today} />
        </>
      )}

      {place === 'folded' ? (
        <OpenLater
          className={card}
          summary={
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3">
              <span className="font-semibold underline underline-offset-4">Show your menu on a TV</span>
              <span className="text-sm text-night-soft">About 10 minutes, on any TV with an internet app.</span>
            </summary>
          }
        >
          <PathSteps {...pathProps} />
        </OpenLater>
      ) : null}
    </div>
  );
}

function TodaySkeleton() {
  return (
    <div className="space-y-8" aria-label="Loading">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="h-48 animate-pulse rounded-panel bg-page" />
      ))}
    </div>
  );
}

/** A TV's QR code used to land here with its pairing code; connecting a TV now lives on the TVs page. */
async function Today({ searchParams }: StudioPageProps) {
  const query = await searchParams;
  const code = typeof query.code === 'string' ? query.code.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) : '';
  if (code) redirect(`/studio/tvs?code=${code}`);
  return <TodayContent />;
}

/** The owner app's home: what needs doing now, what the TVs play and what's sold out, or the path to a first screen (MT-34). */
export default function StudioPage(props: StudioPageProps) {
  return (
    <OwnerFrame current="today">
      <Suspense fallback={<TodaySkeleton />}>
        <Today {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
