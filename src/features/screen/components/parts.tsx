import type { CSSProperties, ReactNode } from 'react';
import type { Badge, Diet, LocalAd, MenuCategory, MenuItem, Promo } from '../types';
import { ALLERGEN_LABELS } from '@/features/menu/allergens';
import { allergenKey, ALLERGEN_MARKS, caloriesText, factsLines, REFERENCE_LINE } from '../fssai';
import { formatRupees, menuRowSpacing, planColumns, type MenuFrame } from '../loop';
import { BADGE_LABEL, fitNames, isHindi } from '../name-fit';
import { PromoCountdown } from './promo-countdown';
import { PromoLine } from './promo-line';

/** Building blocks of every layout. Sizes live in globals.css (.scr-*), in container units. */

export function DietMark({ diet }: { readonly diet: Diet }) {
  return (
    <span className={`scr-diet scr-diet-${diet}`} role="img" aria-label={diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian'}>
      <span />
    </span>
  );
}

export function BadgePill({ badge }: { readonly badge: Badge }) {
  return <span className={`scr-badge scr-badge-${badge}`}>{BADGE_LABEL[badge]}</span>;
}

export function Price({ amount, was, className = '' }: { readonly amount: number; readonly was?: number; readonly className?: string }) {
  return (
    <span className={`scr-price ${className}`}>
      {was ? (
        <s className="scr-was" aria-label={`was ₹${formatRupees(was)}`}>
          ₹{formatRupees(was)}
        </s>
      ) : null}
      <span className="scr-rupee">₹</span>
      {formatRupees(amount)}
    </span>
  );
}

/** One price of a dish with sizes, which size it is before it (MT-26). One price and no sizes: the price alone. */
export function SizedPrice({ size, className = '', children }: { readonly size?: string; readonly className?: string; readonly children: ReactNode }) {
  if (!size) return children;
  return (
    <span className={`scr-size ${className}`}>
      <span className="scr-size-label">{size}</span>
      {children}
    </span>
  );
}

/** Half and full side by side, each with its own small label. */
export function Sizes({ sizes, className = '' }: { readonly sizes: readonly { readonly label: string; readonly price: number }[]; readonly className?: string }) {
  return (
    <span className={`scr-sizes ${className}`}>
      {sizes.map((size) => (
        <span key={size.label} className="scr-size">
          <span className="scr-size-label">{size.label}</span>
          <Price amount={size.price} />
        </span>
      ))}
    </span>
  );
}

/** Calories, serving and allergen marks: one quiet line under a dish, while the restaurant shows them (MT-29). Nothing to say, nothing drawn. */
export function Facts({ item }: { readonly item: Pick<MenuItem, 'kcal' | 'serving' | 'allergens' | 'wide'> }) {
  const lines = factsLines(item);
  if (lines === 0) return null;
  const calories = caloriesText(item);
  return (
    <span className={`scr-facts${lines === 2 ? ' is-two' : ''}`}>
      {calories ? <span>{calories}</span> : null}
      {item.allergens?.length ? (
        <span className="scr-marks">
          {item.allergens.map((allergen) => (
            <abbr key={allergen} className="scr-mark" title={`Contains ${ALLERGEN_LABELS[allergen].toLowerCase()}`}>
              {ALLERGEN_MARKS[allergen]}
            </abbr>
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** Under every menu page and Spotlight dish: what the marks on this slide mean, and FSSAI's line, word for word. */
export function FactsFooter({ items }: { readonly items: readonly MenuItem[] }) {
  const key = allergenKey(items);
  return (
    <footer className="scr-facts-footer">
      {key.length > 0 ? (
        <p className="scr-key">
          {key.map(({ mark, name }) => (
            <span key={mark}>
              <b className="scr-mark">{mark}</b> {name}
            </span>
          ))}
        </p>
      ) : null}
      <p>{REFERENCE_LINE}</p>
    </footer>
  );
}

/** Names longer than this are set in Archivo's narrow width in the header and on Spotlight; menu rows go by width (name-fit.ts). */
export const LONG_NAME_CHARS = 24;

function ItemRow({ item, bilingual, startsColumn }: { readonly item: MenuItem; readonly bilingual: boolean; readonly startsColumn: boolean }) {
  const { fit } = item;
  const badge = fit?.badge === 'none' || item.soldOut ? undefined : item.badges?.[0];
  const price = item.sizes ? <Sizes sizes={item.sizes} className={item.wide?.sizesBeside ? 'is-beside' : ''} /> : item.unpriced ? null : <Price amount={item.price} />;
  const facts = factsLines(item);
  const isHindiBeside = item.wide?.hindi === 'beside';
  const hindi =
    bilingual && item.nameHi ? (
      <span className={`scr-hi${fit?.hindiTwoLines ? ' is-wrap' : ''}`} lang="hi">
        {item.nameHi}
      </span>
    ) : null;
  // The row keeps its height when the dish sells out, so a name that runs into the wider tag can have its badge's line.
  const isWrapped = fit?.twoLines || (item.soldOut && fit?.badge === 'below' && !isHindi(item.name));
  const lines = [fit?.twoLines ? 'has-two-lines' : '', fit?.badge === 'below' ? 'has-badge-line' : '', hindi && !isHindiBeside ? (fit?.hindiTwoLines ? 'has-two-hindi' : 'has-hindi') : ''];
  const labelClass = ['scr-row-label', fit?.narrow ? 'is-long' : '', isWrapped ? 'is-wrap' : ''].filter(Boolean).join(' ');
  return (
    <li className={['scr-row', item.soldOut ? 'is-sold-out' : '', facts === 0 ? '' : `has-facts-${facts}`, ...lines, startsColumn ? 'starts-column' : ''].filter(Boolean).join(' ')}>
      <DietMark diet={item.diet} />
      <span className="scr-row-name">
        <span className={`scr-row-title${fit?.badge === 'below' ? '' : ' is-beside'}`}>
          <span className={labelClass}>{item.name}</span>
          {isHindiBeside ? hindi : null}
          {badge ? <BadgePill badge={badge} /> : null}
        </span>
        {isHindiBeside ? null : hindi}
      </span>
      <span className="scr-leader" aria-hidden="true" />
      {item.soldOut ? (
        <span className="scr-slot">
          {price}
          <span className="scr-sold-out">Sold out</span>
        </span>
      ) : (
        price
      )}
      <Facts item={item} />
    </li>
  );
}

export function MenuColumns({
  categories: page,
  frame,
  bilingual,
  rowWeight = 1,
}: {
  readonly categories: readonly MenuCategory[];
  readonly frame: MenuFrame;
  readonly bilingual: boolean;
  readonly rowWeight?: number;
}) {
  const categories = fitNames(page, frame, rowWeight, bilingual);
  const { isRunning, starts } = planColumns(categories, frame, rowWeight);
  return (
    <div className="scr-columns" style={{ columnCount: frame.columns, '--air': menuRowSpacing(categories, frame, rowWeight) } as CSSProperties}>
      {categories.map((category, index) => (
        <section key={category.id} className={['scr-category', isRunning ? 'is-running' : starts.includes(index) ? 'starts-column' : ''].filter(Boolean).join(' ')}>
          <h3 className={`scr-cat-title${frame.columns > 1 ? ' is-stacked' : ''}`}>
            <span className="scr-cat-name" lang={DEVANAGARI.test(category.name) ? 'hi' : undefined}>
              {category.name}
            </span>
            {bilingual && category.nameHi ? (
              <span className="scr-hi" lang="hi">
                {category.nameHi}
              </span>
            ) : null}
          </h3>
          <ul>
            {category.items.map((item, at) => (
              <ItemRow key={item.id} item={item} bilingual={bilingual} startsColumn={isRunning && starts.includes(at)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A dish on a plate: the owner's photo when there is one, otherwise its emoji. */
export function Plate({ emoji, photo, size = 'md' }: { readonly emoji: string; readonly photo?: string; readonly size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`scr-plate scr-plate-${size} ${photo ? 'has-photo' : ''}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- TV players load plain images; next/image adds JavaScript and a server round trip. */}
      {photo ? <img src={photo} alt="" decoding="async" /> : <span>{emoji}</span>}
    </span>
  );
}

/** A promo headline longer than this is set smaller and narrow, so 30 characters stay on two lines on every layout. */
const LONG_HEADLINE_CHARS = 20;

/** Both names of a dish on one card: longer than this, the pair goes a step smaller, and past the second a step more, so the price stays on the card. */
const LONG_PAIR_CHARS = [30, 45] as const;
/** Few dish names are this long (80 is the limit). One name or two, the card sets them smallest. */
const LONGEST_CHARS = 60;

/** Hindi needs taller lines than English, whoever typed it and wherever: its vowel signs sit above and below the letters. */
const DEVANAGARI = /[\u0900-\u097F]/;

/** From this old price up, it goes on its own line above the new one: side by side they are wider than the card. */
const OLD_PRICE_ABOVE_FROM = { takeover: Infinity, side: 10_000, hero: 1_000 } as const;

export function PromoCard({ promo, qrSvg, variant, bilingual = false }: { readonly promo: Promo; readonly qrSvg?: string; readonly variant: 'takeover' | 'side' | 'hero'; readonly bilingual?: boolean }) {
  // MT-28: with both names on, a dish promo shows its Hindi name under the headline at the same size.
  const hindi = bilingual && promo.headlineHi ? promo.headlineHi : null;
  const longest = Math.max(promo.headline.length, hindi?.length ?? 0);
  const pairSteps = hindi ? LONG_PAIR_CHARS.filter((limit) => longest > limit).length : 0;
  // A featured dish with no badge is labelled with its category, which is also its line: say it once.
  const label = promo.label === promo.line ? null : promo.label;
  return (
    <article className={`scr-promo scr-promo-${variant} scr-kind-${promo.kind}${hindi ? ' has-hi' : ''}${pairSteps > 0 ? ` is-long-pair-${pairSteps}` : ''}${longest > LONGEST_CHARS ? ' is-longest' : ''}`}>
      <div className="scr-promo-art">
        {qrSvg ? (
          <figure className="scr-qr-wrap">
            <span className="scr-qr" role="img" aria-label="QR code" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <figcaption className="scr-qr-hint">Scan with your phone camera</figcaption>
          </figure>
        ) : (
          <Plate emoji={promo.emoji} photo={promo.photo} size="lg" />
        )}
      </div>
      <div className="scr-promo-copy">
        {label || promo.hours ? (
          <p className="scr-promo-tags">
            {label ? <span className="scr-promo-label">{label}</span> : null}
            {promo.hours ? <span className="scr-promo-hours">{promo.hours}</span> : null}
          </p>
        ) : null}
        <h2 className={`scr-promo-headline${promo.headline.length > LONG_HEADLINE_CHARS ? ' is-long' : ''}`} lang={DEVANAGARI.test(promo.headline) ? 'hi' : undefined}>{promo.headline}</h2>
        {hindi ? (
          <p className="scr-promo-hi" lang="hi">
            {hindi}
          </p>
        ) : null}
        <PromoLine text={promo.line} />
        {promo.price ? (
          <SizedPrice size={promo.size} className="scr-promo-sized">
            <Price amount={promo.price} was={promo.wasPrice} className={`scr-promo-price${(promo.wasPrice ?? 0) >= OLD_PRICE_ABOVE_FROM[variant] ? ' has-was-above' : ''}`} />
          </SizedPrice>
        ) : null}
        {promo.dishPrices ? (
          <ul className="scr-promo-dishes">
            {promo.dishPrices.map((dish) => (
              <li key={dish.label}>
                <span>{dish.label}</span>
                <Price amount={dish.price} />
              </li>
            ))}
          </ul>
        ) : null}
        {promo.countdown && promo.endsAt !== undefined ? <PromoCountdown endsAt={promo.endsAt} /> : null}
      </div>
    </article>
  );
}

export function AdCard({ ad, variant }: { readonly ad: LocalAd; readonly variant: 'takeover' | 'side' | 'hero' }) {
  return (
    <article className={`scr-promo scr-promo-${variant} scr-ad`}>
      <div className="scr-promo-art">
        <Plate emoji={ad.emoji} size="lg" />
      </div>
      <div className="scr-promo-copy">
        <span className="scr-ad-label">Ad by {ad.advertiser}</span>
        <h2 className="scr-promo-headline">{ad.headline}</h2>
        <PromoLine text={ad.line} />
      </div>
    </article>
  );
}

export function TickerBand({ lines }: { readonly lines: readonly string[] }) {
  // Two copies side by side make the scroll seamless; the second is hidden from screen readers.
  const run = (hidden: boolean) => (
    <span className="scr-ticker-run" aria-hidden={hidden || undefined}>
      {lines.map((line) => (
        <span key={line} className="scr-ticker-item">
          {line}
        </span>
      ))}
    </span>
  );
  return (
    <div className="scr-ticker">
      <div className="scr-ticker-track">
        {run(false)}
        {run(true)}
      </div>
    </div>
  );
}
