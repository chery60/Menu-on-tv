import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, it } from 'vitest';

/** The counter prices and bills on the device while there is no internet (MT-115), so none of this may need the server. */

const SHARED = ['features/orders/offline-contract.ts', 'features/orders/served.ts', 'features/orders/pricing.ts', 'features/orders/settle.ts', 'features/orders/upi.ts', 'lib/qr-path.ts', 'lib/local-date.ts'];
const src = fileURLToPath(new URL('../../', import.meta.url));

it('what the counter needs without internet is built for a browser with nothing of the server in it', async () => {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: { '@': src.slice(0, -1) } },
    build: { write: false, minify: false, lib: { entry: SHARED.map((path) => `${src}${path}`), formats: ['es'] } },
  });
  const code = [built].flat().flatMap((bundle) => ('output' in bundle ? bundle.output : [])).map((file) => ('code' in file ? file.code : '')).join('\n');
  for (const name of ['servedNow', 'dealsServed', 'dealsOnAir', 'billLines', 'upiLink', 'qrPath', 'localClock']) expect(code).toContain(name);
  // How Vite marks a Node module it can't give a browser.
  expect(code).not.toMatch(/browser[-_]external|server-only/);
}, 30_000);
