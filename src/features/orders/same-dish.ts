interface DishLine {
  readonly id: string;
  readonly itemId: string;
  readonly size: string;
  readonly note: string;
  readonly state: string;
  readonly quantity: number;
}

/**
 * A combo that covers some of a dish splits it into two lines, one at each price. Cooks and the counter see
 * "2 Masala chai", not "1 Masala chai" twice: the lines are joined when they are made the same way and are as far along.
 */
export function sameDishTogether<Line extends DishLine>(lines: readonly Line[]): readonly (Line & { readonly lineIds: readonly string[] })[] {
  const keyOf = ({ itemId, size, note, state }: Line): string => JSON.stringify([itemId, size, note, state]);
  return [...new Set(lines.map(keyOf))].map((key) => {
    const same = lines.filter((line) => keyOf(line) === key);
    return { ...same[0], quantity: same.reduce((sum, line) => sum + line.quantity, 0), lineIds: same.map((line) => line.id) };
  });
}
