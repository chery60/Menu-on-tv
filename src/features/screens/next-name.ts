/** "TV 3" for the third, or the next number that nobody has: one may have been removed. */
export function nextName(word: string, taken: readonly string[]): string {
  let number = taken.length + 1;
  while (taken.includes(`${word} ${number}`)) number += 1;
  return `${word} ${number}`;
}
