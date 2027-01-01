import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { heading } from '@/components/owner/ui';
import { typedAddress } from '@/config/site';
import { getRepsRepository } from '@/features/accounts/reps';
import { currentAccess, DEMOS } from '@/features/accounts/session';
import { DemoList } from '@/features/demos/components/demo-list';
import { DemoTv } from '@/features/demos/components/demo-tv';
import { NewDemo } from '@/features/demos/components/new-demo';
import { demoTv } from '@/features/demos/demo-tv';
import { canReadMenuPhotos } from '@/features/menu/photo-reader';
import { ago } from '@/features/screens/status';
import { requestOrigin } from '@/lib/origin';

export const metadata: Metadata = {
  title: 'Demos',
  robots: { index: false, follow: false },
};

async function Demos({ searchParams }: PageProps<'/studio/demos'>) {
  const [access, query] = await Promise.all([currentAccess(), searchParams]);
  const code = typeof query.code === 'string' ? query.code.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) : '';
  if (!access) redirect(`/sign-in?next=${encodeURIComponent(code ? `${DEMOS}?code=${code}` : DEMOS)}`);
  const { user, restaurant } = access;
  // Anyone else has a shop of their own to look after.
  if (!user.rep) redirect('/studio');
  const now = new Date().getTime();
  const [drafts, tv, origin] = await Promise.all([getRepsRepository().drafts(user.id), demoTv(user.id, now), requestOrigin()]);
  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <h1 className="font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Demos.</h1>
        <p className="mt-2 text-night-soft">Show an owner their menu on a TV in a minute.</p>
        <div className="mt-5">
          <NewDemo canReadPhotos={canReadMenuPhotos()} />
        </div>
      </div>
      <DemoTv tv={tv} pairAddress={typedAddress(origin, '/pair')} initialCode={code} />
      <section aria-labelledby="open-demos">
        <h2 id="open-demos" className={heading}>
          Open demos
        </h2>
        {drafts.length === 0 ? (
          <p className="mt-2 text-night-soft">No demos yet. Start one in a shop.</p>
        ) : (
          <>
            <DemoList demos={drafts.map(({ id, name, createdAt }) => ({ id, name, age: ago(now - Date.parse(createdAt)).replace(' ago', ' old'), isOnTv: id === restaurant?.id && tv?.online === true }))} />
            <p className="mt-3 text-sm text-night-soft">A demo you don’t hand over is deleted after 7 days.</p>
          </>
        )}
      </section>
    </div>
  );
}

/** Where a rep starts, in a shop (MT-35). Nobody else sees it. */
export default function DemosPage(props: PageProps<'/studio/demos'>) {
  return (
    <OwnerFrame current="demos">
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading your demos" />}>
        <Demos {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
