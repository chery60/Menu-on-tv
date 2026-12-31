import { useEffect, useState } from 'react';
import type { Pickup } from '@/features/pickup/on-tv';
import { ROOM, stripAt, WAIT } from '@/features/pickup/strip';
import { TickerBand } from './parts';

/** Orders ready to collect, by number, along the bottom of a TV (MT-40). Its height never changes, so nothing on the menu moves. */

const WORDS = {
  en: { ready: 'Ready for pickup', none: 'Your number shows here when it’s ready.', wait: (minutes: number) => `New orders take about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.` },
  hi: { ready: 'ऑर्डर तैयार', none: 'ऑर्डर तैयार होने पर आपका नंबर यहाँ दिखेगा।', wait: (minutes: number) => `नए ऑर्डर में लगभग ${minutes} मिनट लगेंगे।` },
} as const;
type Language = keyof typeof WORDS;

interface PickupStripProps {
  readonly pickup: Pickup;
  /** What the strip says things in: both on a TV with both names on every line. */
  readonly languages: readonly Language[];
  /** On a TV mounted on its side. */
  readonly isTall: boolean;
  /** The moving line of offers, on layouts that have one: it plays here while no number is up. */
  readonly ticker?: readonly string[];
  readonly clockOffsetMs: number;
}

/** What it shows now, and again when that changes by itself. */
function useStrip(pickup: Pickup, room: number, waitWidth: number, clockOffsetMs: number) {
  const [now, setNow] = useState(() => Date.now());
  // A message brings numbers newer than the last look at the clock.
  const at = Math.max(now, pickup.heardAt);
  const strip = stripAt(pickup, room, waitWidth, at, at + clockOffsetMs);
  const { until } = strip;
  useEffect(() => {
    if (until === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, until - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [until]);
  return strip;
}

export function PickupStrip({ pickup, languages, isTall, ticker, clockOffsetMs }: PickupStripProps) {
  const { numbers, group, groups, waitMinutes } = useStrip(pickup, isTall ? ROOM.tall : ROOM.wide, languages.length > 1 ? WAIT.two : WAIT.one, clockOffsetMs);
  const say = (className: string, text: (language: Language) => string) => (
    <p className={className}>
      {languages.map((language) => (
        <span key={language} lang={language}>
          {text(language)}
        </span>
      ))}
    </p>
  );
  const wait = waitMinutes === null ? null : say(`scr-ready-wait${languages.length > 1 ? ' is-two' : ''}`, (language) => WORDS[language].wait(waitMinutes));
  if (numbers.length === 0) {
    // Both, in both languages, need two lines each: how long it takes is worth more.
    const isShort = languages.length > 1 && (isTall || ticker !== undefined);
    return (
      <div className={`scr-ready scr-ready-none${ticker ? ' has-ticker' : ''}`}>
        <div className="scr-ready-words">
          {wait && isShort ? null : say('scr-ready-soon', (language) => WORDS[language].none)}
          {wait}
        </div>
        {ticker ? <TickerBand lines={ticker} /> : null}
      </div>
    );
  }
  return (
    <div className="scr-ready scr-ready-on">
      {say(`scr-ready-label${languages.length > 1 ? ' is-two' : ''}`, (language) => WORDS[language].ready)}
      <ul className="scr-ready-numbers">
        {numbers.map(({ number, isNew }) => (
          <li key={number} className={isNew ? 'is-new' : undefined}>
            {number}
          </li>
        ))}
      </ul>
      {wait}
      {groups > 1 ? (
        <p className="scr-ready-group">
          {group}/{groups}
        </p>
      ) : null}
    </div>
  );
}
