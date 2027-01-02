/** How wide text runs, estimated from its letters: the TV can't measure it while it lays a page out. */

export const DEVANAGARI = /\p{Script=Devanagari}/u;

function letterWidth(letter: string): number {
  if (letter === '\u094d') return -0.25; // Joins two consonants into one shape.
  if (/\p{Mn}/u.test(letter)) return 0;
  if (/\p{Mc}/u.test(letter)) return 0.3;
  if (DEVANAGARI.test(letter)) return 0.66;
  if (/[ilIj .,'’:]/.test(letter)) return 0.28;
  if (/[frt()/1-]/.test(letter)) return 0.42;
  if (/[mwMW&]/.test(letter)) return 0.88;
  return /[A-Z]/.test(letter) ? 0.7 : 0.6;
}

/** In ems of the text's own size, a little wide, for Geist and Mukta. */
export const textWidth = (text: string): number => [...text].reduce((width, letter) => width + letterWidth(letter), 0);
