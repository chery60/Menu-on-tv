import type { CutWords } from './cut-words';

const WORKS = ['New orders, takeaway or for a table, at the right price for the hour', 'Payment for them, and for unpaid orders from before', 'One bill for a whole table', 'Cash, UPI, card or a mix', 'Printing the amount, the bill and the kitchen ticket'];
const STOPPED = ['Orders from guests’ phones and the kiosk', 'Refunds', 'Changing an order that is saved or sent', 'Sold out and price changes'];

const List = ({ title, items }: { readonly title: string; readonly items: readonly string[] }) => (
  <div>
    <p className="font-semibold">{title}</p>
    <ul className="mt-1 list-disc space-y-1 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </div>
);

/** Open for someone who hasn't sold anything here yet. `since` is when this device last heard from us. */
export function WhatWorks({ words, isOpen, canDiscount, since }: { readonly words: CutWords; readonly isOpen: boolean; readonly canDiscount: boolean; readonly since: string }) {
  return (
    <details open={isOpen}>
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">{words.works}</summary>
      <div className="space-y-4 border-t border-hairline py-4 text-[0.95rem]">
        <List title="Works" items={canDiscount ? [...WORKS, 'Discounts'] : WORKS} />
        <List title={`Waits for ${words.waitsFor}`} items={[...STOPPED, `Anything that came in after ${since}`]} />
      </div>
    </details>
  );
}
