/** Files for a spreadsheet: the sales (MT-117) and what TVs played (MT-31). */

/** Excel reads UTF-8, so ₹ and Hindi, only when a file starts with this. */
const BYTE_ORDER_MARK = '\uFEFF';

/** What a spreadsheet may run: some skip spaces first, and some read the full-width signs as the plain ones. */
const LIKE_A_FORMULA = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/;

/** A cell as text, whatever a dish, a promo or a table is called. */
export const csvText = (value: string): string => `"${(LIKE_A_FORMULA.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const csvFile = (columns: readonly string[], rows: readonly (readonly string[])[]): string => `${BYTE_ORDER_MARK}${[columns, ...rows].map((cells) => `${cells.join(',')}\r\n`).join('')}`;
