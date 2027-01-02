// Runs the test server's clock from a file with how many milliseconds it is ahead of the real one.
/* eslint-disable @typescript-eslint/no-require-imports -- loaded with node --require */
const fs = require('fs');
const Real = Date;
let off = 0;
const read = () => {
  try {
    off = Number(fs.readFileSync(process.env.STAGE_CLOCK, 'utf8')) || 0;
  } catch {}
};
read();
setInterval(read, 100).unref();
globalThis.Date = class extends Real {
  constructor(...a) {
    if (a.length) super(...a);
    else super(Real.now() + off);
  }
  static now() {
    return Real.now() + off;
  }
};
Object.assign(globalThis.Date, {});
Object.defineProperties(globalThis.Date, { parse: { value: Real.parse, configurable: true, writable: true }, UTC: { value: Real.UTC, configurable: true, writable: true } });
