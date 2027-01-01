'use server';

import { z } from 'zod';
import { formatIdentifier, parseIdentifier } from '@/features/accounts/identifier';
import { getAccountsRepository, type AddPersonResult } from '@/features/accounts/repository';
import { GIVEN_ROLES } from '@/features/accounts/roles';
import { personNameSchema, restaurantInputSchema } from '@/features/accounts/schema';
import type { ActionState } from '../action-state';
import { failed, guarded } from '../guard';

/** The restaurant's details and the people who can use MenuOnTV for it. Owners only. */

const id = z.string().min(1).max(64);
const NEEDS_AN_OWNER = 'A restaurant needs at least one owner. Make someone else an owner first.';

export async function updateRestaurantAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return guarded('restaurant.change', 'restaurant.update_failed', async ({ restaurant }) => {
    const parsed = restaurantInputSchema.safeParse({ name: form.get('name'), city: form.get('city'), tagline: form.get('tagline') ?? '' });
    if (!parsed.success) return failed(parsed.error.issues[0]?.message ?? 'Check the form and try again.');
    await getAccountsRepository().updateRestaurant(restaurant.id, parsed.data, new Date());
    return { status: 'ok', message: 'Saved. Your TVs show the new name at their next slide.' };
  });
}

export async function addPersonAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return guarded('restaurant.change', 'restaurant.add_person_failed', async ({ restaurant }) => {
    const identifier = parseIdentifier(String(form.get('identifier') ?? ''));
    // shortcut: 'staff' too, which today's form still sends; drop it when Design's form with the four jobs is in.
    const role = z.enum([...GIVEN_ROLES, 'staff']).safeParse(form.get('role'));
    if (!identifier) return failed('Enter their 10-digit mobile number or email address.');
    if (!role.success) return failed('Choose what they can do.');
    const typedName = form.get('name');
    const name = personNameSchema.optional().safeParse(typedName === null || typedName === '' ? undefined : typedName);
    if (!name.success) return failed(name.error.issues[0].message);
    const who = name.data ?? formatIdentifier(identifier);
    const messages: Readonly<Record<AddPersonResult, ActionState>> = {
      added: { status: 'ok', message: `${who} can now use MenuOnTV for ${restaurant.name}.` },
      invited: { status: 'ok', message: `Added. When ${who} signs in to MenuOnTV, they join ${restaurant.name}. Send them the link on WhatsApp.` },
      already: failed(`${who} is already on your team.`),
    };
    return messages[await getAccountsRepository().addPerson(restaurant.id, identifier, role.data, new Date(), name.data)];
  });
}

/**
 * Changes someone's name, what they are, or both: what isn't sent stays. `id`: a member's user id, or an invite's id.
 * It counts from their next tap. What is recorded already keeps the name it has (MT-118).
 */
export async function changePersonAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return guarded('restaurant.change', 'restaurant.change_person_failed', async ({ restaurant }) => {
    const personId = id.safeParse(form.get('id'));
    const name = personNameSchema.optional().safeParse(form.get('name') ?? undefined);
    const role = z.enum(GIVEN_ROLES).optional().safeParse(form.get('role') ?? undefined);
    if (!personId.success) return failed('Choose who to change.');
    if (!name.success) return failed(name.error.issues[0].message);
    if (!role.success) return failed('Choose what they can do.');
    const result = await getAccountsRepository().changePerson(restaurant.id, personId.data, { name: name.data, role: role.data });
    if (result === 'last-owner') return failed(NEEDS_AN_OWNER);
    return result === 'changed' ? { status: 'ok', message: 'Saved. Old bills keep the name from that day.' } : failed('They’re not on your team any more.');
  });
}

export async function removePersonAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return guarded('restaurant.change', 'restaurant.remove_person_failed', async ({ restaurant }) => {
    const userId = id.safeParse(form.get('userId'));
    if (!userId.success) return failed('Choose someone to remove.');
    const result = await getAccountsRepository().removePerson(restaurant.id, userId.data);
    if (result === 'last-owner') return failed(NEEDS_AN_OWNER);
    return result === 'removed' ? { status: 'ok', message: 'Removed. They can no longer change your menu or TVs.' } : failed('They were already removed.');
  });
}

/** Calories and allergens on every TV (MT-29). Owners only; staff can still type calories and allergens in the menu. */
export async function setFssaiAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return guarded('restaurant.change', 'restaurant.fssai_failed', async ({ restaurant }) => {
    const on = form.get('fssai') === 'true';
    if (!(await getAccountsRepository().setFssai(restaurant.id, on, new Date()))) return failed('Something went wrong. Try again.');
    return { status: 'ok', message: on ? 'Calories and allergens are on your TVs.' : 'Calories and allergens are off your TVs. They stay in your menu.' };
  });
}

export async function cancelInviteAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return guarded('restaurant.change', 'restaurant.cancel_invite_failed', async ({ restaurant }) => {
    const inviteId = id.safeParse(form.get('inviteId'));
    if (!inviteId.success) return failed('Choose an invite.');
    return (await getAccountsRepository().cancelInvite(restaurant.id, inviteId.data)) ? { status: 'ok', message: 'Invite cancelled.' } : failed('That invite was already cancelled.');
  });
}
