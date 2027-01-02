import { qrPath } from '@/lib/qr-path';
import { toRaster, type Raster } from './escpos';
import type { SlipRow, SlipSize } from './slip';

/** Draws a slip on a canvas, in the page's own letters, so ₹ and Hindi print on any printer (MT-114). Browser only. */

/** In dots. Receipt printers have 8 to the millimetre. */
const FONT: Readonly<Record<SlipSize, number>> = { small: 22, normal: 26, large: 40, huge: 88 };
const LINE_HEIGHT = 1.3;
const GAP = 16;
const RULE_ROOM = 28;
const DISH_FONT = 38;
const NOTE_FONT = 30;
const QUANTITY_COLUMN = 64;
const NOTE_PADDING = 10;
/** The widest a QR code gets: all of a 58 mm printer's paper. */
const QR_WIDTH = 384;

/** The lines a text takes. Breaks at spaces; a word too long for the paper is cut between whole letters. */
export function wrap(text: string, width: number, measure: (text: string) => number): readonly string[] {
  const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const cut = (word: string): readonly string[] =>
    measure(word) <= width
      ? [word]
      : [...letters.segment(word)].reduce<readonly string[]>((parts, { segment }) => {
          const last = parts.at(-1);
          return last !== undefined && measure(last + segment) <= width ? [...parts.slice(0, -1), last + segment] : [...parts, segment];
        }, []);
  return text.split('\n').flatMap((paragraph) =>
    paragraph
      .split(/\s+/)
      .flatMap(cut)
      .reduce<readonly string[]>((lines, word) => {
        const last = lines.at(-1);
        return last !== undefined && measure(`${last} ${word}`) <= width ? [...lines.slice(0, -1), `${last} ${word}`] : [...lines, word];
      }, []),
  );
}

type Paint = (context: CanvasRenderingContext2D) => void;

/** Where everything goes. Returns how tall it is and the steps to paint it, since a canvas needs its height first. */
function layOut(rows: readonly SlipRow[], width: number, family: string, context: CanvasRenderingContext2D): { readonly height: number; readonly paint: readonly Paint[] } {
  const paint: Paint[] = [];
  let y = 0;
  const fontOf = (size: number, bold: boolean): string => `${bold ? 800 : 500} ${size}px ${family}`;
  const measureIn = (font: string) => (value: string): number => {
    context.font = font;
    return context.measureText(value).width;
  };
  const write = (lines: readonly string[], x: number, top: number, size: number, font: string, align: CanvasTextAlign = 'left'): number => {
    lines.forEach((line, index) =>
      paint.push((target) => {
        target.font = font;
        target.textAlign = align;
        target.fillText(line, x, top + index * size * LINE_HEIGHT + size);
      }),
    );
    return lines.length * size * LINE_HEIGHT;
  };

  for (const row of rows) {
    if (row.kind === 'rule') {
      const at = Math.round(y + RULE_ROOM / 2);
      paint.push((target) => {
        for (let x = 0; x < width; x += 12) target.fillRect(x, at, 7, 2);
      });
      y += RULE_ROOM;
    } else if (row.kind === 'text') {
      const size = FONT[row.size ?? 'normal'];
      const font = fontOf(size, row.bold ?? false);
      y += write(wrap(row.text, width, measureIn(font)), 0, y, size, font);
      if (row.qr) {
        const { size: side, path } = qrPath(row.qr);
        // Whole dots only: a square that covers part of a dot prints blurred, and doesn't scan.
        const scale = Math.max(1, Math.floor(Math.min(width, QR_WIDTH) / side));
        const [left, top] = [Math.floor((width - side * scale) / 2), Math.ceil(y)];
        paint.push((target) => {
          target.save();
          target.translate(left, top);
          target.scale(scale, scale);
          target.fill(new Path2D(path));
          target.restore();
        });
        y = top + side * scale;
      }
    } else if (row.kind === 'pair') {
      const size = FONT[row.size ?? 'normal'];
      const font = fontOf(size, row.bold ?? false);
      // Beside a huge number, a table's name is large: it can be long.
      const rightSize = row.size === 'huge' ? FONT.large : size;
      const rightFont = fontOf(rightSize, row.bold ?? false);
      // The left end keeps at least two fifths of the paper, however long a table's name is.
      const right = wrap(row.right, width - Math.min(measureIn(font)(row.left), width * 0.4) - GAP, measureIn(rightFont));
      const rightWidth = Math.max(...right.map(measureIn(rightFont)));
      const leftHeight = write(wrap(row.left, width - rightWidth - GAP, measureIn(font)), 0, y, size, font);
      y += Math.max(leftHeight, write(right, width, y, rightSize, rightFont, 'right'));
    } else if (row.kind === 'dish') {
      const font = fontOf(DISH_FONT, true);
      const under = fontOf(NOTE_FONT, false);
      const room = width - QUANTITY_COLUMN;
      write([String(row.quantity)], 0, y, DISH_FONT, font);
      y += write(wrap(row.name, room, measureIn(font)), QUANTITY_COLUMN, y, DISH_FONT, font);
      if (row.under) y += write(wrap(row.under, room, measureIn(under)), QUANTITY_COLUMN, y, NOTE_FONT, under);
      y += NOTE_PADDING;
    } else {
      const font = fontOf(NOTE_FONT, true);
      const left = QUANTITY_COLUMN;
      const top = y;
      const height = write(wrap(row.text, width - left - NOTE_PADDING * 2, measureIn(font)), left + NOTE_PADDING, top + NOTE_PADDING / 2, NOTE_FONT, font) + NOTE_PADDING;
      paint.push((target) => {
        target.lineWidth = 3;
        target.strokeRect(left + 1.5, top + 1.5, width - left - 3, height - 3);
      });
      y += height + NOTE_PADDING;
    }
  }
  return { height: Math.ceil(y) + NOTE_PADDING, paint };
}

export async function drawSlip(rows: readonly SlipRow[], width: number): Promise<Raster> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser can’t draw the slip.');
  const family = getComputedStyle(document.body).fontFamily;
  // Hindi letters are a file of their own, fetched only when asked for by the text itself. Without it the device's own letters do.
  const words = rows.map((row) => Object.values(row).join(' ')).join(' ');
  await Promise.all([500, 800].map((weight) => document.fonts.load(`${weight} 26px ${family}`, words).catch(() => [])));
  const { height, paint } = layOut(rows, width, family, context);
  canvas.width = width;
  canvas.height = height;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#000';
  context.strokeStyle = '#000';
  for (const step of paint) step(context);
  return toRaster(context.getImageData(0, 0, width, height).data, width, height);
}
