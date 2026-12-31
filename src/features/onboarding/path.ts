import type { Look } from '@/features/accounts/schema';
import { LAYOUTS, THEMES } from '@/features/screen/types';

/** The first screen, step by step (MT-34): what is done comes from what the restaurant has, never from what was clicked here. */

export type StepId = 'menu' | 'look' | 'tv';

export interface PathStep {
  readonly id: StepId;
  readonly done: boolean;
  /** What it came to, in a few words: "12 dishes", "Split, Paper". Empty until done. */
  readonly result: string;
}

export interface PathFacts {
  readonly dishes: number;
  /** Kept on the path; the first TV connected plays it. */
  readonly look: Look | null;
  /** The restaurant's first screen, which has a look of its own whether or not one was picked here. */
  readonly screen: Look | null;
  /** A TV has shown the menu, now or before: a TV switched off for the night doesn't bring the path back. */
  readonly hasTv: boolean;
  readonly takesOrders: boolean;
}

export interface FirstScreenPath {
  readonly steps: readonly PathStep[];
  /** The one step open now; null when everything is done. */
  readonly current: StepId | null;
  /**
   * Where Today shows it. `alone`: a new restaurant, with nothing else to look at yet. `first`: above the rest of Today.
   * `folded`: a restaurant that takes orders and has no TV may never want one, so it is one closed row at the foot.
   */
  readonly place: 'alone' | 'first' | 'folded' | 'none';
}

const lookName = ({ layout, theme }: Look): string => `${LAYOUTS.find(({ id }) => id === layout)?.name}, ${THEMES.find(({ id }) => id === theme)?.name}`;

/** A menu and a TV are what a first screen is; the look always has a default. */
function placeOf({ dishes, screen, hasTv, takesOrders }: PathFacts): FirstScreenPath['place'] {
  if (dishes > 0 && hasTv) return 'none';
  if (dishes > 0 && takesOrders) return 'folded';
  return screen || takesOrders ? 'first' : 'alone';
}

export function firstScreenPath(facts: PathFacts): FirstScreenPath {
  const { dishes, look, screen, hasTv } = facts;
  const shown = screen ?? look;
  const steps: readonly PathStep[] = [
    { id: 'menu', done: dishes > 0, result: dishes > 0 ? `${dishes} ${dishes === 1 ? 'dish' : 'dishes'}` : '' },
    { id: 'look', done: shown !== null, result: shown ? lookName(shown) : '' },
    { id: 'tv', done: hasTv, result: hasTv ? 'Connected' : '' },
  ];
  return { steps, current: steps.find(({ done }) => !done)?.id ?? null, place: placeOf(facts) };
}
