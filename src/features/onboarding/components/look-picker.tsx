'use client';

import { Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { hint, label } from '@/components/owner/ui';
import { layoutsSection } from '@/content/site-content';
import type { Menu } from '@/features/menu/schema';
import { screenRestaurant, type ScreenProfile } from '@/features/menu/to-screen';
import { ScreenStage } from '@/features/screen/components/screen-stage';
import { SCREEN_THEMES } from '@/features/screen/themes';
import { LAYOUTS, THEMES, type LayoutId, type ScreenLanguage, type ThemeId } from '@/features/screen/types';
import type { LocalClock } from '@/lib/local-date';

/** What the picker plays: the owner's own menu, as it is now. */
export interface PickerMenu {
  readonly menu: Menu;
  readonly clock: LocalClock;
  readonly profile: ScreenProfile;
}

const choice =
  'group relative block cursor-pointer rounded-card border border-night/30 bg-page p-2 transition-colors hover:border-night has-[:checked]:border-night has-[:checked]:ring-1 has-[:checked]:ring-night has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-chilli';
/** Covers the whole card, so a tap anywhere picks it and the page never jumps to a hidden input. */
const cover = 'absolute inset-0 cursor-pointer opacity-0';

function Picked() {
  return (
    <span aria-hidden="true" className="hidden size-5 shrink-0 place-items-center bg-night text-page group-has-[:checked]:grid">
      <Check className="size-3.5" />
    </span>
  );
}

/** React resets a form once its action is done, to what each field was first drawn with. This keeps it at the owner's choice. */
const keepThrough = (picked: boolean) => (input: HTMLInputElement | null) => {
  if (input) input.defaultChecked = picked;
};

/**
 * How the menu looks on a TV (MT-34): six small TVs with the owner's own dishes and two colours, and one large TV
 * playing the choice, because nobody can read a dish on a TV the size of a thumb. Only the large one moves.
 * It sends the form fields `layout` and `theme`.
 */
export function LookPicker({ playing, layout, theme, language = 'en' }: { readonly playing: PickerMenu; readonly layout: LayoutId; readonly theme: ThemeId; readonly language?: ScreenLanguage }) {
  const [look, setLook] = useState({ layout, theme });
  const { menu, clock, profile } = playing;
  const restaurant = useMemo(() => screenRestaurant(profile, menu, clock), [profile, menu, clock]);
  const picked = LAYOUTS.find((option) => option.id === look.layout) ?? LAYOUTS[0];

  const stage = (id: LayoutId, live: boolean) => (
    // The ground shows only beside a TV on its side; the frame round the screen is the TV's own.
    <span aria-hidden="true" className="flex aspect-video justify-center bg-telly-soft">
      <span className={`block h-full overflow-hidden border-night ${live ? 'border-[6px] sm:border-8' : 'border-2'} ${id === 'portrait' ? 'aspect-[9/16]' : 'w-full'}`}>
        {/* Drawn four times its size and shrunk: letters a few pixels tall would lose their tops to rounding. */}
        <span className={live ? 'block size-full' : 'block size-[400%] origin-top-left scale-25'}>
          <ScreenStage restaurant={restaurant} layout={id} theme={look.theme} language={language} still={!live} showBadge={live} />
        </span>
      </span>
    </span>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-7">
      {/* Stays in view on a phone, so a tap on any card below shows on it at once. */}
      <div className="sticky top-14 z-10 -mx-1 border-b border-hairline bg-page px-1 pt-1 pb-2 sm:top-16 lg:top-24 lg:border-b-0">
        {stage(look.layout, true)}
        {/* On a phone the cards need the room, and each says who it suits. */}
        <p className="mt-2 text-sm text-night-soft max-lg:sr-only" aria-live="polite">
          <strong className="text-night">{picked.name}.</strong> {picked.summary}
        </p>
      </div>
      <div className="space-y-5">
        <fieldset>
          <legend className={label}>Layout</legend>
          <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2">
            {LAYOUTS.map((option) => (
              <label key={option.id} className={choice}>
                <input type="radio" name="layout" value={option.id} checked={look.layout === option.id} ref={keepThrough(look.layout === option.id)} onChange={() => setLook((current) => ({ ...current, layout: option.id }))} className={cover} />
                {stage(option.id, false)}
                <span className="mt-2 flex min-h-5 items-center justify-between gap-2 font-semibold">
                  {option.name}
                  <Picked />
                </span>
                <span className="mt-0.5 block text-sm leading-snug text-night-soft">{layoutsSection.bestFor[option.id]}.</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className={label}>Colours</legend>
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            {THEMES.map((option) => {
              const colours = SCREEN_THEMES[option.id];
              return (
                <label key={option.id} className={choice}>
                  <input type="radio" name="theme" value={option.id} checked={look.theme === option.id} ref={keepThrough(look.theme === option.id)} onChange={() => setLook((current) => ({ ...current, theme: option.id }))} className={cover} />
                  <span aria-hidden="true" className="flex h-12 items-center justify-between border border-hairline px-3 font-display text-lg" style={{ background: colours.ground, color: colours.ink }}>
                    Chai <span style={{ color: colours.price }}>₹30</span>
                  </span>
                  <span className="mt-2 flex min-h-5 items-center justify-between gap-2 font-semibold">
                    {option.name}
                    <Picked />
                  </span>
                  <span className={`${hint} mt-0.5 block leading-snug`}>{option.summary}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
    </div>
  );
}
