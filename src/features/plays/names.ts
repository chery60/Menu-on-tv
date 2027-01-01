import type { Menu } from '@/features/menu/schema';
import type { Promo } from '@/features/promos/schema';
import type { Screen } from '@/features/screens/schema';
import type { PlayedKind } from './plays-contract';
import type { PlayedHour } from './schema';

/** Says what a slide label and a TV link are called today. The labels are made in loop.ts (`slideLabel`) and to-screen.ts. */

export interface PlayedSlide {
  readonly kind: PlayedKind;
  /** The promo's, dish's or ad's id, or the menu page's number from 1. */
  readonly id: string;
}

export interface Named {
  readonly name: string;
  readonly isRemoved: boolean;
}

export interface Names {
  readonly slide: (slide: PlayedSlide) => Named;
  readonly tv: (hour: PlayedHour) => string;
}

const PROMO_KINDS: readonly (readonly [prefix: string, kind: PlayedKind])[] = [
  ['special-', 'special'],
  // Featured dishes that play while there are no promos, and Spotlight's dishes, are the same dishes.
  ['item-', 'dish'],
  ['promo-', 'promo'],
];

export function readLabel(label: string): PlayedSlide {
  const colon = label.indexOf(':');
  const [type, id] = [label.slice(0, colon), label.slice(colon + 1)];
  if (type === 'menu') return { kind: 'menu', id: String(Number(id) + 1) };
  if (type === 'spotlight') return { kind: 'dish', id };
  if (type === 'ad') return { kind: 'ad', id };
  const [prefix, kind] = PROMO_KINDS.find(([start]) => id.startsWith(start)) ?? ['', 'promo'];
  return { kind, id: id.slice(prefix.length) };
}

export function namesFrom(menu: Menu, promos: readonly Promo[], screens: readonly Screen[]): Names {
  const dishes = new Map(menu.categories.flatMap((category) => category.items).map((item) => [item.id, item.name]));
  const headlines = new Map(promos.map((promo) => [promo.id, promo.headline]));
  const links = new Map(screens.flatMap((screen) => screen.links.map((link) => [link.id, screen.links.length > 1 ? `${screen.name}, ${link.label}` : screen.name])));
  const named = (name: string | undefined, removed: string): Named => (name === undefined ? { name: removed, isRemoved: true } : { name, isRemoved: false });
  return {
    slide: ({ kind, id }) => {
      switch (kind) {
        case 'menu':
          return { name: `Menu page ${id}`, isRemoved: false };
        case 'ad':
          return { name: 'A local ad', isRemoved: false };
        case 'promo':
          return named(headlines.get(id), 'A removed promo');
        case 'dish':
        case 'special':
          return named(dishes.get(id), 'A removed dish');
      }
    },
    tv: ({ linkId }) => links.get(linkId) ?? 'A removed TV',
  };
}

/** A replaced link keeps its id, so when it was made tells the two apart. */
export const tvKey = ({ linkId, linkMadeAt }: PlayedHour): string => `${linkId}/${linkMadeAt}`;
