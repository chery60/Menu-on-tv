/**
 * What a receipt printer is sent (MT-114): ESC/POS, the language nearly all of them read. The slip goes as a picture,
 * because their own letters have no ₹ and no Hindi. Pure bytes; `printer.ts` sends them.
 */

/** A black and white picture: one bit a dot, the leftmost dot first, 1 for black. */
export interface Raster {
  readonly bytesPerRow: number;
  readonly rows: number;
  readonly data: Uint8Array;
}

const ESC = 0x1b;
const GS = 0x1d;
/** Cheap printers have small buffers, so the picture goes in short bands. */
const BAND_ROWS = 24;
/** Blank lines after the slip, about 17 mm, so the last words clear the edge where paper is torn by hand. */
const FEED_LINES = 4;
/** Anything darker than this prints. High enough to keep thin strokes of Hindi. */
const DARK = 170;

/** Turns canvas pixels (RGBA) into dots. */
export function toRaster(pixels: Uint8ClampedArray, width: number, height: number): Raster {
  const bytesPerRow = Math.ceil(width / 8);
  const data = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const light = pixels[at] * 0.299 + pixels[at + 1] * 0.587 + pixels[at + 2] * 0.114;
      if (light < DARK) data[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { bytesPerRow, rows: height, data };
}

/** Reset, the picture in bands (GS v 0), then feed (ESC d) and cut (GS V 66). A printer without a cutter may ignore the whole cut command, so it can't be what feeds. */
export function slipBytes({ bytesPerRow, rows, data }: Raster): Uint8Array<ArrayBuffer> {
  const parts: (readonly number[] | Uint8Array)[] = [[ESC, 0x40]];
  for (let top = 0; top < rows; top += BAND_ROWS) {
    const count = Math.min(BAND_ROWS, rows - top);
    parts.push([GS, 0x76, 0x30, 0, bytesPerRow & 0xff, bytesPerRow >> 8, count & 0xff, count >> 8], data.subarray(top * bytesPerRow, (top + count) * bytesPerRow));
  }
  parts.push([ESC, 0x64, FEED_LINES, GS, 0x56, 66, 0]);
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => {
    bytes.set(part, at);
    return at + part.length;
  }, 0);
  return bytes;
}

/** Asks how the paper is (DLE EOT 4). Many cheap printers never answer, which says nothing either way. */
export const ASK_PAPER: Uint8Array<ArrayBuffer> = new Uint8Array([0x10, 0x04, 4]);

/** Only a byte shaped like a status answer counts: bits 0 and 7 are off, 1 and 4 on. Both end-of-paper bits on is none left. */
export const saysNoPaper = (answer: Uint8Array): boolean => answer.some((byte) => (byte & 0x93) === 0x12 && (byte & 0x60) === 0x60);
