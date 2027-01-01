'use client';

import { useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { Pickup } from '@/features/pickup/on-tv';
import { itemInHindi, languageAt, pagesInHindi, promoInHindi, rowWeightFor } from '../language';
import { DEFAULT_TIMING, formatRupees, mainSlides, menuFrame, paginateMenu, SIDE_ZONE_LAYOUTS, sideLoop, sideLoopStart, slideLabel, type LoopTiming, type Slide, type SlideAt, type SpecialShowing } from '../loop';
import type { Shown } from '../play-count';
import { themeStyle } from '../themes';
import type { LayoutId, MenuCategory, MenuItem, Restaurant, ScreenLanguage, ThemeId } from '../types';
import { AdCard, BadgePill, Facts, FactsFooter, LONG_NAME_CHARS, MenuColumns, Plate, Price, PromoCard, SizedPrice, Sizes } from './parts';
import { PickupStrip } from './pickup-strip';
import { ClockOffsetContext } from './promo-countdown';
import { Ticker } from './ticker';
import { useLoopPositions } from './use-loop-positions';

export interface ScreenStageProps {
  readonly restaurant: Restaurant;
  readonly layout: LayoutId;
  readonly theme: ThemeId;
  /** English only (the default), English and Hindi on every line, or the loop in English then in Hindi (MT-28). */
  readonly language?: ScreenLanguage;
  /** How long slides stay up; the playbook's timing when left out. */
  readonly timing?: LoopTiming;
  /** QR codes as SVG strings, keyed by promo id. Built on the server. */
  readonly qrCodes?: Readonly<Record<string, string>>;
  /** Free screens carry a small "Powered by MenuOnTV" badge. */
  readonly showBadge?: boolean;
  /** Shift static content a few pixels each minute, for TVs that run all day. */
  readonly burnInShift?: boolean;
  /** Ready numbers in a strip of their own (MT-40). Left out: no strip, and the menu has the whole TV. */
  readonly pickup?: Pickup;
  /** Holds the first page with nothing moving: a small TV in a picker, where only the chosen one plays (MT-34). */
  readonly still?: boolean;
  readonly className?: string;
  readonly label?: string;
  /** Milliseconds to add to this device's clock, from the heartbeat. */
  readonly clockOffsetMs?: number;
  /** A special just picked, which has the side zone until its first showing ends (MT-25). */
  readonly showing?: SpecialShowing;
  /** When this content came up, by the corrected clock, if it did so in the middle of a slide. */
  readonly contentSince?: number;
  /** Called each time a slide changes, with what the main zone now shows and every slide on screen: the safe moment to swap content. */
  readonly onBoundary?: (slide: string, shown: readonly Shown[]) => void;
}

/** Nothing to follow while still, so the stage stays on its first slide. */
const NO_LOOPS: readonly (readonly Slide[])[] = [];

/** The first slide, used before the clock starts so server and client render the same thing. */
function at(loop: readonly Slide[], position: SlideAt | null | undefined): SlideAt {
  return position ?? { index: 0, slide: loop[0], elapsedMs: 0, endsAt: loop[0].durationMs };
}

/** Set once for each slide: a new delay on a bar that is running makes it jump. */
function Progress({ position }: { readonly position: SlideAt }) {
  const [style] = useState((): CSSProperties => ({ animationDuration: `${position.slide.durationMs}ms`, animationDelay: `-${position.elapsedMs}ms` }));
  return <span className="scr-progress" style={style} aria-hidden="true" />;
}

/** Characters of a Spotlight name that stay on one line, in English and in Hindi. */
const ONE_LINE_NAME = { en: 12, hi: 17 } as const;

/** How many dishes fit under "Goes well with". Calories take room, and then each name of two lines takes one dish's place. */
function pairsThatFit(item: MenuItem, bilingual: boolean, fssai: boolean): number {
  if (!fssai) return 3;
  const secondLines = [item.name.length > ONE_LINE_NAME.en, bilingual && (item.nameHi ?? '').length > ONE_LINE_NAME.hi].filter(Boolean).length;
  return 3 - secondLines;
}

/** Where a Spotlight name runs to a second, a third and a fourth line: each step has a class of its own. */
const LONG_NAME_STEPS = [[LONG_NAME_CHARS, 'is-long'], [45, 'is-longer'], [60, 'is-longest']] as const;
const longName = (name: string): string => LONG_NAME_STEPS.filter(([limit]) => name.length > limit).map(([, step]) => ` ${step}`).join('');

/** Spotlight's copy column and its sizes side by side, in cqmin: letters as wide as measured on a 1080p TV, prices at 10cqmin and names at 3.2. */
const COPY_WIDTH = 79;
const sizesWidth = (sizes: NonNullable<MenuItem['sizes']>): number => sizes.reduce((width, { label, price }) => width + Math.max(label.length * 1.95, (formatRupees(price).length + 1) * 5), (sizes.length - 1) * 3.6);

function Spotlight({ item, pairs: candidates, bilingual, fssai }: { readonly item: MenuItem; readonly pairs: readonly MenuItem[]; readonly bilingual: boolean; readonly fssai: boolean }) {
  const pairs = candidates.slice(0, pairsThatFit(item, bilingual, fssai));
  return (
    <article className="scr-spotlight">
      <div className="scr-spotlight-art">
        <Plate emoji={item.emoji} photo={item.photo} size="lg" />
      </div>
      <div className="scr-spotlight-copy">
        <div className="scr-spotlight-badges">{item.badges?.map((badge) => <BadgePill key={badge} badge={badge} />)}</div>
        <h2 className={`scr-spotlight-name${longName(item.name)}`}>{item.name}</h2>
        {bilingual && item.nameHi ? (
          <p className={`scr-hi scr-spotlight-hi${longName(item.nameHi)}`} lang="hi">
            {item.nameHi}
          </p>
        ) : null}
        <Facts item={item} />
        {item.sizes ? <Sizes sizes={item.sizes} className={`scr-spotlight-price${sizesWidth(item.sizes) > COPY_WIDTH ? ' is-wide' : ''}`} /> : <Price amount={item.price} className="scr-spotlight-price" />}
        {pairs.length > 0 ? (
          <ul className="scr-pairs">
            {pairs.map((pair, index) => (
              <li key={pair.id}>
                {index === 0 ? <p className="scr-pairs-title">Goes well with</p> : null}
                <Plate emoji={pair.emoji} photo={pair.photo} size="sm" />
                <span className="scr-pair-name">
                  {pair.name}
                  <Facts item={pair} />
                </span>
                <SizedPrice size={pair.sizes?.[0].label}>
                  <Price amount={pair.price} />
                </SizedPrice>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {fssai ? <FactsFooter items={[item, ...pairs]} /> : null}
    </article>
  );
}


function Header({ restaurant }: { readonly restaurant: Restaurant }) {
  return (
    <header className="scr-header">
      <p className={`scr-name ${restaurant.name.length > LONG_NAME_CHARS ? 'is-long' : ''}`}>{restaurant.name}</p>
      <div className="scr-header-lines">
        {restaurant.tagline ? <p className="scr-tagline">{restaurant.tagline}</p> : null}
        <p className="scr-note">Prices in ₹, taxes included</p>
      </div>
    </header>
  );
}

export function ScreenStage({
  restaurant,
  layout,
  theme,
  language = 'en',
  timing = DEFAULT_TIMING,
  qrCodes = {},
  showBadge = true,
  burnInShift = false,
  pickup,
  still = false,
  className = '',
  label,
  clockOffsetMs = 0,
  showing,
  contentSince,
  onBoundary,
}: ScreenStageProps) {
  const bilingual = language === 'en-hi';
  const hasStrip = pickup !== undefined;
  const rowWeight = rowWeightFor(language);
  const frame = useMemo(() => menuFrame(layout, restaurant.fssai, hasStrip), [layout, restaurant.fssai, hasStrip]);
  const pages = useMemo(() => paginateMenu(restaurant.categories, frame, rowWeight), [restaurant, frame, rowWeight]);
  const hindiPages = useMemo(() => pagesInHindi(pages), [pages]);
  const loops = useMemo(() => [mainSlides(layout, restaurant, rowWeight, timing, hasStrip), sideLoop(restaurant, timing)], [layout, restaurant, rowWeight, timing, hasStrip]);
  const starts = useMemo(() => [0, sideLoopStart(restaurant, timing)], [restaurant, timing]);
  const { positions, syncing } = useLoopPositions(still ? NO_LOOPS : loops, clockOffsetMs, starts, contentSince);
  const [mainPosition, sidePosition] = positions;
  const main = at(loops[0], mainPosition);
  const sideByClock = at(loops[1], sidePosition);
  const special = useMemo((): SlideAt | null => {
    if (!showing || showing.setAt !== restaurant.specialSetAt) return null;
    return { index: 0, slide: { ...loops[1][0], durationMs: showing.until - showing.from }, elapsedMs: 0, endsAt: showing.until };
  }, [showing, restaurant, loops]);
  const side = special && sideByClock.endsAt <= special.endsAt ? special : sideByClock;
  // Which pass the current main slide belongs to; it flips only when the main loop comes round.
  const onHindi = languageAt(language, loops[0], main.endsAt - main.slide.durationMs) === 'hi';
  const mainLabel = slideLabel(main.slide);

  // By when each slide ends, not its index: a loop of one slide still changes slides. The side zone's by the clock too, so a
  // change doesn't wait for a special's first showing to end.
  // Before the TV paints, so new content never lets the old content's next slide show first.
  useLayoutEffect(() => {
    onBoundary?.(mainLabel, [{ slide: main.slide, endsAt: main.endsAt }, ...(SIDE_ZONE_LAYOUTS.includes(layout) ? [{ slide: side.slide, endsAt: side.endsAt }] : [])]);
  }, [mainLabel, main.slide, main.endsAt, side.slide, side.endsAt, sideByClock.endsAt, layout, onBoundary]);

  const pageOf = (page: number): readonly MenuCategory[] => {
    const shown = onHindi ? hindiPages : pages;
    return shown[page] ?? shown[0];
  };

  const renderSlide = (slide: Slide, variant: 'takeover' | 'side' | 'hero'): ReactNode => {
    switch (slide.kind) {
      case 'menu': {
        return <MenuColumns categories={pageOf(slide.page)} frame={frame} bilingual={bilingual} rowWeight={rowWeight} />;
      }
      case 'promo':
        return <PromoCard promo={onHindi ? promoInHindi(slide.promo) : slide.promo} variant={variant} bilingual={bilingual} qrSvg={slide.promo.qrUrl ? qrCodes[slide.promo.id] : undefined} />;
      case 'ad':
        return <AdCard ad={slide.ad} variant={variant} />;
      case 'spotlight':
        return <Spotlight item={onHindi ? itemInHindi(slide.item) : slide.item} pairs={onHindi ? slide.pairs.map(itemInHindi) : slide.pairs} bilingual={bilingual} fssai={restaurant.fssai === true} />;
    }
  };

  // A new key plays the usual change: another slide, even one that takes the same place in its loop.
  const zone = (position: SlideAt, variant: 'takeover' | 'side' | 'hero', zoneClass: string, key = `${position.index}:${slideLabel(position.slide)}`): ReactNode => (
    <div className={`scr-zone ${zoneClass}`}>
      <div key={key} className="scr-slide">
        {renderSlide(position.slide, variant)}
      </div>
      <Progress key={`bar:${key}:${position.endsAt}`} position={position} />
    </div>
  );

  const menuWithHeader = (
    <div className="scr-menu-area">
      <Header restaurant={restaurant} />
      {zone(main, 'takeover', 'scr-zone-menu')}
      {restaurant.fssai && main.slide.kind === 'menu' ? <FactsFooter items={pageOf(main.slide.page).flatMap((category) => category.items)} /> : null}
    </div>
  );

  let body: ReactNode;
  switch (layout) {
    case 'board':
      body = main.slide.kind === 'menu' ? menuWithHeader : zone(main, 'takeover', 'scr-zone-full');
      break;
    case 'split':
      body = (
        <div className="scr-split">
          {menuWithHeader}
          {zone(side, 'side', 'scr-zone-side', slideLabel(side.slide))}
        </div>
      );
      break;
    case 'spotlight':
      body = zone(main, 'takeover', 'scr-zone-full');
      break;
    case 'lbar':
      body = (
        <div className="scr-lbar">
          {menuWithHeader}
          {zone(side, 'side', 'scr-zone-side', slideLabel(side.slide))}
          {hasStrip ? null : <Ticker restaurant={restaurant} />}
        </div>
      );
      break;
    case 'ticker':
      body = (
        <div className="scr-tickerlayout">
          {menuWithHeader}
          {hasStrip ? null : <Ticker restaurant={restaurant} />}
        </div>
      );
      break;
    case 'portrait':
      body = (
        <div className="scr-portrait">
          {zone(side, 'hero', 'scr-zone-hero', slideLabel(side.slide))}
          {menuWithHeader}
        </div>
      );
      break;
  }

  return (
    <div
      className={`scr scr-layout-${layout} ${burnInShift ? 'scr-burn-in' : ''} ${syncing ? 'scr-syncing' : ''} ${still ? 'scr-still' : ''} ${className}`}
      style={themeStyle(theme)}
      lang={onHindi ? 'hi' : undefined}
      role="region"
      aria-label={label ?? `${restaurant.name} menu screen`}
      data-slide={mainLabel}
      data-side={slideLabel(side.slide)}
    >
      {/* The countdown reads the loop's corrected clock, so it reaches zero as the promo leaves. */}
      <ClockOffsetContext.Provider value={clockOffsetMs}>
        {pickup ? (
          <div className="scr-canvas has-ready">
            <div className="scr-over-ready">{body}</div>
            <PickupStrip
              pickup={pickup}
              languages={bilingual ? ['en', 'hi'] : onHindi ? ['hi'] : ['en']}
              isTall={layout === 'portrait'}
              ticker={(layout === 'lbar' || layout === 'ticker') && restaurant.ticker.length > 0 ? <Ticker restaurant={restaurant} /> : undefined}
              clockOffsetMs={clockOffsetMs}
            />
          </div>
        ) : (
          <div className="scr-canvas">{body}</div>
        )}
      </ClockOffsetContext.Provider>
      {showBadge ? <p className="scr-powered">
          Powered by <b>Menu<span>On</span>TV</b>
        </p> : null}
    </div>
  );
}
