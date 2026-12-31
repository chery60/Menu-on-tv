/** Files for a spreadsheet: the sales (MT-117) and what TVs played (MT-31). */

/** Excel reads UTF-8, so ₹ and Hindi, only when a file starts with this. */
const BYTE_ORDER_MARK = '\uFEFF';

/** A cell as text. A spreadsheet runs one that starts like a formula, and a dish, a promo or a table can be called anything. */
export const csvText = (value: string): string => `"${(/^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const csvFile = (columns: readonly string[], rows: readonly (readonly string[])[]): string => `${BYTE_ORDER_MARK}${[columns, ...rows].map((cells) => `${cells.join(',')}\r\n`).join('')}`;
