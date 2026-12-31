import { HEADING_ROWS, itemRows, mainSlides, MENU_FRAMES, busiestColumn, paginateMenu, sideLoop, sideLoopStart, slideAt, type Slide } from '@/features/screen/loop';
import type { MenuCategory, Restaurant } from '@/features/screen/types';

/** What the café's TV shows at one moment: the Split layout's menu page in columns, and its side slide. */
export interface TvFrame {
  /** Changes only when what is on screen changes, so the TV is redrawn only then. */
  readonly key: string;
  readonly columns: readonly (readonly MenuCategory[])[];
  readonly side: Slide;
  readonly page: number;
  readonly pages: number;
}

const rowsOf = (category: MenuCategory): number => category.items.reduce((rows, item) => rows + itemRows(item), 0) + HEADING_ROWS;

/** Flows whole categories, in order, into columns no taller than the busiest one a real screen balances to. */
export function flowColumns(page: readonly MenuCategory[], columns: number): readonly (readonly MenuCategory[])[] {
  const limit = busiestColumn(page, columns);
  const out: MenuCategory[][] = [[]];
  let used = 0;
  for (const category of page) {
    const size = rowsOf(category);
    if (used > 0 && used + size > limit && out.length < columns) {
      out.push([]);
      used = 0;
    }
    out[out.length - 1].push(category);
    used += size;
  }
  return out;
}

/** The same loop a real Split screen runs, read at wall-clock time `nowMs`, so the café's TV and /screen/demo agree. `heldPage` keeps one menu page up while a dish on it changes. */
export function tvFrame(restaurant: Restaurant, nowMs: number, heldPage?: number): TvFrame {
  const frame = MENU_FRAMES.split;
  const pages = paginateMenu(restaurant.categories, frame);
  const main = slideAt(mainSlides('split', restaurant), nowMs);
  const side = slideAt(sideLoop(restaurant), nowMs, sideLoopStart(restaurant));
  const page = Math.min(heldPage ?? (main.slide.kind === 'menu' ? main.slide.page : 0), pages.length - 1);
  return { key: `${page}:${side.index}`, columns: flowColumns(pages[page], frame.columns), side: side.slide, page, pages: pages.length };
}
