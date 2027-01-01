#!/usr/bin/env node
// Usage: node src/verify/check-menu-whole.mjs
// Every dish of an ordinary menu is on the TV, measured in headless Chrome from the source (no build): a badge or a second
// line once pushed the last category past the edge of the screen. Chrome comes from CHROME_PATH, or the default macOS install.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9343;
const PORT = Number(process.env.PORT ?? 4387);

const MENU = [
  ['Biryani', 'बिरयानी', [['Hyderabadi chicken dum biryani', 'हैदराबादी चिकन दम बिरयानी', 'bestseller'], ['Lucknowi mutton biryani', 'लखनवी मटन बिरयानी'], ['Paneer tikka biryani with raita', 'पनीर टिक्का बिरयानी और रायता', 'new'], ['Egg biryani', 'अंडा बिरयानी']]],
  ['Main course', 'मुख्य व्यंजन', [['Paneer butter masala', 'पनीर बटर मसाला', 'bestseller'], ['Chicken tikka masala', 'चिकन टिक्का मसाला'], ['Kadhai mushroom and green peas', 'कड़ाही मशरूम और हरी मटर', 'spicy'], ['Dal makhani', 'दाल मखनी']]],
  ['Breads', 'रोटी', [['Butter garlic naan', 'बटर गार्लिक नान'], ['Stuffed aloo pyaz kulcha', 'आलू प्याज़ कुलचा', 'chef'], ['Tandoori roti', 'तंदूरी रोटी']]],
  ['Starters', 'स्टार्टर', [['Chicken malai tikka (6 pieces)', 'चिकन मलाई टिक्का', 'bestseller'], ['Hara bhara kebab', 'हरा भरा कबाब'], ['Crispy corn with salt and pepper', 'क्रिस्पी कॉर्न', 'new']]],
  ['Desserts', 'मिठाई', [['Gulab jamun with ice cream', 'गुलाब जामुन और आइसक्रीम', 'bestseller'], ['Kulfi falooda', 'कुल्फ़ी फ़ालूदा']]],
];
const dish = ([name, nameHi, badge], id, price) => ({ id, name, nameHi, price, diet: 'veg', emoji: 'x', ...(badge ? { badges: [badge] } : {}) });
const ordinary = (count) => MENU.slice(0, count).map(([name, nameHi, items], c) => ({ id: `c${c}`, name, nameHi, items: items.map((item, i) => dish(item, `c${c}-${i}`, 80 + 20 * (c * 4 + i))) }));
const LONG = ['Paneer tikka kathi roll with mint chutney and extra cheese', 'पुदीने की चटनी और ज़्यादा चीज़ के साथ पनीर टिक्का काठी रोल', 'bestseller'];
/** The tallest row with nothing to give up. */
const halves = (count) => [{ id: 'half', name: 'Biryani', nameHi: 'बिरयानी', items: Array.from({ length: count }, (_, i) => ({ ...dish([`${LONG[0].slice(0, 46)} ${i}`, LONG[1]], `h${i}`, 120), sizes: [{ label: 'Half', price: 120 }, { label: 'Full', price: 1210 }] })) }];
const MENUS = {
  'four categories': ordinary(4),
  'five categories': ordinary(5),
  'one category of 40': [{ id: 'all', name: 'Menu', nameHi: 'मेन्यू', items: Array.from({ length: 40 }, (_, i) => dish(MENU[i % 5][2][i % 2], `d${i}`, 90)) }],
  '15 with half and full prices': halves(15),
  '30 with half and full prices': halves(30),
  'twelve categories of two long names': Array.from({ length: 12 }, (_, c) => ({ id: `l${c}`, name: `Rolls ${c}`, nameHi: 'रोल', items: [dish(LONG, `l${c}-0`, 240), dish(LONG, `l${c}-1`, 1240)] })),
};

const PAGE = `<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="x"></div><script type="module">
  import '/src/player/player.css';
  import { createElement } from 'react';
  import { createRoot } from 'react-dom/client';
  import { ScreenStage } from '/src/features/screen/components/screen-stage.tsx';
  import { menuFrame, paginateMenu } from '/src/features/screen/loop.ts';
  import { rowWeightFor } from '/src/features/screen/language.ts';
  const box = document.querySelector('#x');
  const root = createRoot(box);
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  // One page of the menu at a time, as the TV shows it; the names of the dishes that aren't on the screen come back.
  window.missing = async (categories, layout, language) => {
    box.style.cssText = layout === 'portrait' ? 'width:720px;height:1280px' : 'width:1280px;height:720px';
    const seen = new Set();
    for (const page of paginateMenu(categories, menuFrame(layout), rowWeightFor(language))) {
      const restaurant = { id: 'r', name: 'Masala Mornings', tagline: 'Since 1987', taxNote: 'Taxes included', categories: page, promos: [], ads: [], ticker: [] };
      root.render(createElement(ScreenStage, { key: page[0].id, restaurant, layout, theme: 'paper', language }));
      await wait(60);
      await document.fonts.ready;
      await wait(20);
      const zone = box.querySelector('.scr-columns').getBoundingClientRect();
      const dishes = page.flatMap(({ items }) => items);
      [...box.querySelectorAll('.scr-row')].forEach((row, i) => {
        const { left, right, top, bottom } = row.getBoundingClientRect();
        if (left >= zone.left - 1 && right <= zone.right + 1 && top >= zone.top - 1 && bottom <= zone.bottom + 1) seen.add(dishes[i].id);
      });
    }
    return categories.flatMap(({ items }) => items).filter(({ id }) => !seen.has(id)).map(({ name }) => name);
  };
</script>`;

const cacheDir = mkdtempSync(join(tmpdir(), 'mtv-menu-whole-'));
const site = await createServer({
  configFile: false,
  root: ROOT,
  logLevel: 'error',
  cacheDir,
  publicDir: join(ROOT, 'public'),
  server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false, ws: false, watch: null, fs: { strict: false } },
  // As the player is built: Preact in React's place.
  resolve: { alias: [{ find: /^react-dom\/client$/, replacement: 'preact/compat/client' }, { find: /^react-dom$/, replacement: 'preact/compat' }, { find: /^react\/jsx-(dev-)?runtime$/, replacement: 'preact/jsx-runtime' }, { find: /^react$/, replacement: 'preact/compat' }, { find: /^@\//, replacement: `${ROOT}src/` }] },
  oxc: { jsx: { runtime: 'automatic', development: false } },
  define: { 'process.env.NODE_ENV': '"production"' },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  plugins: [{ name: 'page', configureServer: (server) => void server.middlewares.use('/whole', async (_, response) => response.setHeader('content-type', 'text/html').end(await server.transformIndexHtml('/whole', PAGE))) }],
});
await site.listen();
const profile = mkdtempSync(join(tmpdir(), 'mtv-whole-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1400,1400', 'about:blank'], { stdio: 'ignore' });

let failed = 0;
try {
  let target;
  for (let i = 0; i < 100 && !target; i += 1) {
    const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(`http://127.0.0.1:${PORT}/whole`)}`, { method: 'PUT' }).catch(() => undefined);
    if (response?.ok) target = await response.json();
    else await new Promise((done) => setTimeout(done, 100));
  }
  if (!target) throw new Error(`Chrome did not open its debugging port (${CHROME})`);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((open) => socket.addEventListener('open', open, { once: true }));
  let sent = 0;
  const evaluate = (expression) =>
    new Promise((done, fail) => {
      const id = (sent += 1);
      const hear = ({ data }) => {
        const answer = JSON.parse(data);
        if (answer.id !== id) return;
        socket.removeEventListener('message', hear);
        const { result, exceptionDetails } = answer.result;
        if (exceptionDetails) fail(new Error(exceptionDetails.exception?.description ?? exceptionDetails.text));
        else done(result.value);
      };
      socket.addEventListener('message', hear);
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
  for (let i = 0; i < 100 && !(await evaluate('!!window.missing')); i += 1) await new Promise((done) => setTimeout(done, 100));
  for (const layout of ['split', 'lbar', 'board', 'ticker', 'portrait'])
    for (const language of ['en', 'en-hi'])
      for (const [name, menu] of Object.entries(MENUS)) {
        const missing = await evaluate(`window.missing(${JSON.stringify(menu)}, '${layout}', '${language}')`);
        if (missing.length > 0) failed += 1;
        console.log(`${missing.length === 0 ? 'PASS' : 'FAIL'} ${layout} ${language}, ${name}${missing.length === 0 ? '' : ` :: ${missing.length} not on the TV: ${missing.slice(0, 3).join(', ')}`}`);
      }
  socket.close();
} finally {
  chrome.kill();
  await new Promise((done) => chrome.once('exit', done));
  await site.close();
  for (const folder of [profile, cacheDir])
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      console.log(`Left a temporary folder behind: ${folder}`); // Chrome can still be writing there; it says nothing about the menu.
    }
}
process.exit(failed === 0 ? 0 : 1);
