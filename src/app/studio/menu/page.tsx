import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { textLink } from '@/components/owner/ui';
import { requirePermission } from '@/features/accounts/session';
import { screenProfile } from '@/features/menu/to-screen';
import { MenuEditor } from '@/features/menu/components/menu-editor';
import { canReadMenuPhotos } from '@/features/menu/photo-reader';
import { getMenusRepository } from '@/features/menu/repository';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getScreensRepository } from '@/features/screens/repository';
import { localClock } from '@/lib/local-date';

export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
};

/** What the preview looks like before the owner has a screen: the most common choice. */
const DEFAULT_PREVIEW = { name: 'A Split screen', layout: 'split', theme: 'paper', language: 'en' } as const;

async function MenuContent({ searchParams }: PageProps<'/studio/menu'>) {
  const { restaurant, role } = await requirePermission('/studio/menu', 'menu.edit');
  const { calories } = await searchParams;
  const now = new Date();
  const [menu, screens, ordering] = await Promise.all([getMenusRepository().get(restaurant.id, now), getScreensRepository().listScreens(restaurant.id), getOrderingRepository().get(restaurant.id)]);
  const [first] = screens;
  return (
    <MenuEditor
      initialMenu={menu}
      clock={localClock(now, restaurant.outlets[0].timeZone)}
      profile={screenProfile(restaurant)}
      addingCalories={calories !== undefined}
      previewScreen={first ? { name: first.name, layout: first.layout, theme: first.theme, language: first.language, timing: first.timing, readyNumbers: first.readyNumbers } : DEFAULT_PREVIEW}
      canReadPhotos={canReadMenuPhotos()}
      // A rep who chose "Photograph their menu" has an owner waiting (MT-35).
      startsImporting={role === 'rep' && menu.categories.length === 0}
      beside={
        // Stock moves with orders, so it waits for them (MT-116).
        ordering.mode === 'off' ? null : (
          <Link href="/studio/stock" className={`${textLink} -mb-2.5 inline-flex min-h-11 items-center px-1`}>
            Stock
          </Link>
        )
      }
    />
  );
}

export default function MenuPage(props: PageProps<'/studio/menu'>) {
  return (
    <OwnerFrame current="menu">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-panel bg-page" aria-label="Loading the menu" />}>
        <MenuContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
