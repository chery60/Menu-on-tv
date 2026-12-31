// A made-up café in DATA_DIR: its people, menu, tables, displays and a morning of sales. Nothing here is a real person's or a real key.
// Options as JSON: payFirst, staffDiscounts, happyHour ({ from, to } in minutes: chai at ₹10).
const opt = JSON.parse(process.argv[2] ?? '{}');
import { createHash } from 'node:crypto';
import { writeFileSync, readFileSync } from 'node:fs';
const D = process.env.DATA_DIR,
  W = process.env.APP_DIR;
const h = (s) => createHash('sha256').update(s).digest('hex'),
  pad = (s) => s.padEnd(43, 'x'),
  far = '2027-12-01T00:00:00.000Z',
  made = '2026-12-20T04:00:00.000Z';
const at = (t) => new Date(`2026-12-30T${t}+05:30`).toISOString();
(0, eval)(
  readFileSync(W + '/src/content/demo-restaurant.ts', 'utf8')
    .replace(/import type.*\n/, '')
    .replace('export const DEMO_RESTAURANT: Restaurant =', 'globalThis.R ='),
);
const R = globalThis.R;
R.categories.flatMap((c) => c.items).find((i) => i.id === 'paneer-roll').name = 'Paneer tikka roll with mint chutney and extra cheese';
const pid = { samosa: '11111111-1111-4111-8111-111111111111', 'masala-chai': '22222222-2222-4222-8222-222222222222' };
const save = (f, v) => writeFileSync(D + f + '.json', JSON.stringify(v));
const accounts = {
  version: 1,
  users: [
    { id: 'u1', phone: null, email: 'owner@example.com', createdAt: made },
    { id: 'u2', phone: null, email: 'staff@example.com', createdAt: made },
  ],
  sessions: [
    { tokenHash: h('o'.repeat(43)), userId: 'u1', createdAt: made, expiresAt: far },
    { tokenHash: h('s'.repeat(43)), userId: 'u2', createdAt: made, expiresAt: far },
  ],
  codes: [],
  sends: [],
  restaurants: [
    {
      id: 'r1',
      name: R.name,
      tagline: R.tagline,
      city: 'Indiranagar, Bengaluru',
      outlets: [{ id: 'o1', name: 'Main', city: 'Indiranagar, Bengaluru', timeZone: 'Asia/Kolkata' }],
      fssai: false,
      look: { layout: 'split', theme: 'paper' },
      specialNudgeAnswered: true,
      createdAt: made,
      updatedAt: made,
    },
  ],
  members: [
    { restaurantId: 'r1', userId: 'u1', role: 'owner', addedAt: made },
    { restaurantId: 'r1', userId: 'u2', role: 'staff', addedAt: made },
  ],
  invites: [],
};
// The other restaurant, signed in to with the cookie 'b'.
accounts.sessions.push({ tokenHash: h('p'.repeat(43)), userId: 'u1', createdAt: made, expiresAt: far });
accounts.users.push({ id: 'u3', phone: null, email: 'other@example.com', createdAt: made });
accounts.sessions.push({ tokenHash: h('b'.repeat(43)), userId: 'u3', createdAt: made, expiresAt: far });
accounts.restaurants.push({ ...accounts.restaurants[0], id: 'r2', name: 'Corner Tea House', outlets: [{ ...accounts.restaurants[0].outlets[0], id: 'o2' }] });
accounts.members.push({ restaurantId: 'r2', userId: 'u3', role: 'owner', addedAt: made });
save('accounts', accounts);
const menus = {
  version: 1,
  menus: {
    r1: {
      updatedAt: made,
      special: null,
      categories: R.categories.map((c) => ({
        id: c.id,
        name: c.name,
        nameHi: c.nameHi,
        daypart: null,
        items: c.items.map((i) => ({
          id: i.id,
          name: i.name,
          nameHi: i.nameHi,
          description: '',
          prices:
            i.id === 'noodles'
              ? [
                  { label: 'Half', paise: 7000 },
                  { label: 'Full', paise: 12000 },
                ]
              : [{ label: '', paise: i.price * 100 }],
          diet: i.diet,
          badges: i.badges ?? [],
          kcal: null,
          serving: '',
          allergens: [],
          photo: pid[i.id] ?? null,
          emoji: i.emoji,
          soldOutOn: i.soldOut ? '2026-12-30' : null,
          hidden: false,
        })),
      })),
    },
  },
};
menus.menus.r2 = { ...menus.menus.r1, categories: menus.menus.r1.categories.slice(0, 1) };
save('menus', menus);
save('screens', {
  version: 2,
  screens: [
    {
      id: 'main',
      restaurantId: 'r1',
      name: 'Counter TV',
      layout: 'split',
      theme: 'paper',
      language: 'en',
      links: [{ id: 'l1', label: 'Counter', tokenHash: h(pad('main')), createdAt: made, lastSeenAt: at('13:05:00'), lastVersion: null, lastSlide: null }],
      createdAt: made,
      updatedAt: made,
    },
  ],
  pairings: [],
});
const promos = {
  version: 1,
  promos: {
    r1: [
      {
        id: 'p1',
        template: 'combo',
        dishes: ['samosa', 'masala-chai'].map((itemId) => ({ itemId, size: '' })),
        dealPaise: 5900,
        headline: 'Chai + samosa',
        line: 'The 4 pm classic',
        festival: null,
        link: null,
        startsAt: null,
        endsAt: null,
        daypart: null,
        countdown: false,
        paused: false,
        createdAt: made,
        updatedAt: made,
      },
    ],
  },
};
if (opt.happyHour)
  promos.promos.r1 = [
    {
      ...promos.promos.r1[0],
      id: 'p2',
      template: 'happy-hour',
      dishes: [{ itemId: 'masala-chai', size: '' }],
      dealPaise: 1000,
      headline: 'Happy hour',
      line: '',
      daypart: { ...opt.happyHour, days: [0, 1, 2, 3, 4, 5, 6] },
    },
  ];
save('promos', promos);
const place = (id, name) => ({ id, name, link: h(id).slice(0, 22), paused: false });
const T = Array.from({ length: 12 }, (_, i) => place('t' + (i + 1), 'Table ' + (i + 1)));
const ordering = {
  version: 1,
  restaurants: {
    r1: {
      mode: 'on',
      dineIn: true,
      takeaway: true,
      payFirst: opt.payFirst ?? false,
      startNumber: 1,
      maxWaiting: 30,
      reception: place('rec', 'Reception'),
      tables: T,
      stations: [
        { id: 's1', name: 'Kitchen', categoryIds: R.categories.map((c) => c.id).filter((c) => c !== 'chai') },
        { id: 's2', name: 'Drinks', categoryIds: ['chai'] },
      ],
      prepMinutes: { chai: 4, snacks: 8, chaat: 6 },
      devices: [
        { id: 'k1', kind: 'kitchen', name: 'Kitchen', stationIds: ['s1'], tokenHash: h(pad('kitchen')), createdAt: made },
        { id: 'k2', kind: 'kitchen', name: 'Drinks', stationIds: ['s2'], tokenHash: h(pad('drinks')), createdAt: made },
        { id: 'x1', kind: 'kiosk', name: 'Kiosk', stationIds: null, tokenHash: h(pad('kiosk')), createdAt: made },
      ],
      testOrderDone: true,
      bill: { address: '100 Feet Road, Indiranagar\nBengaluru', phone: '', footer: 'Thank you, come again.' },
      staffDiscounts: opt.staffDiscounts ?? false,
    },
  },
};
ordering.restaurants.r2 = { ...ordering.restaurants.r1, payFirst: false, reception: place('rec2', 'Reception'), tables: [place('z1', 'Table 1')], devices: [] };
save('ordering', ordering);
const dish = Object.fromEntries(R.categories.flatMap((c) => c.items.map((i) => [i.id, { ...i, categoryId: c.id }])));
const day = '2026-12-30',
  orders = [],
  bills = [],
  payments = [];
let n = 0;
const order = (time, table, items, more = {}) => {
  n += 1;
  const id = 'o' + n;
  const lines = items.map(([d, q], i) => ({
    id: `${id}:${i + 1}`,
    itemId: d,
    categoryId: dish[d].categoryId,
    name: dish[d].name,
    nameHi: dish[d].nameHi,
    diet: dish[d].diet,
    size: '',
    paise: dish[d].price * 100,
    quantity: q,
    note: '',
    state: 'waiting',
    startedAt: null,
    doneAt: null,
  }));
  const totalPaise = lines.reduce((s, l) => s + l.paise * l.quantity, 0);
  const o = {
    id,
    restaurantId: 'r1',
    source: table ? 'table' : 'reception',
    sourceId: table ? 't' + table : 'rec',
    service: table ? 'dine-in' : 'takeaway',
    table: table ? { id: 't' + table, name: 'Table ' + table } : null,
    businessDay: day,
    number: n,
    pickupName: '',
    lines,
    totalPaise,
    state: 'placed',
    reason: null,
    payFirst: false,
    paidAt: null,
    refundedAt: null,
    test: false,
    placedAt: at(time),
    queuedAt: at(time),
    readyAt: null,
    endedAt: null,
    updatedAt: at(time),
    ...more,
  };
  orders.push({ secretHash: h('s' + n), push: null, order: o });
  return o;
};
const paid = (time, end, table, items, method) => {
  const o = order(time, table, items);
  const k = bills.length + 1;
  Object.assign(o, {
    lines: o.lines.map((l) => ({ ...l, state: 'done', startedAt: at(time), doneAt: at(end) })),
    state: 'completed',
    readyAt: at(end),
    endedAt: at(end),
    updatedAt: at(end),
    paidAt: at(end),
    payment: { billId: 'b' + k, billedPaise: o.totalPaise, paidPaise: o.totalPaise, refundedPaise: 0 },
  });
  bills.push({
    key: 'seed-bill-key-number-' + k,
    bill: {
      id: 'b' + k,
      restaurantId: 'r1',
      number: k,
      businessDay: day,
      createdAt: at(end),
      restaurant: { name: R.name, address: '100 Feet Road, Indiranagar\nBengaluru', phone: '', footer: 'Thank you, come again.' },
      table: o.table?.name ?? null,
      orderNumbers: [o.number],
      lines: o.lines.map((l) => ({ name: l.name, size: '', quantity: l.quantity, paise: l.paise })),
      subtotalPaise: o.totalPaise,
      discount: null,
      totalPaise: o.totalPaise,
    },
  });
  payments.push({
    id: `b${k}:1`,
    restaurantId: 'r1',
    billId: 'b' + k,
    kind: 'payment',
    method,
    paise: o.totalPaise,
    businessDay: day,
    key: `seed-bill-key-number-${k}:1`,
    at: at(end),
  });
};
const past = [
  [
    '09:10',
    2,
    [
      ['masala-chai', 2],
      ['bun-maska', 2],
    ],
    'upi',
  ],
  [
    '09:32',
    0,
    [
      ['filter-coffee', 2],
      ['vada-pav', 3],
    ],
    'cash',
  ],
  [
    '09:55',
    6,
    [
      ['masala-chai', 4],
      ['samosa', 3],
    ],
    'upi',
  ],
  [
    '10:20',
    1,
    [
      ['cold-coffee', 2],
      ['paneer-roll', 2],
    ],
    'card',
  ],
  [
    '10:48',
    9,
    [
      ['noodles', 2],
      ['adrak-chai', 2],
    ],
    'upi',
  ],
  [
    '11:15',
    0,
    [
      ['samosa', 6],
      ['masala-chai', 6],
    ],
    'cash',
  ],
  [
    '11:40',
    3,
    [
      ['paneer-roll', 3],
      ['badam-milk', 3],
    ],
    'upi',
  ],
  [
    '12:02',
    8,
    [
      ['vada-pav', 4],
      ['filter-coffee', 4],
    ],
    'upi',
  ],
  [
    '12:18',
    5,
    [
      ['cold-coffee', 3],
      ['noodles', 2],
    ],
    'card',
  ],
  [
    '12:35',
    0,
    [
      ['noodles', 3],
      ['bun-maska', 2],
    ],
    'cash',
  ],
];
for (const [t, tb, it, m] of past) paid(t + ':00', t.replace(/:(\d\d)$/, (_, x) => ':' + String(Math.min(59, +x + 14)).padStart(2, '0')) + ':00', tb, it, m);
payments.push({ id: 'b10:2', restaurantId: 'r1', billId: 'b10', kind: 'refund', method: 'cash', paise: 7000, businessDay: day, key: 'seed-refund-b10', at: at('12:55:00') });
order('13:01:10', 7, [
  ['noodles', 2],
  ['cold-coffee', 1],
]);
order('13:03:20', 0, [
  ['vada-pav', 2],
  ['masala-chai', 1],
]);
save('orders', { version: 1, orders, checkIns: {}, bills, payments });
save('places', { version: 1, places: {} });
