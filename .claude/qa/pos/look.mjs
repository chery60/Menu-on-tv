// A phone or a computer on the café's own server: opens pages, reads what a person reads, and measures what must fit.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const WORK = process.env.QA_WORK; // a folder with puppeteer-core in node_modules
export const SHOTS = process.env.SHOTS;
export const BASE = process.env.BASE ?? 'http://localhost:4374';
mkdirSync(SHOTS, { recursive: true });
const puppeteer = createRequire(`${WORK}/`)('puppeteer-core');
export const plain = (text) => text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
let failures = 0;
export const check = (name, ok, more = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || more === '' ? '' : `\n        ${typeof more === 'string' ? more : JSON.stringify(more)}`}`);
};
export const done = async (browser) => {
  await browser.close();
  console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
};
export const launch = () => puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--hide-scrollbars'] });

/** What a page must come to say, within ten seconds: a busy computer answers later, never differently. Gives back what it said last. */
export async function reads(read, name, wanted) {
  const until = Date.now() + 10_000;
  for (;;) {
    // Nothing while the page goes from one address to the next.
    const text = await read().catch(() => '');
    const missing = wanted.filter((one) => (one instanceof RegExp ? !one.test(text) : !text.includes(one))).map(String);
    if (missing.length === 0 || Date.now() > until) {
      check(name, missing.length === 0, `missing ${JSON.stringify(missing)} in: ${text.slice(0, 700)}`);
      return text;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** `who`: the letter of a sign-in the seed made: o owner, s staff, b another restaurant's owner; null for nobody. */
export async function person(browser, who, width = 375, height = 812) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: width < 800, hasTouch: width < 800 });
  if (who) await context.setCookie({ name: 'mt_session', value: who.repeat(43), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 200)));
  const settle = () => page.waitForNetworkIdle({ idleTime: 300, timeout: 8_000 }).catch(() => undefined);
  return {
    page,
    errors,
    settle,
    async open(path) {
      const response = await page.goto(BASE + path, { waitUntil: 'load' });
      await settle();
      // Null when a page takes itself somewhere else meanwhile.
      return response?.status() ?? 0;
    },
    text: async () => plain(await page.evaluate(() => (document.querySelector('main') ?? document.body).innerText)),
    shot: (name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }),
    /** Taps a link or button that says this, as a finger would. */
    async tap(words) {
      const handle = await page.evaluateHandle((wanted) => {
        const plain = (text) => (text ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
        // What is behind an open sheet can't be tapped.
        const all = [...([...document.querySelectorAll('dialog[open]')].at(-1) ?? document).querySelectorAll('a, button, label, summary')].filter((e) => e.getClientRects().length > 0 && !e.disabled);
        const names = (e) => [plain(e.getAttribute('aria-label')), plain(e.innerText)];
        return all.find((e) => names(e).includes(wanted)) ?? all.find((e) => names(e).some((name) => name.startsWith(wanted))) ?? all.find((e) => names(e).some((name) => name.includes(wanted))) ?? null;
      }, words);
      const element = handle.asElement();
      if (!element) throw new Error(`Nothing to tap says “${words}”. On the page: ${(await this.text()).slice(0, 400)}`);
      // To the middle of the screen, clear of the bars at the top and bottom, as a person would.
      await element.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await element.click();
      await new Promise((resolve) => setTimeout(resolve, 500));
      await settle();
    },
    /** What a phone can't show: sideways scrolling, words cut off, and things too small to tap. */
    fit: () =>
      page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        const root = document.querySelector('main') ?? document.body;
        const all = [...root.querySelectorAll('*')].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.sr-only'));
        const box = (e) => e.getBoundingClientRect();
        const say = (e) => `${e.tagName.toLowerCase()} “${(e.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}” ${Math.round(box(e).width)}×${Math.round(box(e).height)}`;
        return {
          sideways: document.documentElement.scrollWidth - wide,
          outside: all.filter((e) => e.children.length === 0 && (box(e).right > wide + 1 || box(e).left < -1)).map(say).slice(0, 8),
          cut: all.filter((e) => e.clientWidth > 2 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map(say).slice(0, 8),
          small: all.filter((e) => e.matches('a, button, input, select') && (box(e).height < 43.5 || box(e).width < 43.5)).map(say).slice(0, 12),
        };
      }),
  };
}
