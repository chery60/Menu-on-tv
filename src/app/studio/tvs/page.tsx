import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { OpenLater } from '@/components/owner/open-later';
import { card, heading, kicker } from '@/components/owner/ui';
import { newScreenLook } from '@/features/accounts/schema';
import { may } from '@/features/accounts/permissions';
import { requirePermission, type RestaurantAccess } from '@/features/accounts/session';
import { screenProfile } from '@/features/menu/to-screen';
import { MenuPreview } from '@/features/menu/components/menu-preview';
import { getMenusRepository } from '@/features/menu/repository';
import type { Menu } from '@/features/menu/schema';
import type { PickerMenu } from '@/features/onboarding/components/look-picker';
import { entryText } from '@/features/plays/components/words';
import { countPlays } from '@/features/plays/plays-report';
import { DEFAULT_TIMING } from '@/features/screen/loop';
import { LAYOUTS, THEMES } from '@/features/screen/types';
import { ConnectSteps } from '@/features/screens/components/connect-steps';
import { ConnectTvForm, CreateScreenForm, RemoveScreenButton, ScreenSettingsForm, TvLinkActions } from '@/features/screens/components/studio-forms';
import { getScreensRepository } from '@/features/screens/repository';
import type { Screen } from '@/features/screens/schema';
import { describeSlide, tvStatus } from '@/features/screens/status';
import { ReadyNumbersSwitch } from '@/features/pickup/components/ready-switches';
import { typedAddress } from '@/config/site';
import { localClock } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import { requestOrigin } from '@/lib/origin';
import { setReadyNumbersAction } from '../pickup/actions';

export const metadata: Metadata = {
  title: 'TVs',
  robots: { index: false, follow: false },
};

interface TvsPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const layoutName = (id: string) => LAYOUTS.find((layout) => layout.id === id)?.name ?? id;
const themeName = (id: string) => THEMES.find((theme) => theme.id === id)?.name ?? id;
/** Dishes guests can see that still have no Hindi name (MT-28). */
const withoutHindi = (menu: Menu): number => menu.categories.flatMap((category) => category.items).filter((item) => !item.hidden && !item.nameHi.trim()).length;

function ScreenCard({ screen, isOwner, canLink, now, playing }: { readonly screen: Screen; readonly isOwner: boolean; readonly canLink: boolean; readonly now: number; readonly playing: PickerMenu }) {
  const timing = screen.timing ?? DEFAULT_TIMING;
  const missingHindi = withoutHindi(playing.menu);
  return (
    <li className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-display text-[1.35rem] leading-tight">{screen.name}</h3>
        <p className={kicker}>
          {layoutName(screen.layout)}, {themeName(screen.theme)}
          {screen.language !== 'en' ? ', with Hindi' : ''}. Menu pages {timing.menuSeconds} s, promos {timing.promoSeconds} s.
        </p>
      </div>
      <details className="mt-4">
        <summary className="flex h-11 cursor-pointer items-center text-sm font-semibold underline underline-offset-4">Preview what it plays</summary>
        <div className="mt-3 max-w-[40rem] rounded-card bg-night p-3">
          <MenuPreview menu={playing.menu} clock={playing.clock} profile={playing.profile} screen={{ name: screen.name, layout: screen.layout, theme: screen.theme, language: screen.language, timing, readyNumbers: screen.readyNumbers }} />
        </div>
        <p className="mt-2 text-sm text-night-soft">The same loop, at the same moment, as every TV on this screen. Categories with set times show only during them.</p>
      </details>
      <h4 className={`${kicker} mt-5`}>TVs showing this screen</h4>
      {screen.links.length === 0 ? (
        <p className="mt-2 text-night-soft">No TVs yet. Connect one with a code above.</p>
      ) : (
        <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
          {screen.links.map((link) => {
            const status = tvStatus(link.lastSeenAt, now);
            const showing = status.online ? describeSlide(link.lastSlide) : null;
            return (
              <li key={link.id} className="grid gap-3 py-4 sm:grid-cols-[1fr_auto] sm:items-start">
                <div>
                  <p className="font-semibold">{link.label}</p>
                  <p className="mt-1 flex items-center gap-2 text-sm">
                    <span aria-hidden="true" className={`size-2.5 rounded-full ${status.online ? 'bg-chutney' : 'bg-hairline'}`} />
                    {showing ? `${status.text}, showing ${showing}` : status.text}
                  </p>
                </div>
                {isOwner ? <TvLinkActions canLink={canLink} screenId={screen.id} linkId={link.id} label={link.label} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      {isOwner ? (
        <>
          <ul className="mt-3 border-b border-hairline">
            <ReadyNumbersSwitch screenId={screen.id} on={screen.readyNumbers ?? false} action={setReadyNumbersAction} />
          </ul>
          <OpenLater className="mt-3" summary={<summary className="flex h-11 cursor-pointer items-center text-sm font-semibold underline underline-offset-4">Change how it looks, its timing or its name</summary>}>
            <div className="mt-4">
              <ScreenSettingsForm playing={playing} screenId={screen.id} name={screen.name} layout={screen.layout} theme={screen.theme} language={screen.language} missingHindi={missingHindi} timing={screen.timing} />
            </div>
          </OpenLater>
          <div className="mt-3">
            <RemoveScreenButton screenId={screen.id} name={screen.name} />
          </div>
        </>
      ) : null}
    </li>
  );
}

/** The way to the report (MT-31). A count that can't be read leaves its number off; it never stops the TVs tab. */
async function PlayedRow({ access, now }: { readonly access: RestaurantAccess; readonly now: Date }) {
  const plays = await countPlays(access, now).catch((error: unknown) => {
    logger.error('plays.count_failed', error, { restaurantId: access.restaurant.id });
    return null;
  });
  return (
    <Link href="/studio/tvs/plays" className="flex min-h-16 items-center justify-between gap-4 border border-hairline bg-page px-5 py-3 hover:bg-telly-soft sm:px-7">
      <span className="min-w-0">
        <span className="block font-semibold">What your TVs played</span>
        <span className="block text-sm text-night-soft">{entryText(plays)}</span>
      </span>
      <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
    </Link>
  );
}

async function TvsContent({ searchParams }: TvsPageProps) {
  const query = await searchParams;
  const initialCode = typeof query.code === 'string' ? query.code.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) : '';
  const access = await requirePermission(initialCode ? `/studio/tvs?code=${initialCode}` : '/studio/tvs', 'tvs.see');
  const { restaurant, role } = access;
  const now = new Date();
  const [screens, menu, origin] = await Promise.all([getScreensRepository().listScreens(restaurant.id), getMenusRepository().get(restaurant.id, now), requestOrigin()]);
  const isOwner = may(role, 'tvs.change');
  // A rep connects TVs by their code only: a link would still show the menu after the handover (MT-35).
  const canLink = may(role, 'tvs.link');
  const playing: PickerMenu = { menu, clock: localClock(now, restaurant.outlets[0].timeZone), profile: screenProfile(restaurant) };

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <p className={kicker}>{restaurant.name}</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Your TVs.</h1>
        <p className="mt-2 max-w-[44rem] text-night-soft">Connect the TV in your shop, then choose how your menu looks on it.</p>
      </div>

      {isOwner ? (
        <section aria-labelledby="connect-title" className={`${card} ${initialCode ? 'border-chilli' : ''}`}>
          <h2 id="connect-title" className={heading}>
            Connect a TV.
          </h2>
          <ConnectSteps pairAddress={typedAddress(origin, '/pair')} checkAddress={typedAddress(origin, '/tv-check')} />
          {initialCode ? <p className="mt-5 font-semibold">Connect only a TV in front of you that shows this same code.</p> : null}
          <div className="mt-5">
            {role === 'rep' ? (
              <p className="mb-4 border-l-4 border-chilli bg-masala-soft p-4">
                Only the shop’s own TV goes here. It stays with {restaurant.name}. Your demo TV goes in <strong>Demos</strong>.
              </p>
            ) : null}
            <ConnectTvForm screens={screens.map(({ id, name, links }) => ({ id, name, tvs: links.length }))} initialCode={initialCode} />
          </div>
        </section>
      ) : (
        <p className={`${card} text-night-soft`}>{access.counterId ? 'An owner connects TVs and changes screens on their own phone.' : 'Only an owner can connect TVs or change screens. Ask the owner if a TV needs setting up.'}</p>
      )}

      <section aria-labelledby="screens-title" className="space-y-4">
        <h2 id="screens-title" className={heading}>
          Screens.
        </h2>
        {screens.length === 0 ? (
          <p className="text-night-soft">{canLink ? 'No screens yet. Connect a TV above, or add a screen below to get a link for it.' : isOwner ? 'No screens yet. Connect a TV above.' : 'No screens yet.'}</p>
        ) : (
          <ul className="space-y-6">
            {screens.map((screen) => (
              <ScreenCard key={screen.id} screen={screen} isOwner={isOwner} canLink={canLink} now={now.getTime()} playing={playing} />
            ))}
          </ul>
        )}
      </section>

      {may(role, 'tvs.plays') ? (
        <Suspense fallback={<div className="h-16 animate-pulse bg-page" />}>
          <PlayedRow access={access} now={now} />
        </Suspense>
      ) : null}

      {canLink ? (
        <OpenLater className={card} summary={<summary className="flex h-11 cursor-pointer items-center font-semibold underline underline-offset-4">Other ways to connect a TV</summary>}>
          <p className="mt-3 max-w-[44rem] text-night-soft">Make a screen and get its link, for a TV where typing a long link is easier than a code, or for a computer driving a TV.</p>
          <div className="mt-5">
            <CreateScreenForm playing={playing} look={newScreenLook(restaurant.look, screens.length)} />
          </div>
        </OpenLater>
      ) : null}
    </div>
  );
}

/** Connect TVs, see which are on air, and change what each screen plays. */
export default function TvsPage(props: TvsPageProps) {
  return (
    <OwnerFrame current="tvs">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-panel bg-page" aria-label="Loading" />}>
        <TvsContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
