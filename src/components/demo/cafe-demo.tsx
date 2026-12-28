'use client';

import { Minus, Monitor, Plus, Power, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DEMO_RESTAURANT } from '@/content/demo-restaurant';
import { findDish, PRICE_STEP, withDish } from '@/features/cafe/menu';
import type { MenuItem } from '@/features/screen/types';
import type { CafeView } from './cafe/layout';
import type { Cafe } from './cafe/scene';
import type { TvFonts } from './cafe/tv-canvas';

export interface CafeLabels {
  readonly sceneLabel: string;
  readonly loading: string;
  readonly failed: string;
  readonly hint: string;
  readonly toTv: string;
  readonly toRoom: string;
  readonly turnOff: string;
  readonly turnOn: string;
  readonly fullScreen: { readonly label: string; readonly href: string };
  readonly phone: { readonly title: string; readonly note: string; readonly soldOut: string; readonly dishes: readonly string[] };
}

type Status = 'loading' | 'ready' | 'failed';

/** A beat in the dark before the TV wakes, so the visitor sees it happen. */
const DARK_MS = 900;

/** The site's own font families, from the variables the root layout sets, so the TV matches the page. */
function readFonts(element: HTMLElement): TvFonts {
  const style = getComputedStyle(element);
  const family = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return { display: family('--font-archivo', 'Arial Black, sans-serif'), text: family('--font-geist', 'system-ui, sans-serif'), mono: family('--font-geist-mono', 'ui-monospace, monospace') };
}

async function loadFonts(fonts: TvFonts): Promise<void> {
  // Canvas text only uses a font that has loaded, so ask for the faces the TV draws with first.
  await Promise.allSettled([`800 40px ${fonts.display}`, `500 22px ${fonts.text}`, `600 18px ${fonts.mono}`].map((font) => document.fonts.load(font)));
}

interface DishRowProps {
  readonly dish: MenuItem;
  readonly soldOutLabel: string;
  readonly onPrice: (price: number, from: HTMLElement) => void;
  readonly onSoldOut: (soldOut: boolean, from: HTMLElement) => void;
}

function DishRow({ dish, soldOutLabel, onPrice, onSoldOut }: DishRowProps) {
  const soldOut = dish.soldOut === true;
  return (
    <li className="mtv-cafe-dish" data-sold-out={soldOut}>
      <span className="mtv-cafe-dish-name">{dish.name}</span>
      <span className="mtv-cafe-stepper">
        <button type="button" aria-label={`Lower the price of ${dish.name}`} onClick={(event) => onPrice(dish.price - PRICE_STEP, event.currentTarget)}>
          <Minus aria-hidden="true" />
        </button>
        <span className="mtv-cafe-price">₹{dish.price}</span>
        <button type="button" aria-label={`Raise the price of ${dish.name}`} onClick={(event) => onPrice(dish.price + PRICE_STEP, event.currentTarget)}>
          <Plus aria-hidden="true" />
        </button>
      </span>
      <button type="button" className="mtv-cafe-switch" role="switch" aria-checked={soldOut} aria-label={`${dish.name}: ${soldOutLabel}`} onClick={(event) => onSoldOut(!soldOut, event.currentTarget)}>
        {soldOutLabel}
      </button>
    </li>
  );
}

/** The sample café in 3D, with an owner's phone beside it: change a dish there and the TV on the wall follows. */
export function CafeDemo({ labels, children }: { readonly labels: CafeLabels; readonly children: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cafeRef = useRef<Cafe | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [view, setView] = useState<CafeView>('room');
  const [on, setOn] = useState(true);
  const [restaurant, setRestaurant] = useState(DEMO_RESTAURANT);
  const [said, setSaid] = useState('');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const stop = new AbortController();
    let wake: ReturnType<typeof setTimeout> | undefined;
    const fonts = readFonts(host);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    Promise.all([import('./cafe/scene'), loadFonts(fonts)])
      .then(([{ createCafe }]) => createCafe(host, { restaurant: DEMO_RESTAURANT, fonts, reducedMotion, coarse: matchMedia('(pointer: coarse)').matches }, stop.signal))
      .then((cafe) => {
        if (stop.signal.aborted) {
          cafe.dispose();
          return;
        }
        cafeRef.current = cafe;
        setStatus('ready');
        wake = setTimeout(() => cafe.setPower(true), DARK_MS);
      })
      .catch(() => {
        // No WebGL, or a file failed to load: the picture of the lit café stays, with a line saying so.
        if (!stop.signal.aborted) setStatus('failed');
      });
    return () => {
      stop.abort();
      clearTimeout(wake);
      cafeRef.current?.dispose();
      cafeRef.current = null;
    };
  }, []);

  const change = (dish: MenuItem, edit: Partial<Pick<MenuItem, 'price' | 'soldOut'>>, from: HTMLElement) => {
    const next = withDish(restaurant, dish.id, edit);
    const now = findDish(next, dish.id);
    if (!now || (now.price === dish.price && now.soldOut === dish.soldOut)) return;
    const box = from.getBoundingClientRect();
    setRestaurant(next);
    setOn(true);
    setSaid(edit.price === undefined ? `${dish.name} is ${now.soldOut ? 'marked sold out' : 'back'} on the TV.` : `${dish.name} is now ₹${now.price} on the TV.`);
    cafeRef.current?.change(next, dish.id, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };

  const togglePower = () => {
    cafeRef.current?.setPower(!on);
    setOn(!on);
  };

  const toggleView = () => {
    const next: CafeView = view === 'room' ? 'tv' : 'room';
    cafeRef.current?.setView(next);
    setView(next);
  };

  const dishes = labels.phone.dishes.map((id) => findDish(restaurant, id)).filter((dish) => dish !== undefined);

  return (
    <div className="mtv-cafe" data-status={status} data-view={view} data-beside>
      <div className="mtv-cafe-copy">{children}</div>
      <div className="mtv-cafe-stage" role="img" aria-label={labels.sceneLabel}>
        <picture className="mtv-cafe-poster">
          <source media="(max-width: 999px)" srcSet={`/demo/cafe-1/poster-${status === 'failed' ? 'lit' : 'dark'}-narrow.webp`} />
          <img src={`/demo/cafe-1/poster-${status === 'failed' ? 'lit' : 'dark'}.webp`} alt="" fetchPriority="high" />
        </picture>
        {/* three.js owns this element's children; React renders nothing into it. */}
        <div ref={hostRef} className="mtv-cafe-host" />
      </div>
      {status === 'failed' ? (
        <p className="mtv-cafe-note">{labels.failed}</p>
      ) : (
        <section className="mtv-cafe-phone" aria-label={labels.phone.title}>
          <header>
            <h2>{labels.phone.title}</h2>
            <p>{labels.phone.note}</p>
          </header>
          <ul>
            {dishes.map((dish) => (
              <DishRow key={dish.id} dish={dish} soldOutLabel={labels.phone.soldOut} onPrice={(price, from) => change(dish, { price }, from)} onSoldOut={(soldOut, from) => change(dish, { soldOut }, from)} />
            ))}
          </ul>
          <p className="sr-only" role="status">
            {said}
          </p>
        </section>
      )}
      <div className="mtv-cafe-bar">
        {status === 'ready' ? (
          <>
            <button type="button" onClick={toggleView}>
              {view === 'room' ? <Monitor aria-hidden="true" /> : <Undo2 aria-hidden="true" />}
              {view === 'room' ? labels.toTv : labels.toRoom}
            </button>
            <button type="button" onClick={togglePower}>
              <Power aria-hidden="true" />
              {on ? labels.turnOff : labels.turnOn}
            </button>
          </>
        ) : null}
        <a href={labels.fullScreen.href}>{labels.fullScreen.label}</a>
        <span className="mtv-cafe-hint">{status === 'ready' ? labels.hint : status === 'loading' ? labels.loading : null}</span>
      </div>
    </div>
  );
}
