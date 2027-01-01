import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, heading, kicker } from '@/components/owner/ui';
import { formatIdentifier, formatPerson } from '@/features/accounts/identifier';
import { getAccountsRepository } from '@/features/accounts/repository';
import { PERSON_NAME_LETTERS } from '@/features/accounts/schema';
import { may } from '@/features/accounts/permissions';
import { requirePermission } from '@/features/accounts/session';
import { dishesWithoutCalories } from '@/features/menu/calories';
import { LISTED_WITHOUT_CALORIES } from '@/features/menu/components/calorie-flags';
import { getMenusRepository } from '@/features/menu/repository';
import { requestOrigin } from '@/lib/origin';
import { AddPersonForm, CancelInviteButton, FssaiSwitch, NamePerson, RemovePersonButton, RestaurantDetailsForm } from './restaurant-forms';

export const metadata: Metadata = {
  title: 'Restaurant',
  robots: { index: false, follow: false },
};

const ROLE_NAMES = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', kitchen: 'Kitchen', staff: 'Staff' } as const;

/** Their number or email, also when they have a name. */
const contactOf = ({ phone, email }: Pick<Parameters<typeof formatPerson>[0], 'phone' | 'email'>): string => formatPerson({ phone, email });

/** A link that opens the owner's own WhatsApp or email with the sign-in link written for them. They send it. */
function inviteLink(channel: 'phone' | 'email', destination: string, restaurant: string, signInUrl: string): { readonly href: string; readonly label: string } {
  const text = `You’ve been added to ${restaurant} on MenuOnTV. Sign in with this ${channel === 'phone' ? 'number' : 'email'} at ${signInUrl}`;
  if (channel === 'phone') return { href: `https://wa.me/${destination.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`, label: 'Send the link on WhatsApp' };
  return { href: `mailto:${destination}?subject=${encodeURIComponent(`Join ${restaurant} on MenuOnTV`)}&body=${encodeURIComponent(text)}`, label: 'Email them the link' };
}

async function RestaurantContent() {
  const { restaurant, role, user } = await requirePermission('/studio/restaurant', 'restaurant.see');
  const isOwner = may(role, 'restaurant.change');
  const [team, origin, menu] = await Promise.all([isOwner ? getAccountsRepository().team(restaurant.id) : null, requestOrigin(), isOwner ? getMenusRepository().get(restaurant.id, new Date()) : null]);
  const owners = team?.members.filter((member) => member.role === 'owner').length ?? 0;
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
            <p className="text-sm text-night-dim">Only an owner can change these.</p>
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
            <p className="mt-2 text-sm text-night-dim">Only an owner can change this. You can still add calories and allergens to dishes on the Menu tab.</p>
          </>
        )}
      </section>

      {team ? (
        <section aria-labelledby="people-title" className={card}>
          <h2 id="people-title" className={heading}>
            People.
          </h2>
          <p className="mt-2 max-w-[44rem] text-night-soft">Everyone here signs in with their own number or email. Staff can take orders and payments, mark dishes sold out and edit the menu. Owners can also change TVs, screens and people.</p>
          <ul className="mt-5 divide-y divide-hairline">
            {team.members.map((member) => (
              <li key={member.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold break-words">
                    {formatPerson(member)}
                    {member.userId === user.id ? <span className="ml-2 text-sm font-normal text-night-dim">(you)</span> : null}
                  </p>
                  <p className="text-sm break-words text-night-dim">
                    {ROLE_NAMES[member.role]}
                    {member.name ? `, ${contactOf(member)}` : ''}
                    {member.role === 'owner' && owners <= 1 ? ', the only one' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <NamePerson id={member.userId} name={member.name ?? null} contact={contactOf(member)} letters={PERSON_NAME_LETTERS} />
                  {member.role === 'owner' && owners <= 1 ? null : <RemovePersonButton userId={member.userId} who={formatPerson(member)} isSelf={member.userId === user.id} />}
                </div>
              </li>
            ))}
            {team.invites.map((invite) => {
              const share = inviteLink(invite.channel, invite.destination, restaurant.name, `${origin}/sign-in`);
              const label = formatIdentifier({ channel: invite.channel, value: invite.destination });
              return (
                <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-semibold break-words">{invite.name ?? label}</p>
                    <p className="text-sm break-words text-night-dim">
                      {ROLE_NAMES[invite.role]}
                      {invite.name ? `, ${label}` : ''}, joins when they first sign in
                    </p>
                    <a href={share.href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-chutney-deep underline underline-offset-4">
                      {share.label}
                    </a>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <NamePerson id={invite.id} name={invite.name ?? null} contact={label} letters={PERSON_NAME_LETTERS} />
                    <CancelInviteButton inviteId={invite.id} who={invite.name ?? label} />
                  </div>
                </li>
              );
            })}
          </ul>
          <h3 className="mt-6 font-display text-[1.2rem]">Add someone.</h3>
          <AddPersonForm letters={PERSON_NAME_LETTERS} />
        </section>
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
