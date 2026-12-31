import QRCode from 'qrcode';

/** The empty border every scanner needs, in modules. */
const QUIET = 4;
/** Above this many modules a side, a lighter error correction makes a coarser code, which a receipt printer needs more. */
const FINE_FROM = 113;

export interface QrPath {
  /** One side, in modules, with the empty border: `viewBox={`0 0 ${size} ${size}`}`. */
  readonly size: number;
  /** The dark squares, for an SVG `<path d>` or a canvas `Path2D`. Draw it black on white. */
  readonly path: string;
}

/** A QR code drawn at once, in a browser or on the server, so it can follow an amount as it is typed. */
export function qrPath(text: string): QrPath {
  const usual = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
  const { size, data } = usual.size < FINE_FROM ? usual : QRCode.create(text, { errorCorrectionLevel: 'L' }).modules;
  const rows = Array.from({ length: size }, (_, y) => {
    const row = Array.from({ length: size }, (_, x) => (data[y * size + x] ? '1' : '0')).join('');
    return [...row.matchAll(/1+/g)].map(({ 0: run, index }) => `M${index + QUIET} ${y + QUIET}h${run.length}v1h-${run.length}z`).join('');
  });
  return { size: size + QUIET * 2, path: rows.join('') };
}
