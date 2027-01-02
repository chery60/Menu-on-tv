import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, heading, kicker } from '@/components/owner/ui';
import { formatIdentifier, formatPerson } from '@/features/accounts/identifier';
import { OwnPin } from '@/features/accounts/components/own-pin';
import { People } from '@/features/accounts/components/people';
import type { Person } from '@/features/accounts/components/people-list';
import { getAccountsRepository, type TeamMember } from '@/features/accounts/repository';
import { may } from '@/features/accounts/permissions';
import { requirePermission } from '@/features/accounts/session';
import { loadPins } from '@/features/counter/studio';
import { dishesWithoutCalories } from '@/features/menu/calories';
import { LISTED_WITHOUT_CALORIES } from '@/features/menu/components/calorie-flags';
import { getMenusRepository } from '@/features/menu/repository';
import { requestOrigin } from '@/lib/origin';
import { newPinAction, pickMyPinAction } from '../counter/actions';
import { addAtCounterAction, addPersonAction, cancelInviteAction, changePersonAction, removePersonAction } from './actions';
import { FssaiSwitch, RestaurantDetailsForm } from './restaurant-forms';

export const metadata: Metadata = {
  title: 'Restaurant',
  robots: { index: false, follow: false },
};

/** Their number or email. Null for someone who is only at the counter. */
const contactOf = ({ phone, email }: Pick<TeamMember, 'phone' | 'email'>): string | null => (phone || email ? formatPerson({ phone, email }) : null);

/** A link that opens the owner's own WhatsApp or email with the sign-in link written for them. They send it. */
function inviteLink(channel: 'phone' | 'email', destination: string, restaurant: string, signInUrl: string): { readonly href: string; readonly label: string } {
  const text = `You’ve been added to ${restaurant} on MenuOnTV. Sign in with this ${channel === 'phone' ? 'number' : 'email'} at ${signInUrl}`;
  if (channel === 'phone') return { href: `https://wa.me/${destination.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`, label: 'Send the link on WhatsApp' };
  return { href: `mailto:${destination}?subject=${encodeURIComponent(`Join ${restaurant} on MenuOnTV`)}&body=${encodeURIComponent(text)}`, label: 'Email them the link' };
}

async function RestaurantContent() {
  const access = await requirePermission('/studio/restaurant', 'restaurant.see');
  const { restaurant, role, user } = access;
  const isOwner = may(role, 'restaurant.change');
  const [team, pins, origin, menu] = await Promise.all([isOwner ? getAccountsRepository().team(restaurant.id) : null, loadPins(access, new Date()), requestOrigin(), isOwner ? getMenusRepository().get(restaurant.id, new Date()) : null]);
  const people: readonly Person[] = team
    ? [
        ...team.members.map((member) => ({ userId: member.userId, name: member.name ?? null, job: member.role, contact: contactOf(member), isYou: member.userId === user.id, pin: pins?.[member.userId]?.pin ?? ('none' as const), trouble: pins?.[member.userId]?.trouble })),
        ...team.invites.map(({ id, name, role: job, channel, destination }) => ({ userId: id, name: name ?? null, job, contact: formatIdentifier({ channel, value: destination }), isYou: false, pin: 'none' as const, invite: inviteLink(channel, destination, restaurant.name, `${origin}/sign-in`) })),
      ]
    : [];
  // On a shared counter an owner is in with a PIN, which isn't enough for these.
  const whoCan = access.counterId ? 'An owner can change this on their own phone.' : 'Only an owner can change this.';
  const noCalories = menu ? dishesWithoutCalories(menu) : [];

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <p className={kicker}>{restaurant.name}</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Restaurant.</h1>
      </div>

      <section aria-labelledby="details-title" className={card}>
        <h2 id="details-title" className={heading}>
          Details.
        </h2>
        {isOwner ? (
          <RestaurantDetailsForm name={restaurant.name} city={restaurant.city} tagline={restaurant.tagline} />
        ) : (
          <dl className="mt-4 space-y-3">
            <div>
              <dt className="text-sm font-semibold text-night-dim">Name</dt>
              <dd className="font-semibold">{restaurant.name}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-night-dim">Area and city</dt>
              <dd>{restaurant.city}</dd>
            </div>
            <p className="text-sm text-night-dim">{whoCan}</p>
          </dl>
        )}
      </section>

      <section aria-labelledby="fssai-title" className={card}>
        <h2 id="fssai-title" className={heading}>
          Calories and allergens.
        </h2>
        {isOwner ? (
          <FssaiSwitch on={restaurant.fssai} missingCount={noCalories.length} missing={noCalories.slice(0, LISTED_WITHOUT_CALORIES).map(({ id, name }) => ({ id, name }))} />
        ) : (
          <>
            <dl className="mt-4">
              <dt className="text-sm font-semibold text-night-dim">Show calories and allergens on your TVs (FSSAI)</dt>
              <dd className="font-semibold">{restaurant.fssai ? 'On' : 'Off'}</dd>
            </dl>
            <p className="mt-2 text-sm text-night-dim">{whoCan}
              {may(role, 'menu.edit') ? ' You can still add calories and allergens to dishes on the Menu tab.' : ''}</p>
          </>
        )}
      </section>

      {team ? (
        <section aria-labelledby="people-title" className={card}>
          <h2 id="people-title" className={heading}>
            People.
          </h2>
          <p className="mt-2 max-w-[44rem] text-night-soft">Everyone who works here. Tap someone to change their name, what they do or their PIN.</p>
          <People people={people} actions={{ addPersonAction, addAtCounterAction, changePersonAction, removePersonAction, cancelInviteAction, newPinAction, pickMyPinAction }} />
        </section>
      ) : access.name && !access.counterId ? (
        <OwnPin pick={pickMyPinAction} />
      ) : null}
    </div>
  );
}

export default function RestaurantPage() {
  return (
    <OwnerFrame current="restaurant">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-panel bg-page" aria-label="Loading" />}>
        <RestaurantContent />
      </Suspense>
    </OwnerFrame>
  );
}
