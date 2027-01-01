'use client';

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { GuestDish, GuestMenu, GuestTable, OrderRefusal } from '../../contract';
import type { OrderService } from '../../schema';
import { addLine, plural, priceCart, removeProblems, rupees, setNote, setQuantity, takeOne, toOrder, type Cart, type CartLine, type PricedCart } from './cart';
import { newOrderSecret, placeOrder, recoverOrder } from './order-api';
import type { Visit } from './phone-storage';

export interface Problem {
  readonly kind: OrderRefusal['kind'] | 'other';
  readonly message: string;
  readonly itemId?: string;
  readonly totalPaise?: number;
}

export interface Placed {
  readonly secret: string;
  readonly number: number;
  readonly totalPaise: number;
  /**
   * The cart was changed after a try whose reply was lost, and that first try is the order.
   * shortcut: told by the total, so a swap at the same price is missed; compare the dishes if that ever matters.
   */
  readonly earlier: boolean;
}

export interface Ordering {
  readonly menu: GuestMenu;
  readonly cart: Cart;
  readonly priced: PricedCart;
  /** What placing the order will cost: the menu's total, or the new one the kitchen answered with. */
  readonly totalPaise: number;
  readonly service: OrderService | null;
  readonly table: GuestTable | null;
  readonly pickupName: string;
  readonly problem: Problem | null;
  /** Why the guest has to choose again: what they picked was turned off or removed since. */
  readonly lost: string | null;
  readonly sending: boolean;
  /** The last change, for screen readers. */
  readonly said: string;
  add(dish: GuestDish, line: Pick<CartLine, 'size' | 'quantity' | 'note'>): void;
  takeOne(dish: GuestDish): void;
  setQuantity(key: string, quantity: number): void;
  setNote(key: string, note: string): void;
  removeProblems(): void;
  /** Null asks again. */
  chooseService(service: OrderService | null): void;
  chooseTable(tableId: string): void;
  setPickupName(name: string): void;
  place(): void;
}

interface Options {
  readonly base: string;
  readonly menu: GuestMenu;
  readonly refresh: () => Promise<void>;
  readonly start: () => Visit;
  /** Keeps the visit on the phone; a kiosk keeps nothing. */
  readonly keep?: (visit: Visit) => void;
  readonly onPlaced: (placed: Placed) => void;
}

function chosenService(menu: GuestMenu, visit: Visit): OrderService | null {
  if (visit.service && menu.services.includes(visit.service)) return visit.service;
  if (menu.services.length === 1) return menu.services[0] ?? null;
  // Someone who scanned the code on a table is sitting at it.
  return menu.table && menu.services.includes('dine-in') ? 'dine-in' : null;
}

function lostChoice(menu: GuestMenu, visit: Visit, table: GuestTable | null): string | null {
  if (visit.service && !menu.services.includes(visit.service)) return visit.service === 'takeaway' ? 'We aren’t taking takeaway orders right now.' : 'We aren’t taking table orders right now.';
  return visit.service === 'dine-in' && visit.tableId && !table ? 'That table isn’t taking orders any more. Pick yours again.' : null;
}

const DEARER: Problem = { kind: 'total', message: 'Prices changed while you were choosing. Check the new total, then order.' };

/** One guest's order, from an empty cart to a number: shared by the phone and the kiosk. */
export function useOrdering({ base, menu, refresh, start, keep, onPlaced }: Options): Ordering {
  const [visit, setVisit] = useState(start);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState('');
  const latest = useRef(visit);
  const alive = useRef(false);
  const busy = useRef(false);

  const isOpen = menu.ordering.open;
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen && (problem?.kind === 'busy' || problem?.kind === 'closed')) setProblem(null);
  }

  const priced = useMemo(() => priceCart(visit.cart, menu), [visit.cart, menu]);
  const { chosenPaise } = visit;
  // A happy hour ended or a price went up. Nobody pays that without being told.
  const isDearer = !sending && chosenPaise !== undefined && priced.totalPaise > chosenPaise;
  const shown = problem ?? (isDearer ? DEARER : null);
  const service = chosenService(menu, visit);
  const table = menu.table ?? menu.tables.find((candidate) => candidate.id === visit.tableId) ?? null;
  const totalPaise = problem?.totalPaise ?? priced.totalPaise;

  const change = useCallback(
    (changes: Partial<Visit>): void => {
      latest.current = { ...latest.current, ...changes };
      setVisit(latest.current);
      keep?.(latest.current);
    },
    [keep],
  );

  const changeCart = (cart: Cart, note: (after: PricedCart) => string): void => {
    const after = priceCart(cart, menu);
    // What was added or taken off counts at today's prices, so only the dishes from before can have gone up.
    change({ cart, chosenPaise: cart.length === 0 ? undefined : (chosenPaise ?? priced.totalPaise) + after.totalPaise - priced.totalPaise });
    setProblem(null);
    setSaid(`${note(after)} ${plural(after.dishes, 'dish', 'dishes')}, ${rupees(after.totalPaise)}.`);
  };

  // Seen at a lower price since, so that is the one to hold it to. Without a sold-out dish it costs less, but not for long.
  const isCheaper = visit.cart.length > 0 && !priced.blocked && priced.totalPaise < (chosenPaise ?? Infinity);
  useEffect(() => {
    if (isCheaper) change({ chosenPaise: priced.totalPaise });
  }, [change, isCheaper, priced.totalPaise]);

  const finish = useCallback(
    (placed: Placed): void => {
      change({ cart: [], attempt: null, chosenPaise: undefined });
      setProblem(null);
      onPlaced(placed);
    },
    [change, onPlaced],
  );

  const recovered = useEffectEvent((attempt: string, number: number, paise: number) => finish({ secret: attempt, number, totalPaise: paise, earlier: paise !== priced.totalPaise }));
  // An order that was sent just before the page closed or reloaded may have been made.
  useEffect(() => {
    alive.current = true;
    const { attempt } = latest.current;
    if (attempt && !busy.current) {
      busy.current = true;
      void recoverOrder(attempt).then((result) => {
        busy.current = false;
        if (!alive.current) return;
        if (result?.kind === 'placed') recovered(attempt, result.number, result.totalPaise);
        else if (!result) change({ attempt: null });
      });
    }
    return () => {
      alive.current = false;
    };
  }, [change]);

  const place = async (): Promise<void> => {
    if (busy.current || !service || priced.lines.length === 0) return;
    busy.current = true;
    setSending(true);
    setProblem(null);
    const retry = latest.current.attempt !== null;
    const secret = latest.current.attempt ?? newOrderSecret();
    // Saved before it is sent, so a lost reply or a reload can't turn into a second order.
    change({ attempt: secret, chosenPaise: totalPaise });
    const order = toOrder(visit.cart, {
      secret,
      service,
      tableId: service === 'dine-in' ? (table?.id ?? null) : null,
      pickupName: service === 'takeaway' ? visit.pickupName.trim() : '',
      seenTotalPaise: totalPaise,
    });
    const result = await placeOrder(base, order, retry);
    busy.current = false;
    if (!alive.current) return;
    setSending(false);
    if (result.kind === 'placed') return finish({ secret, number: result.number, totalPaise: result.totalPaise, earlier: result.totalPaise !== totalPaise });
    if (result.kind === 'unsure') return setProblem({ kind: 'other', message: result.message });
    change({ attempt: null });
    if (result.kind === 'refused') setProblem(result.refusal);
    else if (result.kind === 'invalid') setProblem({ kind: 'other', message: result.message });
    await refresh();
  };

  return {
    menu,
    cart: visit.cart,
    priced,
    totalPaise,
    service,
    table,
    pickupName: visit.pickupName,
    problem: shown,
    lost: lostChoice(menu, visit, table),
    sending,
    said,
    add: (dish, line) => changeCart(addLine(visit.cart, { itemId: dish.id, name: dish.name, ...line }), () => `${dish.name} added.`),
    takeOne: (dish) => changeCart(takeOne(visit.cart, dish.id), () => `One ${dish.name} removed.`),
    setQuantity: (key, quantity) => changeCart(setQuantity(visit.cart, key, quantity), () => 'Order changed.'),
    setNote: (key, note) => changeCart(setNote(visit.cart, key, note.trim()), () => (note.trim() ? 'Note saved.' : 'Note removed.')),
    removeProblems: () => changeCart(removeProblems(visit.cart, priced).filter((line) => line.itemId !== (problem?.kind === 'dish' ? problem.itemId : undefined)), () => 'Removed.'),
    chooseService: (next) => {
      change({ service: next });
      setProblem(null);
    },
    chooseTable: (tableId) => {
      change({ service: 'dine-in', tableId });
      setProblem(null);
    },
    setPickupName: (pickupName) => change({ pickupName }),
    place: () => void place(),
  };
}
