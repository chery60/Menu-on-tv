/**
 * Keeps every word of a promo's headline whole: one word can be wider than its card, like "Independence" on Portrait.
 * The names go narrow first, as a menu row's do, then smaller together, and a word breaks only when it would be too
 * small to read from the queue (screen.css breaks it).
 */

/** The smallest a headline gets, as a part of the TV's short side: the size the longest names already have. */
const SMALLEST = 0.036;
const NAMES = '.scr-promo-headline, .scr-promo-hi';

const textSize = (element: Element): number => parseFloat(getComputedStyle(element).fontSize);

/** How wide the longest word is. Read from the page: how wide a letter runs depends on the TV's own fonts too. */
function longestWord(element: HTMLElement): number {
  element.style.width = 'min-content';
  const { offsetWidth } = element;
  element.style.width = '';
  return offsetWidth;
}

function fitNames(card: Element, room: number): void {
  const names = [...card.querySelectorAll<HTMLElement>(NAMES)];
  const widest = (): number => Math.max(...names.map(longestWord));
  names.forEach((name) => {
    name.style.fontSize = '';
    name.classList.remove('is-narrow');
  });
  if (names.length === 0 || widest() <= room) return;
  names.forEach((name) => name.classList.add('is-narrow'));
  const width = widest();
  if (width <= room) return;
  const tv = card.closest('.scr');
  const smallest = tv ? Math.min(tv.clientWidth, tv.clientHeight) * SMALLEST : 0;
  // A pixel under, as widths come back rounded.
  const sizes = names.map((name) => Math.min(textSize(name), Math.max(smallest, (textSize(name) * (room - 1)) / width)));
  names.forEach((name, index) => (name.style.fontSize = `${sizes[index]}px`));
}

/** Two dishes with their prices: a long word goes narrow before it can push a price off the card. */
function fitDishes(card: Element): void {
  const list = card.querySelector('.scr-promo-dishes');
  if (!list) return;
  list.classList.remove('is-narrow');
  const isFull = [...list.children].some((row) => {
    const [name, price] = row.children as HTMLCollectionOf<HTMLElement>;
    return longestWord(name) + price.offsetWidth > row.clientWidth;
  });
  list.classList.toggle('is-narrow', isFull);
}

export function fitWords(card: Element): void {
  const copy = card.querySelector('.scr-promo-copy');
  if (!copy || copy.clientWidth === 0) return;
  fitNames(card, copy.clientWidth);
  fitDishes(card);
}
