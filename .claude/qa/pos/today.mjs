// Today's cards together after stock.mjs has run on BASE: what is running low, the way to Sales and the guided path, as owner and as
// staff, with ordering on and off, with and without a TV or a menu (MT-116 check 8, MT-117 check 18). Needs DATA_DIR, which it changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { check, done, launch, person } from './look.mjs';
const D = process.env.DATA_DIR;
const read = (name) => JSON.parse(readFileSync(`${D}${name}.json`, 'utf8'));
const write = (name, file) => writeFileSync(`${D}${name}.json`, JSON.stringify(file));
const browser = await launch();
const people = { owner: await person(browser, 'o', 360, 740), staff: await person(browser, 's', 360, 740) };
/* Paneer is at 4 kg after stock.mjs; its mark goes above that, so it is low without selling anything. */
const { owner } = people;
await owner.open('/studio/stock');
await owner.tap('Paneer');
await owner.page.click('#settings-warn', { count: 3 });
await owner.page.keyboard.type('9000');
await owner.tap('Save');
const screens = read('screens'), menus = read('menus'), ordering = read('ordering');
const never = JSON.parse(JSON.stringify(screens).replace(/"lastSeenAt":"[^"]*"/g, '"lastSeenAt":null'));
const empty = structuredClone(menus);
empty.menus.r1.categories = [];
const CASES = [
  ['a TV has shown the menu', screens, menus, 'none'],
  ['no TV yet', never, menus, 'folded'],
  ['no TV and no dishes', never, empty, 'first'],
];
for (const [name, tv, menu, path] of CASES) {
  for (const mode of ['on', 'off']) {
    write('screens', tv);
    write('menus', menu);
    ordering.restaurants.r1.mode = mode;
    write('ordering', ordering);
    for (const [who, one] of Object.entries(people)) {
      await one.page.bringToFront();
      await one.open('/studio');
      const text = await one.text();
      const at = { now: text.indexOf('Right now.'), low: text.indexOf('Running low.'), path: Math.max(text.indexOf('Show your menu on a TV'), text.indexOf('Your menu on a TV'), text.search(/about 10 minutes/i)) };
      const label = `${name}, ordering ${mode}, ${who}`;
      // Without dishes nothing uses paneer, but it is still low.
      check(`${label}: ${mode === 'on' ? 'Right now, then what is running low' : 'neither'}`, mode === 'on' ? at.now >= 0 && at.low > at.now : at.now < 0 && at.low < 0, text.slice(0, 500));
      const links = await one.page.evaluate(() => [...document.querySelectorAll('main a[href*="/studio/sales"]')].length);
      check(`${label}: ${links} ways to Sales`, who === 'owner' && mode === 'on' ? links > 0 : links === 0, links);
      if (who === 'staff') check(`${label}: no guided path`, at.path < 0, text.slice(0, 600));
      else if (path === 'none') check(`${label}: no guided path once a TV is on`, at.path < 0, text.slice(0, 600));
      else check(`${label}: the guided path is there${mode === 'on' ? ', after what is running low' : ''}`, at.path >= 0 && (mode === 'off' || at.path > at.low), text.slice(0, 900));
      if (who === 'owner' && mode === 'on' && menu === menus) check(`${label}: one tap for the dishes`, text.includes('Mark 1 dish sold out'), text.slice(0, 600));
      const { sideways, outside, small } = await one.fit();
      check(`${label}: fits 360px`, sideways <= 0 && outside.length === 0 && small.filter((s) => !/20×20/.test(s)).length === 0, { sideways, outside, small });
      await one.shot(`today-${path}-${mode}-${who}`);
    }
  }
}
write('screens', screens); write('menus', menus); ordering.restaurants.r1.mode = 'on'; write('ordering', ordering);
for (const [who, one] of Object.entries(people)) check(`no errors in the ${who}’s browser`, one.errors.length === 0, one.errors);
await done(browser);
