'use client';

import { useEffect, useRef, type RefObject } from 'react';
import type { KeptSale, Sales } from '../../offline';

/** Someone who can't see the page goes on from here. A heading doesn't take the keyboard by itself. */
export function focusOn(element: HTMLElement | null | undefined): void {
  if (!element) return;
  if (!element.hasAttribute('tabindex')) element.tabIndex = -1;
  element.focus({ preventScroll: true });
}

/** Where a sheet's focus waits until someone uses it (sheet.tsx). */
const SHEET_TITLE = 'sheet-title';

/** The button that was tapped went with what it was in, so nothing has the keyboard. */
export const isLost = (): boolean => document.activeElement === null || document.activeElement === document.body || document.activeElement.id === SHEET_TITLE;

/** One sale in one of the page's lists. `list` is the id of that list's heading. */
export interface Card {
  readonly id: string;
  readonly ref: string;
  readonly list: string;
}

/** Why a card went, for who can't see it go. */
function goneText({ id, ref, list }: Card, all: readonly KeptSale[], paying: Sales['paying']): string {
  // Without room to keep it, one that is tried again is only a note.
  if (paying.some((noted) => noted.id === id)) return `${ref} will be sent again.`;
  const kept = all.find((entry) => entry.id === id);
  if (kept?.state.kind === 'sent') return list === UNTOLD ? 'Checked.' : `${ref} is sent.`;
  if (list === KITCHEN) return kept?.sale.kind === 'order' && kept.sale.cancelled ? `${ref} is cancelled.` : `The kitchen has ${ref}.`;
  return kept ? `${ref} will be sent again.` : `${ref} is sorted out.`;
}
export const LOOK = 'look-title';
export const KITCHEN = 'kitchen-title';
export const UNTOLD = 'untold';

interface GoesOn {
  /** The page's own line for who can't see it. */
  readonly status: RefObject<HTMLParagraphElement | null>;
  readonly onClickCapture: () => void;
}

/**
 * When someone deals with a card and it goes: says so in `status`, and moves on to its list's heading, or to the page's
 * when the list went too. A sale that goes by itself moves nobody.
 */
export function useGoesOn(cards: readonly Card[], { all, paying }: Pick<Sales, 'all' | 'paying'>): GoesOn {
  const status = useRef<HTMLParagraphElement>(null);
  const before = useRef(cards);
  const hasTapped = useRef(false);
  useEffect(() => {
    const left = before.current.find((card) => !cards.some(({ id, list }) => id === card.id && list === card.list));
    before.current = cards;
    if (!left || !hasTapped.current) return;
    hasTapped.current = false;
    if (status.current) status.current.textContent = goneText(left, all, paying);
    if (isLost()) focusOn(document.getElementById(left.list) ?? document.querySelector<HTMLElement>('main h1'));
  });
  return {
    status,
    onClickCapture: () => {
      hasTapped.current = true;
      if (status.current) status.current.textContent = '';
    },
  };
}
