// The café, its server, the line to it and the devices that use it. Starts and stops only what it starts.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** Everything a run writes, and puppeteer-core, which the repository doesn't have. */
const WORK = join(process.env.QA_WORK ?? join(tmpdir(), 'menuontv-offline'), '/');
/** A copy of the repository with its own production build in it. */
const APP = process.env.APP_DIR ?? fileURLToPath(new URL('../../../', import.meta.url));
const DIST = process.env.NEXT_DIST_DIR ?? '.next';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
/** The server's port; the line to it is the next one, and the line's switch is a hundred after that. */
const PORT = Number(process.env.QA_PORT ?? 4395);
const SERVER = `http://localhost:${PORT}`,
  CONTROL = `http://localhost:${PORT + 101}`;
export const LINE = `http://localhost:${PORT + 1}`;
let puppeteer;
const START = Date.parse('2026-12-30T13:05:00+05:30');
export const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** One kind of apostrophe and one kind of space, so words match however they are typed. */
export const plain = (text) =>
  text
    .replace(/[’‘]/g, "'")
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
const pad = (token) => token.padEnd(43, 'x');

export async function until(read, ok, ms = 45_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value) || Date.now() > end) return value;
    await sleep(250);
  }
}

let offset = 0,
  server = null,
  proxy = null;
const devices = new Set();
let folder = 'shots',
  pictures = 0;
/** Every picture of a check goes to shots/<check>/, numbered in the order it was taken. */
export function picturesTo(id) {
  folder = `shots/${id}`;
  pictures = 0;
  rmSync(`${WORK}${folder}`, { recursive: true, force: true });
  mkdirSync(`${WORK}${folder}`, { recursive: true });
}
const answers = (url) =>
  fetch(url, { redirect: 'manual' }).then(
    () => true,
    () => false,
  );

async function startServer() {
  const data = (name) => `${WORK}d/${name}.json`;
  const env = {
    ...process.env,
    NEXT_DIST_DIR: DIST,
    STAGE_CLOCK: `${WORK}clock.txt`,
    NODE_OPTIONS: `--require ${JSON.stringify(`${HERE}clock.cjs`)}`,
    ACCOUNTS_DATA_FILE: data('accounts'),
    MENUS_DATA_FILE: data('menus'),
    SCREENS_DATA_FILE: data('screens'),
    PROMOS_DATA_FILE: data('promos'),
    PHOTOS_DIR: `${WORK}d/photos`,
    ORDERS_DATA_FILE: data('orders'),
    PLACES_DATA_FILE: data('places'),
    ORDERING_DATA_FILE: data('ordering'),
    WAITLIST_DATA_FILE: data('waitlist'),
    WORKSPACE_DATA_FILE: data('workspace'),
  };
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', process.env.QA_DEV ? 'dev' : 'start', '-p', String(PORT)], { cwd: process.env.APP_DIR ?? APP, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => {
      said += chunk;
      // Everything the server said, to search for what must never be in a log.
      appendFileSync(`${WORK}server.log`, chunk);
    });
  if (!(await until(() => answers(`${SERVER}/studio`), Boolean, 30_000))) throw new Error(`The server didn't start: ${said.slice(-600)}`);
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  const gone = new Promise((done) => child.once('exit', done));
  try {
    process.kill(-child.pid);
  } catch {
    return;
  }
  await Promise.race([gone, sleep(4_000)]);
}

export async function begin() {
  mkdirSync(`${WORK}d`, { recursive: true });
  try {
    puppeteer = createRequire(WORK)('puppeteer-core');
  } catch {
    throw new Error(`Put puppeteer-core in the work folder first: npm install --prefix ${JSON.stringify(WORK)} puppeteer-core@24`);
  }
  if (!existsSync(`${APP}/${DIST}/BUILD_ID`)) throw new Error(`No production build in ${DIST}. See README.md.`);
  for (const url of [SERVER, LINE, CONTROL]) if (await answers(url)) throw new Error(`${url} is taken by another program.`);
  proxy = spawn(process.execPath, [`${HERE}cut-proxy.mjs`, String(PORT + 1), String(PORT)], { detached: true, stdio: 'ignore' });
  await until(() => answers(`${CONTROL}/up`), Boolean, 5_000);
}

export async function end() {
  for (const device of [...devices]) await device.close();
  await stop(server);
  await stop(proxy);
}

const setOffset = (ms) => {
  offset = ms;
  writeFileSync(`${WORK}clock.txt`, String(ms));
};

/** A fresh café at 1:05 pm on 30 December, with the line up. */
export async function stage(options = {}) {
  for (const device of [...devices]) await device.close();
  await stop(server);
  setOffset(START - Date.now());
  for (const file of ['waitlist', 'workspace', 'places']) rmSync(`${WORK}d/${file}.json`, { force: true });
  execFileSync(process.execPath, [`${HERE}seed.mjs`, JSON.stringify(options)], { env: { ...process.env, APP_DIR: APP, DATA_DIR: `${WORK}d/` } });
  await line('reset');
  await startServer();
}

/** From here on the site is this build: the same café and address, another version. */
export async function release(folder) {
  process.env.APP_DIR = folder;
  await change('ordering', (all) => all);
}

/** Changes what the café has set, as if done elsewhere: the server is stopped and started around it. */
export async function change(file, edit) {
  await stop(server);
  const path = `${WORK}d/${file}.json`;
  writeFileSync(path, JSON.stringify(edit(JSON.parse(readFileSync(path, 'utf8')))));
  await startServer();
}

export const line = async (what) => (await fetch(`${CONTROL}/${what}`)).text();
export const passed = async (match) => (await line('log')).split('\n').filter((entry) => entry.includes(match)).length;
export const now = () => Date.now() + offset;

/** Time goes by, for the server and every device. */
export async function later(ms) {
  setOffset(offset + ms);
  for (const device of devices) await device.setClock();
  await sleep(300);
}

// ---- what the server has -----------------------------------------------------------------------------------------

const document = () => {
  for (let tries = 0; ; tries += 1) {
    try {
      return JSON.parse(readFileSync(`${WORK}d/orders.json`, 'utf8'));
    } catch (error) {
      if (tries > 5) throw error;
    }
  }
};
/** Everything recorded since the check began. */
export function recorded() {
  const { orders, bills, payments } = document();
  const ours = bills.map((entry) => entry.bill).filter((bill) => !/^b\d+$/.test(bill.id));
  return {
    all: orders.map((entry) => entry.order),
    orders: orders.map((entry) => entry.order).filter((order) => !/^o\d+$/.test(order.id)),
    bills: ours,
    payments: payments.filter((payment) => ours.some((bill) => bill.id === payment.billId)),
  };
}
/** What all the day's bills come to, in rupees, worked out from the payments alone. */
export function everyBill() {
  const sum = (match) =>
    document()
      .payments.filter((entry) => entry.restaurantId === 'r1' && match(entry))
      .reduce((all, entry) => all + (entry.kind === 'refund' ? -entry.paise : entry.paise), 0) / 100;
  return {
    takings: { kept: sum(() => true), cash: sum((entry) => entry.method === 'cash'), upi: sum((entry) => entry.method === 'upi'), card: sum((entry) => entry.method === 'card') },
  };
}
export const orderNumber = (number) => recorded().all.find((order) => order.restaurantId === 'r1' && order.number === number);
export const refOf = (order) => order.offline?.ref ?? order.paperRef ?? null;
export const recordedBy = (orders, bills, ms) =>
  until(
    async () => recorded(),
    (now) => now.orders.length >= orders && now.bills.length >= bills,
    ms,
  );

/** The numbers on the kitchen's displays, food and drinks. */
export async function ringing() {
  const boards = await Promise.all(['kitchen', 'drinks'].map(async (id) => (await (await fetch(`${SERVER}/api/kitchen/${pad(id)}/board`)).json()).data));
  return [...new Set(boards.flatMap((board) => board.tickets.map((ticket) => ticket.number)))].sort((a, b) => a - b);
}
/** One tap on the kitchen's display, which still has internet. */
export async function kitchenTap(move, display = 'kitchen') {
  const reply = await fetch(`${SERVER}/api/kitchen/${pad(display)}/moves`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(move) });
  if (!reply.ok) throw new Error(`The kitchen's tap was refused: ${reply.status} ${await reply.text()}`);
}
export const kitchenPage = `${LINE}/k/${pad('kitchen')}`;

// ---- a device ----------------------------------------------------------------------------------------------------

/** Runs in each page before its own code: this device's clock, its receipt printer, and what it said about sending. */
function inPage({ off, printer }) {
  const Real = Date;
  window.__off = off;
  window.Date = class extends Real {
    constructor(...parts) {
      if (parts.length) super(...parts);
      else super(Real.now() + window.__off);
    }
    static now() {
      return Real.now() + window.__off;
    }
  };
  window.__slips = [];
  window.__said = [];
  window.print = () => window.__slips.push('WINDOW');
  setInterval(() => {
    for (const words of document.body?.innerText.match(/Sending \d+ sales?|\d+ sales? sent/g) ?? []) if (!window.__said.includes(words)) window.__said.push(words);
  }, 60);
  if (!printer) return;
  let drawn = [];
  const paint = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
    drawn.push(text);
    return paint.call(this, text, ...rest);
  };
  const device = {
    configuration: {
      interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [{ type: 'bulk', direction: 'out', endpointNumber: 1 }] }] }],
    },
    async open() {
      if (printer === 'off') {
        drawn = [];
        throw new DOMException('The device is not there.', 'NetworkError');
      }
    },
    async close() {},
    async claimInterface() {},
    async transferOut() {
      if (drawn.length > 0) window.__slips.push(drawn.join('\n'));
      drawn = [];
      return { status: 'ok' };
    },
  };
  Object.defineProperty(navigator, 'usb', { value: { getDevices: async () => [device], requestDevice: async () => device }, configurable: true });
  try {
    localStorage.setItem('menuontv.printer', JSON.stringify({ wire: 'usb', dots: 576, tickets: false }));
  } catch {
    /* not on a page yet */
  }
}

/** The button, link or label with one of these words, in the open sheet if there is one. `near` picks the one beside those words. */
function seek(words, near, exact) {
  const plain = (text) =>
    (text ?? '')
      .replace(/[’‘]/g, "'")
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]');
  const root = [...document.querySelectorAll('dialog[open]')].filter(shown).at(-1) ?? document;
  const all = [...root.querySelectorAll('button, a, label, summary')].filter((e) => shown(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true');
  const names = (e) => [plain(e.getAttribute('aria-label')), plain(e.innerText)];
  const beside = near && new RegExp(`${plain(near).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`);
  const far = (e) => {
    let steps = 0;
    for (let at = e; at; at = at.parentElement, steps += 1) if (beside.test(names(at).join(' '))) return steps;
    return Infinity;
  };
  for (const word of words.map(plain)) {
    let hits = all.filter((e) => names(e).some((name) => (exact ? name === word : name.startsWith(word))));
    // A row that is one button is named by all it says: "Table 7 Order 11 ₹260 Take payment".
    if ((hits.length === 0 || beside) && !exact) hits = all.filter((e) => names(e).some((name) => name.includes(word)));
    if (beside)
      hits = hits
        .map((e) => [far(e), e])
        .filter(([steps]) => steps < Infinity)
        .sort((a, b) => a[0] - b[0])
        .map(([, e]) => e);
    if (hits.length > 0) return hits[0];
  }
  return null;
}

/** Runs in a page: what this device still lacks to open the page for a cut, or null. The names are those in public/counter-sw.js. */
export async function lacksForCut() {
  const keptIn = { cacheName: 'menuontv-counter', ignoreVary: true };
  const page = await caches.match('/studio/offline', keptIn);
  if (!page) return 'the page for a cut is not in its cache';
  const files = [...new Set((await page.text()).match(/\/_next\/static\/[\w\-./~%?=&]+/g))].filter((file) => /\.\w+(\?|$)/.test(file));
  if (files.length === 0) return 'the page for a cut in its cache names no files';
  const there = await Promise.all(files.map((file) => caches.match(file, keptIn)));
  const missing = files.filter((_, index) => !there[index]);
  return missing.length > 0 ? `${missing.length} of the page's ${files.length} files are not in its cache` : null;
}

/** Words weren't on the page: the check can't go on, which isn't the same as a wrong answer. */
export class Stopped extends Error {}

export class Device {
  /** `ownLine`: it has internet of its own, so the cut isn't there for it. */
  static async open(name, { who = 'o', width = 1280, height = 900, ahead = 0, printer = null, ownLine = false } = {}) {
    const device = Object.assign(new Device(), {
      name,
      base: ownLine || process.env.QA_DEV ? SERVER : LINE,
      ahead,
      printer,
      size: { width, height, deviceScaleFactor: 1, isMobile: width < 800, hasTouch: width < 800 },
      profile: `${WORK}profiles/${name}`,
      scripts: new Map(),
      errors: [],
    });
    rmSync(device.profile, { recursive: true, force: true });
    await device.start();
    await device.signIn(who);
    devices.add(device);
    return device;
  }
  async start() {
    this.browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', userDataDir: this.profile, args: ['--hide-scrollbars'] });
    this.page = await this.tab();
  }
  async tab() {
    const page = await this.browser.newPage();
    await page.setViewport(this.size);
    page.on('pageerror', (error) => this.errors.push(error.message.slice(0, 200)));
    page.on('dialog', (dialog) => {
      this.asked = dialog.message();
      void dialog.accept().catch(() => undefined);
    });
    await this.inject(page);
    return page;
  }
  async inject(page) {
    const before = this.scripts.get(page);
    if (before) await page.removeScriptToEvaluateOnNewDocument(before);
    const { identifier } = await page.evaluateOnNewDocument(inPage, { off: offset + this.ahead, printer: this.printer });
    this.scripts.set(page, identifier);
  }
  async setClock() {
    for (const page of await this.browser.pages()) {
      if (!this.scripts.has(page)) continue;
      await this.inject(page);
      await page
        .evaluate((off) => {
          window.__off = off;
        }, offset + this.ahead)
        .catch(() => undefined);
    }
  }
  /** 'o' owner, 's' staff, 'b' the other restaurant's owner, 'p' the owner signed in again after signing out, 'z' a session that has ended. */
  signIn(who) {
    return this.browser
      .defaultBrowserContext()
      .setCookie({ name: 'mt_session', value: who.repeat(43), domain: 'localhost', path: '/', httpOnly: true, expires: Math.floor(Date.now() / 1_000) + 86_400 * 30 });
  }
  async restart() {
    await this.browser.close();
    this.scripts.clear();
    await this.start();
  }
  async close() {
    devices.delete(this);
    await Promise.race([this.browser.close().catch(() => undefined), sleep(3_000)]);
    this.browser.process()?.kill('SIGKILL');
  }
  async go(path, settle = 1_200) {
    await this.page.bringToFront();
    await this.page.goto(path.startsWith('http') ? path : this.base + path, { waitUntil: 'domcontentloaded', timeout: 20_000 }).catch(() => undefined);
    await sleep(settle);
  }
  /** Opens an owner page with internet and waits until this device can work without it. */
  async ready(path = '/studio/orders') {
    const before = await passed('GET /api/studio/offline');
    await this.go(path);
    await until(
      () => passed('GET /api/studio/offline'),
      (count) => count > before,
      15_000,
    );
    const working = await until(() => this.page.evaluate(async () => Boolean((await navigator.serviceWorker?.getRegistrations())?.some((entry) => entry.active))), Boolean, 15_000);
    if (!working) throw new Stopped('This device never got what it needs to work without internet.');
    // The worker is there before the page it opens in a cut. On a busy computer that took longer than any fixed wait.
    const lacks = await until(() => this.page.evaluate(lacksForCut).catch((error) => error.message), (missing) => missing === null, 30_000);
    if (lacks !== null) throw new Stopped(`After 30 seconds this device still couldn't open without internet: ${lacks}.`);
    await sleep(1_500);
  }
  text(page = this.page) {
    return page.evaluate(() => document.body?.innerText ?? '').then(plain, () => '');
  }
  async sees(words, ms = 6_000) {
    const has = (text) => (words instanceof RegExp ? words.test(text) : text.includes(plain(words)));
    return has(await until(() => this.text(), has, ms));
  }
  async find(words, { near = null, exact = false, ms = 6_000 } = {}) {
    const end = Date.now() + ms;
    for (;;) {
      const handle = await this.page.evaluateHandle(seek, [words].flat(), near, exact).catch(() => null);
      const element = handle?.asElement();
      if (element || Date.now() > end) return element ?? null;
      await sleep(150);
    }
  }
  async tap(words, options) {
    const element = await this.find(words, options);
    if (!element) throw new Stopped(`No button with “${[words].flat().join('” or “')}”${options?.near ? ` beside “${options.near}”` : ''}. On the page: ${await this.buttons()}`);
    await this.press(element);
  }
  async press(element) {
    await element.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await sleep(80);
    await element.click();
    await sleep(350);
  }
  buttons() {
    return this.page.evaluate(() =>
      [...document.querySelectorAll('button, a')]
        .filter((e) => e.getClientRects().length > 0 && !e.closest('li'))
        .map((e) => (e.getAttribute('aria-label') ?? e.innerText).trim().replace(/\s+/g, ' ').slice(0, 40))
        .filter(Boolean)
        .slice(0, 30)
        .join(' | '),
    );
  }
  async type(label, text) {
    const box = await until(
      () =>
        this.page.evaluateHandle((wanted) => {
          const plain = (words) => (words ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
          const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
          return (
            [...root.querySelectorAll('input')].find(
              (e) =>
                e.getClientRects().length > 0 &&
                (e.type === 'text' || e.type === 'search') &&
                [plain(e.getAttribute('aria-label')), ...[...(e.labels ?? [])].map((l) => plain(l.innerText))].some((name) => name === wanted || name.startsWith(`${wanted},`)),
            ) ?? null
          );
        }, plain(label)),
      (handle) => Boolean(handle.asElement()),
      4_000,
    );
    if (!box?.asElement()) throw new Stopped(`No box called “${label}”.`);
    await box.asElement().click({ count: 3 });
    await this.page.keyboard.type(String(text));
    await sleep(150);
  }
  async dish(name) {
    const element = await until(
      () =>
        this.page
          .evaluateHandle(
            (wanted) =>
              [...document.querySelectorAll('button')].find(
                (e) =>
                  e.getClientRects().length > 0 &&
                  !e.closest('aside, dialog, header, nav') &&
                  (e.innerText.trim().startsWith(wanted) || (e.getAttribute('aria-label') ?? '').includes(wanted)),
              ) ?? null,
            name,
          )
          .then((handle) => handle.asElement()),
      Boolean,
      8_000,
    );
    if (!element) throw new Stopped(`No dish called ${name} to tap.`);
    await this.press(element);
  }
  /** Goes to a button with the Tab key alone, the way someone without a mouse does, and says whether it can be seen there. */
  async tabTo(words, { most = 80 } = {}) {
    for (let n = 0; n < most; n += 1) {
      await this.page.keyboard.press('Tab');
      const at = await this.page.evaluate(() => {
        const e = document.activeElement;
        const box = e.getBoundingClientRect(),
          style = getComputedStyle(e);
        return {
          name: (e.getAttribute('aria-label') ?? (e.innerText || e.labels?.[0]?.innerText) ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim(),
          ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
          inView: box.bottom > 0 && box.top < innerHeight,
        };
      });
      if (words instanceof RegExp ? words.test(at.name) : at.name.startsWith(words)) return at;
    }
    return null;
  }
  async pickTable(name) {
    await this.tap(['Table'], { exact: true });
    const select = await until(
      () =>
        this.page
          .evaluateHandle(
            (wanted) =>
              [...document.querySelectorAll('select')]
                .filter((e) => e.getClientRects().length > 0)
                .findLast((e) => [...e.options].some((option) => option.text.trim() === wanted)) ?? null,
            name,
          )
          .then((handle) => handle.asElement()),
      Boolean,
      4_000,
    );
    if (!select) return this.tap([name], { exact: true });
    await select.select(await select.evaluate((e, wanted) => [...e.options].find((option) => option.text.trim() === wanted).value, name));
    await sleep(200);
  }
  /** Every reference on the page, like KTP-2. */
  async refs() {
    return [...new Set((await this.text()).match(/\b[A-Z]{3}-\d+\b/g) ?? [])];
  }
  said() {
    return this.page.evaluate(() => window.__said);
  }
  /** What came out on paper since the page loaded, newest last. The browser's own print window counts as the page as it prints. */
  async paper() {
    const slips = await this.page.evaluate(() => window.__slips);
    if (slips.at(-1) !== 'WINDOW') return slips.map(plain);
    await this.page.emulateMediaType('print');
    const text = await this.text();
    await this.shot('on-paper', true);
    await this.page.emulateMediaType(null);
    return [...slips.slice(0, -1).map(plain), text];
  }
  /** Everything this browser keeps for the site, whatever it is kept in. */
  keeps() {
    return this.page.evaluate(async () => {
      const all = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((done, fail) => {
          const asked = indexedDB.open(name);
          asked.onsuccess = () => done(asked.result);
          asked.onerror = () => fail(asked.error);
        });
        for (const store of db.objectStoreNames)
          all.push(
            await new Promise((done, fail) => {
              const asked = db.transaction(store).objectStore(store).getAll();
              asked.onsuccess = () => done(JSON.stringify(asked.result));
              asked.onerror = () => fail(asked.error);
            }),
          );
        db.close();
      }
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) if (!/\.(js|css|woff2)/.test(request.url)) all.push(await (await cache.match(request)).text());
      }
      return all.join('\n');
    });
  }
  /** What someone sees; `whole` is the page from top to bottom. */
  shot(name, whole = false, page = this.page) {
    pictures += 1;
    return page.screenshot({ path: `${WORK}${folder}/${String(pictures).padStart(2, '0')}-${this.name}-${name}.png`, fullPage: whole }).catch(() => undefined);
  }
}
export const openDevices = () => [...devices];
