/**
 * Selling without internet, on the device (MT-115, ADR-014). What the pages use:
 *
 *   <CounterKeeper />                        once on every owner page. Draws nothing: keeps the menu and the page for a cut
 *                                            ready, and sends what is waiting. Without it nothing is sent.
 *   const online = useInternet();            false: no internet. null: not known yet, for the first seconds.
 *   const isOurs = useIsOurFault();          our server fails, so `online` is false as well. The internet is fine.
 *   const snapshot = useSnapshot();          null: this device hasn't got the menu. Else `savedAt`, `tables`, `canDiscount`, `canSortOut`.
 *                                            Once we said nobody is signed in, the menu and tables stay, `unpaid` is empty and
 *                                            `canDiscount`, `canSortOut` and `isOwner` are false, until someone signs in with internet.
 *                                            Ask `canSortOut ?? isOwner`: a copy from before 2027 has only the second.
 *   At a shared counter (MT-118), once `useInternet()` is false:
 *       snapshot.counter?.people             who can be picked: `id`, `name`, `job`. Undefined on any other device.
 *       snapshot.personId                    who is at it: the last one in with a PIN, until someone is picked. Undefined: nobody was in.
 *       snapshot.pickedAfter                 set: they were picked, so say "picked without a PIN". `canDiscount` is false.
 *       pickByName(userId)                   this person is at it from now on. It throws when the storage is full. The rights above and
 *                                            every sale follow by themselves. Once we are reached again, whoever was picked is out, and so
 *                                            is the one before: show the lock. `enter` and `leave` in `counter/client.ts` do the rest.
 *       kept.state.isStopped                 an owner stopped the counter it was made at. Someone with `canSortOut` allows it with "Try again".
 *                                            That allows its discount as well, so show `sale.discount` on the card.
 *   const menu = useCounterMenu();           what is served at this minute, for `DishPicker` and `priceCart`.
 *   const { waiting, needsLook, elsewhere, unreadable, all } = useSales();
 *       kept.sale.ref, kept.sale.told        "KTP-2"; false: ask about the kitchen (not for a cancelled one).
 *       kept.takenBy                         'owner' or 'staff', never a name. Undefined for a sale kept before we noted it.
 *       kept.madeById, kept.cancelledById    user ids, for us to put on the record. Undefined when nobody was signed in who sells.
 *       kept.state.kind === 'look'           then `state.message` and `state.refusal`. With `refusal.kind` 'discount' and
 *                                            `canSortOut`, someone gave a discount they may not and this person allows it with "Try again".
 *       kept.state.kind === 'sent'           `state.untold` are order numbers to check on; `seenUntold(kept.id)` puts it away.
 *   const { paying, recorded } = useSales();  payments a live page of this browser sent: without an answer yet, and answered but newer than
 *                                            the orders here. Neither has a slip. Their orders aren't to pay ("Being paid here"), and
 *                                            `paying` counts among what isn't sent. A refused one is gone at once.
 *   const { isSending, total, arrived, isSignedOut, isNotAllowed, notAllowed, unkept } = useSending();
 *                                            "Sending {total} sales", "{arrived.length} sales sent", "Sign in to send {waiting.length} sales".
 *                                            `isNotAllowed`: this person's job doesn't sell. `notAllowed`: it does, but not these kinds of sale
 *                                            ('order', 'payment'), so those wait for someone else. Both go on by themselves.
 *                                            `unkept`: the ids in `paying` whose page is gone and that there is no room to keep as a sale.
 *                                            Someone has to write them down. They are sent from their note, and one we
 *                                            refuse is in `needsLook` like any other.
 *   const behind = paymentsBehind(id, sales);   the payments that wait until this order is sorted out: say so on its card ("The payment
 *                                            of {amount}, slip {ref}, waits for it"), refused or unreadable. Once an owner has
 *                                            sorted the order out they go, and each is recorded or gets a card of its own. Empty for
 *                                            'other-dishes': we have that order, so its payment goes at once.
 *
 * Taking an order and a payment in a cut:
 *
 *   const sale = orderSale(cart, menu, { secret, service, tableId, pickupName, now: counterNow() });   null: it can't be sold as it is
 *   const saved = sale && (await saveSale(sale));   only `saved.ok` means "Saved on this device"; else show `saved.message`
 *   const tabs = snapshot ? tabsHere(snapshot, all, [...paying, ...recorded]) : [];                    what is still to pay, each order once
 *   const others = snapshot ? beingPaidHere(snapshot, all, paying) : [];                               what a live page is taking a payment for: show it, without a button
 *       order.number, order.ref              47 and null: taken with internet. null and "KTP-1": only here. 47 and "KTP-1": sold in a
 *                                            cut, here or on another device, and we have it. `tab.title` then says only
 *                                            "Order 47"; `orderName(order)` in components says both.
 *       order.orderId                        changes when we turn out to have it, or it has been sent. To hold on to one in the
 *                                            page, use `order.secret ?? order.orderId`; a payment takes the old id too.
 *       tab.id                               the table's id, else the reference, else our id: safe in an address.
 *       order.awaitingPayment                a Pay first order the kitchen hasn't had: ask whether it was told once it is paid.
 *       order.dishes[n].note                 only for those: the guest's note. It is on their ticket too, and never on a bill.
 *   await saveSale(paymentSale(request, tab.orders, counterNow()));                                    `request` is TakePayment's
 *       The payment works out itself how to name each order. Give it the tab's orders as they are now, not ids of your own.
 *   After saving: `clearDraft()`, and a new secret for the next order.
 *
 * On the live pages, around the action:
 *
 *   const done = await orKeep(() => sendDraft(draft, () => placeCounterOrderAction(input)), sale);
 *   if (done.kept) { clearDraft(); window.location.assign(OFFLINE_PAGE); return; }   not router.push: that needs the internet
 *   done.result                              what the action answered. It throws as the action does while there is internet and our server works.
 *       done.result.notPlaced                we don't have this order, so it can be changed and sent again.
 *       done.result.exists                   `orderId` and `number` of the one we have, sent earlier with other dishes. Never send these
 *                                            dishes with a new secret: the kitchen would make the first ones twice. Show what was typed
 *                                            and a link to that order, where staff add what is missing, then `clearDraft()` and empty the
 *                                            cart. An offline sale needs a look for the same reason with `state.refusal.kind`
 *                                            'other-dishes'; trying it again never helps.
 *   readDraft()?.maybeSent                   it went out and we never said we don't have it, also after a reload and on the page for a cut:
 *                                            lock the dishes, and keep it with `saveSale(sale, { tried: true })`. `saveDraft` leaves it as it is.
 *                                            Leave Send on even when a locked dish has sold out: we give back the order we have, or say
 *                                            `notPlaced` and it can be changed. In a cut `orderSale` is null for such a dish, so it waits.
 *   A payment                                is noted here before it goes and until it is answered, as `useSales().paying`. When the page is reloaded, closed or left
 *                                            in between, or `orKeep` throws without an answer (it does while there is internet), it turns up in
 *                                            `useSales()` within seconds as a waiting payment that was tried, with a slip, and is sent by
 *                                            itself. So after such a throw don't ask for it again: say it is saved here and being sent.
 *                                            `isAnswer(error)`: we did answer, with one fault of ours, and work again. Then it isn't kept:
 *                                            they try again. While our server keeps failing, `orKeep` keeps it as in a cut.
 *   await hasOfflinePage()                   false: this device can't open the page for a cut.
 *
 * Printing: `billRows(amountSlip(snapshot, tab.orders, counterNow()))`, `paidSlip(snapshot, all, payment)`, and
 *   `ticketsOf(snapshot, all, kept).map(({ ticket, lines }) => ticketRows(ticket, lines))`.
 * Afterwards: `markTold(id)`, `cancelSale(id)`, `trySaleAgain(id)`, `sortOutSale(id)` (with `canSortOut`; ask twice first. We are asked
 *   whether this person may, so it needs internet: false without).
 * The order being typed: `saveDraft(draft)` on each change, `readDraft()` once the page is there, `clearDraft()`.
 *   A change to an order we have: the same three with its `orderId`, and `sendChange` around the action. Each order has its own.
 * "Try again" allows a discount only when someone with `canSortOut` taps it, and only for that try. Until then their sign-in doesn't
 *   send it. It goes while they are the one signed in, else it is refused again.
 * Signing out: `forgetSnapshot()` just before, and only with internet: without the menu this device can't sell in a cut. The
 *   half-taken order goes too, in every tab; unsent sales stay. A page that needs only this imports `offline/forget`, which is small.
 *
 * On the live pages, for the owner to notice (all optional, and only on sales made without internet):
 *
 *   OrderRow.offline.pricesDiffer            a dish's name or price wasn't the menu's when it reached us, or its deal wasn't on when
 *                                            it was sold. In `open` and `done`, so also in `unpaidTabs(orders)`.
 *   OrderRow.offline.receivedAt              when it reached us; `placedAt` is when the device says it was sold.
 *   OrderRow.offline.told                    only on a cancelled one: true when the kitchen had been told, so it may have been made.
 *   BillRow.pricesDiffer, .receivedAt        the same for a bill, and on `BillPage.bill`; `createdAt` is when the device says it was
 *                                            paid. Never on the guest's paper.
 */
export { readDraft, saveDraft, sendChange, sendDraft, type DraftHere, type OrderDraft } from './draft';
export { clearDraft, forgetSnapshot } from './forget';
export { CounterKeeper, useCounterMenu, useInternet, useIsOurFault, useSales, useSending, useSnapshot } from './hooks';
export { isAnswer } from './noted';
export { orKeep, type OrKept } from './or-keep';
export { hasOfflinePage, OFFLINE_PAGE } from './page-cache';
export { isLoose, cancelSale, markTold, paymentsBehind, saveSale, seenUntold, sortOutSale, trySaleAgain, type KeptSale, type SaleDraft, type Sales, type Saved } from './sales';
export { amountSlip, beingPaidHere, menuAt, nameOf, orderSale, paidSlip, paymentSale, tabsHere, ticketsOf, type SlipHere, type TabHere, type TicketHere, type UnpaidHere } from './selling';
export { catchUp, type Arrival, type Sending } from './sending';
export { counterNow, pickByName, type SnapshotHere } from './snapshot';
