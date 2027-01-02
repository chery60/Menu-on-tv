import Link from 'next/link';
import { textLink } from '@/components/owner/ui';
import { typedAddress } from '@/config/site';
import { currentAccess, DEMOS } from '@/features/accounts/session';
import { getMenusRepository } from '@/features/menu/repository';
import { tvStatus, type TvStatus } from '@/features/screens/status';
import { requestOrigin } from '@/lib/origin';
import { connectedTvs } from '../connected-tvs';
import { demoTv } from '../demo-tv';
import { HandOver } from './hand-over';
import { RenameDemo } from './rename-demo';

/** How long after it was made a demo is still on its way to the TV. */
const JUST_MADE_MS = 60_000;

function tvText(tv: TvStatus | null, isComing: boolean): string {
  if (!tv) return 'No demo TV yet. Connect it in Demos.';
  if (!tv.online) return `Demo TV: ${tv.text.toLowerCase()}.`;
  return isComing ? 'On your demo TV in a few seconds.' : 'Your demo TV is on.';
}

/**
 * On every page of a rep's demo, and for nobody else (MT-35): whose demo it is, how the demo TV is doing, and the one way
 * out. Handing over can't be taken back, so its button is up here and not under the thumb.
 */
export async function DemoBand() {
  const access = await currentAccess();
  if (access?.role !== 'rep' || !access.restaurant) return null;
  const { id, name, createdAt, outlets } = access.restaurant;
  const now = new Date();
  const [mine, tvs, menu, origin] = await Promise.all([demoTv(access.user.id, now.getTime()), connectedTvs(id), getMenusRepository().get(id, now), requestOrigin()]);
  const isComing = menu.categories.length > 0 && now.getTime() - Date.parse(createdAt) < JUST_MADE_MS;
  return (
    <section aria-label="This demo" className="-mx-4 -mt-6 mb-6 border-b border-hairline bg-page px-4 pt-2 pb-1 sm:-mx-6 sm:-mt-10 sm:mb-8 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <RenameDemo draftId={id} name={name} />
        <HandOver draftId={id} name={name} signIn={typedAddress(origin, '/sign-in')} now={now.getTime()} timeZone={outlets[0].timeZone} tvs={tvs.map(({ lastSeenAt, ...tv }) => ({ ...tv, status: tvStatus(lastSeenAt, now.getTime()) }))} />
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <p className="flex min-w-0 items-center gap-2 text-night-soft">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${mine?.online ? 'bg-chutney' : 'bg-hairline'}`} />
          {tvText(mine, isComing)}
        </p>
        <Link href={DEMOS} className={`${textLink} inline-flex min-h-11 shrink-0 items-center`}>
          All demos
        </Link>
      </div>
    </section>
  );
}
