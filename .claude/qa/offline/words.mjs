// What the script looks for on the pages. First Design's own words, which the PRD doesn't give.
export const GUESS = {
  offlinePage: '/studio/offline',
  newOrder: ['New order'],
  checkOrder: ['Check the order'],
  saveOrder: ['Save the order'],
  savePayment: ['Record ₹', 'Make the bill'],
  done: ['Done'],
  seeLook: ['See what to do'],
  printBill: ['Print the bill'],
  confirmSorted: ["It's sorted out"],
  signOutAnyway: ['Sign out anyway'],
  // A device that hasn't got the menu "says so".
  noMenu: "This device hasn't got the menu.",
};
// The PRD's own words. If one of these isn't there, that is a finding.
export const PRD = {
  noInternet: 'No internet',
  carryOn: ['Carry on without internet'],
  maybeSent: 'The kitchen may already have it. Check before you tell them.',
  dontTakeAgain: "Don't take it again. It will be recorded once.",
  saved: 'Saved on this device',
  printTicket: ['Print the kitchen ticket'],
  told: ["I've told the kitchen"],
  cancel: ['Cancel the order'],
  slipEnd: 'Made without internet. The bill number comes later. Keep this slip to find it.',
  needsLook: /needs? a look/i,
  tryAgain: ['Try again'],
  allow: ['Allow this discount'],
  sorted: ["It's sorted out"],
  askOwner: 'Ask an owner',
  lockLive: 'This order may already be with the kitchen. Send it again first, then change it in Orders.',
  lockCut: 'This order may already be with the kitchen, so save it as it is. For more dishes, take another order.',
  noAnswer: "We didn't get an answer. Check the internet, then send it again. If that doesn't help, reload the page.",
  recording: 'Recording. Keep this page open.',
  gotNoAnswer: "We got no answer, so it's saved on this device and sent by itself. Don't take it again.",
  notInTakings: /won't be in the takings/i,
  noDiscount: "You can't give a discount.",
};
// The live pages, as they are today.
export const LIVE = {
  takePayment: ['Take payment', 'Take the payment'],
  send: ['Send to kitchen'],
  table: ['Table'],
  note: ['Add a note'],
  discount: ['Give a discount'],
  mix: ['A mix'],
  addKiosk: ['Add a kiosk'],
  kioskSignOut: ['Open it and sign me out'],
  signOut: ['Sign out'],
};
