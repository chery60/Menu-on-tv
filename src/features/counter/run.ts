import 'server-only';
import { randomUUID } from 'node:crypto';
import { getAccountsRepository, type TeamMember } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { removeCounter } from '@/features/orders/settings';
import { logger } from '@/lib/logger';
import { admit, claim, forgetCounter, givePin, leave, noteCut, pickingAt, pickOwn, tap, type Claim } from './book';
import type { CutDiscount, PinAnswer } from './contract';
import { isRight, makePin, randomPin, whyNot } from './pin';
import { getCounterRepository } from './repository';
import { clockText } from './words';

/** What happens at a shared counter (MT-118). Each step that decides something is one change to the restaurant's book, one at a time across all servers. */

/** Someone the owner has to help first. The message is for them. */
export class CounterError extends Error {}

export interface At {
  readonly restaurantId: string;
  readonly counterId: string;
}

const teamOf = async (restaurantId: string): Promise<readonly TeamMember[]> => (await getAccountsRepository().team(restaurantId)).members;

/** Checks four digits. The try is counted first, and the slow check runs without holding anyone else up. */
export async function enter({ restaurantId, counterId }: At, userId: string, typed: string, now: Date): Promise<PinAnswer> {
  const restaurant = await getAccountsRepository().restaurant(restaurantId);
  const since = (await teamOf(restaurantId)).find((member) => member.userId === userId)?.addedAt;
  const one = { id: randomUUID(), counterId, userId };
  const books = getCounterRepository();
  const claimed = await books.update(restaurantId, (book) => claim(book, one, since, now));
  if (claimed.kind !== 'check') return toAnswer(claimed, restaurant);
  const { pin, ifWrong } = claimed;
  const status = (await isRight(typed, pin)) && pin ? await books.update(restaurantId, (book) => admit(book, one, pin.id, now)) : null;
  if (status) return { status };
  if (ifWrong.kind !== 'wrong') logger.warn(`counter.${ifWrong.kind}`, { restaurantId, counterId });
  return toAnswer(ifWrong, restaurant);
}

const toAnswer = (refused: Exclude<Claim, { kind: 'check' }> | Extract<Claim, { kind: 'check' }>['ifWrong'], restaurant: Restaurant | null): PinAnswer =>
  refused.kind === 'wrong' ? { status: 'wrong', oneLeft: refused.oneLeft } : { status: refused.kind, until: clockText(refused.until, restaurant) };

const TOO_LATE = 'That took too long, or the owner made you a new PIN. Tap your name and start again.';

/** Their own PIN after the first one. Null when they are in; otherwise why not, in words. */
export async function choosePin({ restaurantId, counterId }: At, userId: string, pin: string, now: Date): Promise<string | null> {
  const books = getCounterRepository();
  const first = pickingAt(await books.book(restaurantId), counterId, userId, now);
  if (!first) return TOO_LATE;
  const why = whyNot(pin) ?? ((await isRight(pin, first)) ? 'That’s the PIN you were given. Pick one only you know.' : null);
  if (why) return why;
  const made = await makePin(pin);
  return (await books.update(restaurantId, (book) => pickOwn(book, counterId, userId, first.id, made, now))) ? null : TOO_LATE;
}

export const goOut = ({ restaurantId, counterId }: At): Promise<null> => getCounterRepository().update(restaurantId, (book) => [leave(book, counterId), null]);

export const stay = ({ restaurantId, counterId }: At, now: Date): Promise<null> => getCounterRepository().update(restaurantId, (book) => [tap(book, counterId, now), null]);

export const comeBack = ({ restaurantId, counterId }: At, discounts: readonly CutDiscount[], now: Date): Promise<null> => getCounterRepository().update(restaurantId, (book) => [noteCut(book, counterId, discounts, now), null]);

async function savePin(restaurantId: string, userId: string, pin: string, isFirst: boolean): Promise<void> {
  const team = await teamOf(restaurantId);
  const person = team.find((member) => member.userId === userId);
  if (!person) throw new CounterError('That person isn’t here any more.');
  if (!person.name) throw new CounterError(isFirst ? 'Give them a name first. The counter shows it.' : 'The counter shows your name, so you need one first. An owner adds it under Restaurant.');
  const made = await makePin(pin);
  const joined = new Map(team.map((member) => [member.userId, member.addedAt]));
  await getCounterRepository().update(restaurantId, (book) => [givePin(book, userId, made, isFirst, joined), null]);
}

/** A first PIN for an owner to pass on. It is given back once and can't be read again. The one before it stops working, also for someone who is in with it. */
export async function makeFirstPin(restaurantId: string, userId: string): Promise<string> {
  const pin = randomPin();
  await savePin(restaurantId, userId, pin, true);
  return pin;
}

/** Someone's own PIN, picked while signed in as themselves. */
export async function setOwnPin(restaurantId: string, userId: string, pin: string): Promise<void> {
  const why = whyNot(pin);
  if (why) throw new CounterError(why);
  await savePin(restaurantId, userId, pin, false);
}

/** Its key opens nothing from now on. */
export async function stopCounter(restaurantId: string, counterId: string): Promise<void> {
  await getOrderingRepository().update(restaurantId, (ordering) => removeCounter(ordering, counterId));
  await getCounterRepository().update(restaurantId, (book) => [forgetCounter(book, counterId), null]);
}
