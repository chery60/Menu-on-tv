// Nothing a newer version saved in the accounts file or Orders setup reaches a browser or the log (ADR-017). `mark` puts a mark on
// every object in DATA_DIR's two files; `look` asks for every page and address as an owner, staff, a guest, a display and a kiosk.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const D = process.env.DATA_DIR, BASE = process.env.BASE;
const count = (text) => (text.match(/zzLater|ZZ-/g) ?? []).length;
const file = (name) => readFileSync(`${D}${name}.json`, 'utf8');
if (process.argv[2] === 'mark') {
  const mark = (value, path) => {
    if (Array.isArray(value)) return value.map((one) => mark(one, path));
    if (!value || typeof value !== 'object') return value;
    const inside = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, mark(one, `${path}/${key}`)]));
    // Maps keyed by an id hold no fields of their own.
    return (/\/(restaurants|prepMinutes)$/.test(path) && !('id' in value) && !('mode' in value)) || /checkIns/.test(path) ? inside : { ...inside, zzLater: `ZZ-${path}` };
  };
  for (const name of ['accounts', 'ordering']) writeFileSync(`${D}${name}.json`, JSON.stringify(mark(JSON.parse(file(name)), name)));
  console.log('marks', count(file('accounts')) / 2, count(file('ordering')) / 2);
  process.exit(0);
}
const link = createHash('sha256').update('t4').digest('hex').slice(0, 22);
const token = (name) => name.padEnd(43, 'x');
const PAGES = ['/studio', '/studio/menu', '/studio/orders', '/studio/orders/new', '/studio/bills', '/studio/orders/past', '/studio/orders/setup', '/studio/orders/print', '/studio/setup', '/tv-check', '/studio/sales', '/studio/promos', '/studio/tvs', '/studio/restaurant', '/sign-in', '/pair', '/api/studio/offline'];
const OPEN = [`/t/${link}`, `/api/t/${link}/menu`, `/k/${token('kitchen')}`, `/api/kitchen/${token('kitchen')}/board`, `/kiosk/${token('kiosk')}`, `/api/kiosk/${token('kiosk')}/menu`, `/s/${token('main')}`, `/api/s/${token('main')}/bundle`];
let bad = 0, seen = 0;
const before = [count(file('accounts')), count(file('ordering'))];
async function ask(path, headers, who) {
  const reply = await fetch(BASE + path, { headers});
  const text = `${await reply.text()}${JSON.stringify([...reply.headers])}`;
  seen += 1;
  if (count(text)) { bad += 1; console.log('LEAK', who, path, text.slice(Math.max(0, text.search(/zzLater|ZZ-/) - 200), text.search(/zzLater|ZZ-/) + 80)); }
  return reply.status;
}
const statuses = {};
for (const who of ['o', 's', 'b']) for (const path of PAGES) for (const rsc of [{}, { rsc: '1' }]) statuses[`${who} ${path}${rsc.rsc ? ' rsc' : ''}`] = await ask(path, { cookie: `mt_session=${who.repeat(43)}`, ...rsc }, who);
for (const path of OPEN) statuses[path] = await ask(path, {}, 'anyone');
console.log(JSON.stringify(statuses));
console.log(`${seen} answers, ${bad} with a mark; the files held ${before}, and now ${[count(file('accounts')), count(file('ordering'))]}`);
process.exitCode = bad ? 1 : 0;
