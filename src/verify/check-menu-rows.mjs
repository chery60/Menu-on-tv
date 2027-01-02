#!/usr/bin/env node
// Usage: node src/verify/check-menu-rows.mjs
// A menu row as the TV draws it, measured in headless Chrome from the source (no build): the calories and the dotted
// line sit right under the dish's last line, the longest serving stays in its column, a badge leaves air over Hindi vowel
// marks, a dish that sells out moves no other, no row is taller than loop.ts counts it, on Portrait's wide column the
// Hindi and the sizes beside a name are whole, and Portrait's words and ready numbers keep 5% from its top and bottom. Chrome comes from CHROME_PATH, or the default macOS install.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9342;
const SITE_PORT = Number(process.env.PORT ?? 4387);
/** In cqmin, on a 1920 by 1080 TV: 10.8px. */
const CQMIN = 10.8;
const STANDARD_ROW = 5.2; // what loop.ts counts as one row
/** Of a row: what the counts in loop.ts and name-fit.ts are rounded by. A column has far more to spare. */
const ROUNDING = 0.1;
const MAX_GAP = 0.9; // between a dish's last line and its calories
const MIN_AIR = 0.35; // between a badge and the tallest vowel mark under it
const PX = 0.5;
/** Of a Portrait TV's height. Its promo card and ready strip reach past this, with their borders and backgrounds only. */
const SAFE_PERCENT = 5;

const NAMES = [
  ['Amritsari dum biryani', 'अमृतसरी चावल'],
  ['Double cheese dum biryani', 'डबल चीज़ चावल'],
  ['Schezwan kathi roll', 'शेज़वान रोल'],
  ['Mushroom kathi roll with mint chutney', 'मशरूम रोल पुदीना चटनी के साथ'],
  ['Hyderabadi vegetable dum biryani with raita', 'हैदराबादी सब्ज़ी दम बिरयानी और रायता'],
  ['Chilli chicken', 'चिली चिकन'],
  ['Kulfi', 'कुल्फ़ी'],
  ['Paneer tikka roll', 'पनीर टिक्का रोल'],
  ['Masala dosa with sambar', 'सांभर के साथ मसाला डोसा'],
  ['MUTTON ROGAN JOSH', 'मटन रोगन जोश'],
  // No Hindi name: on the Hindi pass these stay in English.
  ['Cold coffee with ice cream', undefined],
  ['Party snack platter', undefined],
  ['Mysore masala dosa', undefined],
  ['MUTTON ROGAN JOSH', undefined],
  ['Chocolate walnut brownie', undefined],
  ['Paneer butter masala with naan and a glass of sweet lassi', undefined],
];
const BADGES = [undefined, 'bestseller', 'new', 'chef', 'spicy', 'jain'];
const PRICES = [{ price: 20 }, { price: 168 }, { price: 1250 }, { price: 60, sizes: [{ label: 'Half', price: 60 }, { label: 'Full', price: 110 }] }];
/** The last is the longest an owner can type: 24 letters of serving. */
const FACTS = [{}, { kcal: 269, allergens: ['gluten', 'milk', 'tree-nut'] }, { kcal: 9999, serving: 'Full plate, about 350 gm' }];
const DISHES = NAMES.flatMap(([name, nameHi]) => BADGES.flatMap((badge) => PRICES.flatMap((price) => FACTS.map((facts) => ({ name, nameHi, diet: 'veg', emoji: 'x', ...price, ...facts, ...(badge ? { badges: [badge] } : {}) }))))).map((dish, i) => ({ id: `d${i}`, ...dish }));
/** Split's column, the widest landscape one and Portrait's; with room for every second line, and with room for few. */
const WIDTHS = [48.8, 58, 91];
const ROOMS = { roomy: 400, tight: 26 };
const PAGE = 12;

let failed = 0;
const check = (bad, label) => {
  if (bad.length > 0) failed += 1;
  console.log(`${bad.length === 0 ? 'PASS' : 'FAIL'} ${label}${bad.length === 0 ? '' : ` :: ${bad.length}, such as ${[...new Set(bad)].slice(0, 4).join(' | ')}`}`);
};

const site = await createServer({
  configFile: false,
  root: ROOT,
  logLevel: 'error',
  cacheDir: join(tmpdir(), 'mtv-check-menu-rows'),
  publicDir: join(ROOT, 'public'),
  server: { port: SITE_PORT, strictPort: true, host: '127.0.0.1', hmr: false, ws: false, watch: null },
  resolve: { alias: [{ find: /^@\//, replacement: `${ROOT}src/` }] },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  plugins: [{ name: 'page', configureServer: (server) => void server.middlewares.use('/rows', (_, response) => response.setHeader('content-type', 'text/html').end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/src/player/player.css"><body><div id="x"></div>')) }],
});
await site.listen();
const { createElement } = createRequire(import.meta.url)('react');
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server');
const { MenuColumns } = await site.ssrLoadModule('/src/features/screen/components/parts.tsx');
const { ScreenStage } = await site.ssrLoadModule('/src/features/screen/components/screen-stage.tsx');
const { itemRows } = await site.ssrLoadModule('/src/features/screen/loop.ts');
const { fitNames, fitWideRows } = await site.ssrLoadModule('/src/features/screen/name-fit.ts');

const profile = mkdtempSync(join(tmpdir(), 'mtv-rows-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
const target = await (async () => {
  for (let i = 0; i < 100; i += 1) {
    const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(`http://127.0.0.1:${SITE_PORT}/rows`)}`, { method: 'PUT' }).catch(() => undefined);
    if (response?.ok) return response.json();
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`Chrome did not open its debugging port (${CHROME})`);
})();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((open) => socket.addEventListener('open', open, { once: true }));
const waiting = new Map();
socket.addEventListener('message', ({ data }) => {
  const { id, result } = JSON.parse(data);
  waiting.get(id)?.(result);
  waiting.delete(id);
});
const evaluate = async (expression) => {
  const id = waiting.size + Math.floor(performance.now() * 1000);
  const { result, exceptionDetails } = await new Promise((done) => {
    waiting.set(id, done);
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};

/** In the page: every row's height, the distance from its last line to its calories and dotted line, and the air under its badge. */
async function measure(html) {
  const x = document.querySelector('#x');
  x.innerHTML = html;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await document.fonts.ready;
  const pen = (window.pen ??= document.createElement('canvas').getContext('2d'));
  const box = (element) => element?.getBoundingClientRect();
  /** The top of the letters' own ink on the first line, vowel marks and all. */
  const inkTop = (element) => {
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(element);
    pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const mark = Object.assign(document.createElement('span'), { style: 'display:inline-block' });
    element.prepend(mark);
    const baseline = box(mark).bottom;
    mark.remove();
    return baseline - pen.measureText(element.textContent).actualBoundingBoxAscent;
  };
  return [...x.querySelectorAll('.scr-row')].map((row) => {
    const [label, badge, hindi, facts, leader, sizes] = ['.scr-row-label', '.scr-badge', '.scr-hi', '.scr-facts', '.scr-leader', '.scr-sizes'].map((name) => row.querySelector(name));
    const last = Math.max(...[label, badge, hindi].filter(Boolean).map((one) => box(one).bottom - Number.parseFloat(getComputedStyle(one).paddingBottom)));
    const isUnder = badge && hindi && box(hindi).left < box(badge).right && box(hindi).right > box(badge).left && box(badge).bottom <= box(hindi).bottom;
    const prices = [...row.querySelectorAll('.scr-price, .scr-size-label, .scr-sold-out')].filter((one) => getComputedStyle(one).visibility !== 'hidden');
    const isBeside = row.querySelector('.scr-row-title > .scr-hi') !== null;
    const isWhole = !isBeside || ([label, hindi].every((one) => one.scrollWidth <= one.clientWidth + 1) && Math.max(...[...label.parentElement.children].map((one) => box(one).right)) <= Math.min(...prices.map((one) => box(one).left)));
    // On one line, and wider than its place. A name given two lines may still be too long for them.
    const isTrimmed = [label, isBeside ? undefined : hindi].some((one) => one && !one.classList.contains('is-wrap') && one.scrollWidth > one.clientWidth + 1);
    return { isBeside, isWhole, isTrimmed, height: box(row).height, facts: facts && !sizes ? box(facts).top - last : null, past: facts ? Math.max(...[...facts.children].map((one) => box(one).right)) - box(row).right : null, leader: sizes ? null : box(leader).bottom - last, air: isUnder ? inkTop(hindi) - box(badge).bottom : null };
  });
}

/** In the page: how far each word, price, veg mark and code stands from the TV's top and bottom, by the ink of its letters. */
async function measureEdges(html) {
  const x = document.querySelector('#x');
  x.innerHTML = html;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await document.fonts.ready;
  const tv = x.firstElementChild.getBoundingClientRect();
  const pen = (window.pen ??= document.createElement('canvas').getContext('2d'));
  const seen = [...x.querySelectorAll('.scr-diet, .scr-qr')].map((mark) => [mark.className, mark.getBoundingClientRect().top, mark.getBoundingClientRect().bottom]);
  const texts = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    const element = text.parentElement;
    // Our own name on a free TV has always stood in the margin: nothing a guest needs.
    if (!text.data.trim() || element.closest('.scr-powered') || getComputedStyle(element).visibility === 'hidden') continue;
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(element);
    pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const ink = pen.measureText(text.data);
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = [...range.getClientRects()];
    if (lines.length === 0) continue;
    const spare = (lines[0].height - ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2;
    seen.push([text.data, lines[0].top + spare + ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent, lines.at(-1).bottom - spare - ink.fontBoundingBoxDescent + ink.actualBoundingBoxDescent]);
  }
  return { numbers: x.querySelectorAll('.scr-ready-numbers li').length, seen: seen.map(([what, top, bottom]) => [what, ((top - tv.top) / tv.height) * 100, ((tv.bottom - bottom) / tv.height) * 100]) };
}

/** Portrait with ready numbers, with none, and with no strip, over a special and a code to scan, in each language. */
async function checkPortraitEdges() {
  const close = [];
  let nearest = Infinity;
  let numbersSeen = 0;
  const items = DISHES.filter((_, i) => i % 7 === 0).slice(0, 24);
  const special = { id: 'p', kind: 'special', label: 'Today’s special', headline: NAMES[4][0], headlineHi: NAMES[4][1], line: 'With raita and salad', price: 240, wasPrice: 320, emoji: 'x' };
  const scan = { id: 'q', kind: 'scan', label: 'Scan me', headline: 'Order from your table', line: 'No app needed', emoji: 'x', qrUrl: 'https://example.com' };
  const ready = (numbers, waitMinutes) => ({ waitMinutes, heardAt: Date.now(), numbers: numbers.map((number) => ({ number, readyAt: Date.now() - 1000 })) });
  for (const language of ['en', 'en-hi', 'en-then-hi'])
    for (const promo of [special, scan])
      for (const fssai of [false, true])
        for (const [state, pickup] of [['no strip', undefined], ['no numbers', ready([], null)], ['a wait', ready([], 12)], ['numbers', ready([57, 520, 1204], 12)]]) {
          const restaurant = { id: 'r', name: 'Masala Mornings', tagline: 'Since 1987', taxNote: 'Prices include taxes', categories: [{ id: 'c', name: 'Mains', nameHi: 'मुख्य व्यंजन', items }], promos: [promo], ads: [], ticker: [], fssai };
          const stage = renderToStaticMarkup(createElement(ScreenStage, { restaurant, layout: 'portrait', theme: 'paper', language, qrCodes: { q: '<svg viewBox="0 0 1 1"></svg>' }, pickup, still: true }));
          const { numbers, seen } = await evaluate(`(${measureEdges})(${JSON.stringify(`<div style="position:relative;width:1080px;height:1920px">${stage}</div>`)})`);
          numbersSeen += numbers;
          for (const [what, top, bottom] of seen) {
            nearest = Math.min(nearest, top, bottom);
            if (Math.min(top, bottom) < SAFE_PERCENT) close.push(`${language} ${state} "${what}" ${Math.min(top, bottom).toFixed(2)}%`);
          }
        }
  if (numbersSeen === 0) close.push('no ready number was drawn');
  check(close, `Portrait's words, prices, marks and ready numbers keep ${SAFE_PERCENT}% from the top and bottom (the nearest is at ${nearest.toFixed(2)}%)`);
}

const found = { trimmed: [], cut: [], gap: [], past: [], leader: [], air: [], moved: [], tall: [] };
let rows = 0;
let beside = 0;
try {
  for (let i = 0; i < 100 && !(await evaluate('!!document.querySelector("#x") && document.styleSheets.length > 0')); i += 1) await new Promise((done) => setTimeout(done, 100));
  for (const [language, bilingual] of [['en', false], ['en-hi', true], ['hi', false]])
    for (const width of WIDTHS)
      for (const [room, height] of Object.entries(ROOMS)) {
        const dishes = language === 'hi' ? DISHES.map((dish) => ({ ...dish, name: dish.nameHi ?? dish.name, nameHi: undefined })) : DISHES;
        let counted = [];
        const draw = async (soldOut) => {
          const pages = Array.from({ length: Math.ceil(dishes.length / PAGE) }, (_, page) => dishes.slice(page * PAGE, (page + 1) * PAGE).map((dish) => ({ ...dish, soldOut })));
          const frame = { columns: 1, rows: height, ...(width > 58 ? { width } : {}) };
          const rowWeight = bilingual ? 1.9 : 1;
          const pageOf = (items) => fitWideRows([{ id: 'c', name: 'Mains', items }], frame, bilingual);
          counted = pages.flatMap((items) => fitNames(pageOf(items), frame, rowWeight, bilingual)[0].items.map((item) => itemRows(item, rowWeight) * STANDARD_ROW * CQMIN));
          // Rows at their own height, not spread over a page with room to spare.
          const columns = pages.map((items) => `<div style="width:${width}cqmin">${renderToStaticMarkup(createElement(MenuColumns, { categories: pageOf(items), frame, bilingual, rowWeight })).replace(/--air:[\d.]+/, '--air:1')}</div>`);
          return evaluate(`(${measure})(${JSON.stringify(`<div class="scr"${language === 'hi' ? ' lang="hi"' : ''} style="width:1920px;height:1080px;overflow:visible"><div>${columns.join('')}</div></div>`)})`);
        };
        const [before, after] = [await draw(false), await draw(true)];
        before.forEach((row, i) => {
          const { name, badges } = dishes[i];
          const at = `${language} ${width} ${room} "${name}" ${badges?.[0] ?? 'no badge'}`;
          rows += 1;
          if (row.isBeside) beside += 1;
          for (const [state, { isWhole, facts, past, leader, air }] of [['for sale', row], ['sold out', after[i]]]) {
            if (!isWhole) found.cut.push(`${at} ${state}`);
            if (facts !== null && facts > MAX_GAP * CQMIN) found.gap.push(`${at} ${state} ${(facts / CQMIN).toFixed(2)}`);
            if (past !== null && past > PX) found.past.push(`${at} ${past.toFixed(1)}px`);
            if (leader !== null && leader > PX) found.leader.push(`${at} ${state} ${(leader / CQMIN).toFixed(2)}`);
            if (air !== null && air < MIN_AIR * CQMIN) found.air.push(`${at} ${(air / CQMIN).toFixed(2)}`);
          }
          if (row.isTrimmed && room === 'roomy') found.trimmed.push(at);
          if (row.height - counted[i] > ROUNDING * STANDARD_ROW * CQMIN) found.tall.push(`${at} ${((row.height - counted[i]) / CQMIN / STANDARD_ROW).toFixed(2)} of a row`);
          if (Math.abs(row.height - after[i].height) > PX) found.moved.push(`${at} ${(after[i].height - row.height).toFixed(1)}px`);
        });
      }
  console.log(`${rows} rows, for sale and sold out; ${beside} with the Hindi beside the name`);
  check(found.gap, 'calories sit right under the last line of the dish');
  check(found.past, 'calories and the longest serving stay in the column');
  check(found.leader, 'the dotted line sits no lower than the last line of the dish');
  check(found.air, 'a badge leaves air over the vowel marks of the Hindi under it');
  check(found.trimmed, 'no name on sale is cut to one line on a page with room for two');
  check(found.cut, 'a name and the Hindi beside it are whole, clear of the price and "Sold out"');
  check(found.tall, 'no row is taller than it was counted when pages were made');
  check(found.moved, 'a row is as tall sold out as for sale');
  await checkPortraitEdges();
} finally {
  socket.close();
  chrome.kill();
  await new Promise((done) => chrome.once('exit', done));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await site.close();
}
process.exit(failed === 0 ? 0 : 1);
