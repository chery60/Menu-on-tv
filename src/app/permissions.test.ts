import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Permission } from '@/features/accounts/permissions';
import { getAccountsRepository } from '@/features/accounts/repository';
import { menuEditSchema } from '@/features/menu/schema';
import { kitchenMoveSchema } from '@/features/orders/schema';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { boardOf, cart, changeOrdering, dishes, openCafe, placed, setClock, START, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage } from '@/features/orders/verify-storage';

/**
 * Every action, page and route asks the permission table for its line (MT-118, ADR-017). They are found in the code,
 * not listed from memory: a new one fails here until it is under the permission it asks for, or under why it asks none.
 * Then each is run twice: by an owner while the table refuses everything, and by staff while it allows only that line.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (to: string) => {
    throw new Error(`Sent to ${to}`);
  },
  useRouter: () => ({ refresh: () => undefined, push: () => undefined, replace: () => undefined, prefetch: () => undefined }),
  usePathname: () => '/studio',
  useSearchParams: () => new URLSearchParams(),
}));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const table = vi.hoisted(() => ({ asked: [] as string[], allows: [] as string[] }));
vi.mock('@/features/accounts/permissions', async (original) => ({
  ...(await original<typeof import('@/features/accounts/permissions')>()),
  may: (_role: string, permission: string) => {
    table.asked.push(permission);
    return table.allows.includes(permission);
  },
}));

/** The first thing each asks, which lets it in or not. */
const ASKS: Readonly<Record<Exclude<Permission, 'orders.cancel-paid' | 'bills.discount' | 'bills.who' | 'shifts.see-all' | 'offline.sort-out'>, readonly string[]>> = {
  'orders.see': ['page /studio', 'page /studio/orders'],
  'orders.cook': ['start', 'done', 'undo', 'unavailable', 'complete', 'reopen'].map((type) => `action moveOrderAction ${type}`),
  'orders.pause': ['action setOrderingModeAction', 'action pausePlaceAction'],
  'orders.call-number': ['action callNumberAction', 'action collectNumberAction'],
  'orders.take': ['action placeCounterOrderAction', 'action changeOrderAction', 'action moveToTableAction', 'page /studio/orders/new'],
  'orders.cancel': ['action moveOrderAction cancel', 'action cancelWaitingAction'],
  'orders.set-up': [
    ...['turnOnOrdering', 'updateOrdering', 'addTables', 'renameTable', 'removeTable', 'replaceLink', 'saveStation', 'removeStation', 'setPrepMinutes'].map((name) => `action ${name}Action`),
    ...['useThisDevice', 'pairDevice', 'updateDevice', 'removeDevice', 'sendTestOrder', 'saveBillDetails', 'setStaffDiscounts', 'saveUpi'].map((name) => `action ${name}Action`),
    'page /studio/orders/setup',
    'page /studio/orders/print',
  ],
  'bills.take-payment': ['action takePaymentAction', 'action moveOrderAction paid', 'action billSlipAction', 'page /studio/bills/amount'],
  'bills.give-back': ['action moveOrderAction refunded'],
  'bills.see': ['page /studio/bills', 'page /studio/bills/[billId]'],
  'shifts.run': ['action startShiftAction', 'action moveCashAction', 'action countShiftAction', 'action endShiftAction'],
  'sales.see': ['page /studio/sales', 'route GET /studio/sales/file', 'page /studio/orders/past'],
  'menu.sold-out': ['action setSoldOutAction', 'action editMenuAction set-sold-out', 'action sellOutDishesAction', 'action undoSellOutAction'],
  'menu.edit': [
    ...['add-category', 'update-category', 'remove-category', 'move-category', 'add-item', 'update-item', 'set-prices', 'remove-item', 'move-item', 'set-hidden', 'set-special'].map((type) => `action editMenuAction ${type}`),
    ...['importMenu', 'startFromSample', 'uploadPhoto', 'removePhoto', 'readMenuPhoto'].map((name) => `action ${name}Action`),
    'page /studio/menu',
  ],
  'promos.see': ['page /studio/promos'],
  'promos.change': ['action savePromoAction', 'action setPromoPausedAction', 'action removePromoAction'],
  'stock.record': ['action recordStockAction', 'page /studio/stock', 'page /studio/stock/[ingredientId]'],
  'stock.set-up': ['action addIngredientAction', 'action changeIngredientAction', 'action stopTrackingAction', 'action saveUsesAction', 'action copyRecipeAction', 'page /studio/stock/add', 'page /studio/stock/dish/[itemId]'],
  'offline.sell': ['route GET /api/studio/offline', 'route POST /api/studio/offline'],
  'tvs.see': ['page /studio/tvs'],
  'tvs.change': ['createScreen', 'updateScreen', 'connectTv', 'rotateLink', 'disconnectTv', 'removeScreen', 'keepLook', 'answerSpecialNudge', 'setReadyNumbers'].map((name) => `action ${name}Action`),
  'tvs.plays': ['page /studio/tvs/plays', 'route GET /studio/tvs/plays/file'],
  'restaurant.see': ['page /studio/restaurant'],
  'restaurant.change': ['updateRestaurant', 'addPerson', 'renamePerson', 'removePerson', 'setFssai', 'cancelInvite'].map((name) => `action ${name}Action`),
};

/** These ask for no permission, and why. */
const NOT_BY_ROLE: Readonly<Record<string, readonly string[]>> = {
  'signing in and out, before anyone has a role': ['action startSignInAction', 'action verifySignInAction', 'action signOutAction', 'page /sign-in'],
  'making a restaurant, for someone signed in who has none': ['action createRestaurantAction', 'page /studio/setup'],
  'no session and no data: it shows what the device kept': ['page /studio/offline'],
  'guests, by the link on the card or their own order’s secret': [
    'page /t/[link]',
    'route GET /api/t/[link]/menu',
    'route POST /api/t/[link]/orders',
    'page /o/[secret]',
    'route GET /api/o/[secret]',
    'route GET /api/o/[secret]/events',
    'route POST /api/o/[secret]/cancel',
    'route POST /api/o/[secret]/notify',
    'route DELETE /api/o/[secret]/notify',
  ],
  'kitchen displays and kiosks, by their own key': [
    'page /k/[token]',
    'route GET /api/kitchen/[token]/board',
    'route GET /api/kitchen/[token]/events',
    'route POST /api/kitchen/[token]/moves',
    'page /kiosk/[token]',
    'route GET /api/kiosk/[token]/menu',
    'route POST /api/kiosk/[token]/orders',
  ],
  'TVs, by their own link, and connecting one, by a code an owner types': [
    'route GET /s/[token]',
    'route HEAD /s/[token]',
    'route GET /api/s/[token]/bundle',
    'route GET /api/s/[token]/events',
    'route POST /api/s/[token]/beat',
    'page /pair',
    'page /pair/connect',
    'route POST /api/pairing/start',
    'route POST /api/pairing/[code]',
    'route GET /tv-check',
  ],
  'dish photos, which guests and TVs see': ['route GET /api/photos/[id]'],
  'our own tracker, behind the team’s password (`src/proxy.ts`)': [
    'layout /tracker',
    'page /tracker',
    'page /tracker/docs/[slug]',
    'route GET /api/tracker/items',
    'route POST /api/tracker/items',
    'route GET /api/tracker/items/[id]',
    'route PATCH /api/tracker/items/[id]',
    'route DELETE /api/tracker/items/[id]',
  ],
  'our public site': [
    'layout /',
    'layout /(marketing)',
    'page /',
    ...['demo', 'digital-menu-board-for-cafes', 'digital-menu-board-vs-printed-menu', 'free-digital-menu-board', 'how-it-works', 'how-to-show-menu-on-tv', 'pricing', 'kit', 'screen/[id]'].map((path) => `page /${path}`),
    'route POST /api/waitlist',
    'route GET /index.md',
    'route GET /llms.txt',
  ],
};

const APP = import.meta.dirname;
const SRC = dirname(APP);
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
/** Actions that do several things are looked at one by one. */
const PARTS: Readonly<Record<string, readonly string[]>> = {
  moveOrderAction: kitchenMoveSchema.options.map((option) => option.shape.type.value),
  editMenuAction: menuEditSchema.options.map((option) => option.shape.type.value),
};

interface Found {
  /** `action <name> <part>`, `page <path>` or `route <method> <path>`. */
  readonly entry: string;
  readonly file: string;
  readonly name: string;
  readonly part?: string;
}

type Module = Readonly<Record<string, unknown>>;
const load = (file: string): Promise<Module> => import(/* @vite-ignore */ file) as Promise<Module>;

const isUseServer = (statement: ts.Node): boolean => ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression) && statement.expression.text === 'use server';

/** Whether the file's functions are actions, and whether it has any inside something else, which nothing here could see. */
function useServer(file: string, text: string): 'file' | 'inside' | null {
  if (!text.includes('use server')) return null;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (source.statements[0] && isUseServer(source.statements[0])) return 'file';
  const hasOne = (node: ts.Node): boolean => isUseServer(node) || (ts.forEachChild(node, hasOne) ?? false);
  return hasOne(source) ? 'inside' : null;
}

async function findAll(): Promise<{ readonly found: readonly Found[]; readonly inside: readonly string[] }> {
  const files = (await readdir(SRC, { recursive: true })).filter((file) => /\.[jt]sx?$/.test(file) && !/\.test\.[jt]sx?$/.test(file)).map((file) => join(SRC, file));
  const kinds = await Promise.all(files.map(async (file) => ({ file, kind: useServer(file, await readFile(file, 'utf8')) })));
  const actions = kinds.filter(({ kind }) => kind === 'file').map(async ({ file }) =>
    Object.keys(await load(file)).flatMap((name): Found[] => (PARTS[name] ? PARTS[name].map((part) => ({ entry: `action ${name} ${part}`, file, name, part })) : [{ entry: `action ${name}`, file, name }])),
  );
  const segments = files.flatMap((file) => {
    const [, folder, kind] = /^(.*?)\/?(page|layout|template|default|route)\.[jt]sx?$/.exec(relative(APP, file)) ?? [];
    if (kind === undefined || folder.startsWith('..')) return [];
    // A folder in brackets isn't in the address, but two layouts can share one.
    return [{ file, kind, path: `/${kind === 'layout' ? folder : folder.split('/').filter((part) => !part.startsWith('(')).join('/')}` }];
  });
  const routes = segments.map(async ({ file, kind, path }): Promise<Found[]> => {
    if (kind !== 'route') return [{ entry: `${kind} ${path}`, file, name: 'default' }];
    return Object.keys(await load(file)).filter((name) => METHODS.includes(name)).map((name) => ({ entry: `route ${name} ${path}`, file, name }));
  });
  return { found: (await Promise.all([...actions, ...routes])).flat(), inside: kinds.filter(({ kind }) => kind === 'inside').map(({ file }) => relative(SRC, file)) };
}

const { found, inside } = await findAll();

const IDLE = { status: 'idle' } as const;
const dish = { name: 'Vada', nameHi: '', description: '', prices: [{ label: '', paise: 4000 }], diet: 'veg', badges: [], kcal: null, serving: '', allergens: [] };
const EDITS: Readonly<Record<string, object>> = {
  'add-category': { name: 'Snacks', nameHi: '' },
  'update-category': { categoryId: 'c', name: 'Snacks', nameHi: '' },
  'remove-category': { categoryId: 'c' },
  'move-category': { categoryId: 'c', toIndex: 0 },
  'add-item': { categoryId: 'c', item: dish },
  'update-item': { itemId: 'i', categoryId: 'c', item: dish },
  'set-prices': { itemId: 'i', prices: dish.prices },
  'remove-item': { itemId: 'i' },
  'move-item': { itemId: 'i', categoryId: 'c', toIndex: 0 },
  'set-sold-out': { itemId: 'i', soldOut: true },
  'set-hidden': { itemId: 'i', hidden: true },
  'set-special': { itemId: null },
};
const NO_ORDER = '00000000-0000-4000-8000-000000000000';
const MOVES: Readonly<Record<string, object>> = {
  ...Object.fromEntries(['start', 'done', 'undo'].map((type) => [type, { lineIds: [`${NO_ORDER}:0`] }])),
  unavailable: { lineId: `${NO_ORDER}:0` },
  complete: { orderId: NO_ORDER },
  reopen: { orderId: NO_ORDER },
  cancel: { orderId: NO_ORDER, reason: 'Closed' },
  paid: { orderId: NO_ORDER, amountPaise: 100, method: 'cash', key: 'k' },
  refunded: { orderId: NO_ORDER, amountPaise: 100, method: 'cash', key: 'k' },
};
/** Actions that read what they were sent before they ask who sent it, or that read a form: they need something that reads. The rest get rubbish, which they refuse once they have let someone in. */
const SENT: Readonly<Record<string, readonly unknown[]>> = {
  importMenuAction: [[{ category: 'Snacks', items: [dish] }]],
  removePhotoAction: ['i'],
  uploadPhotoAction: [new FormData()],
  readMenuPhotoAction: [new FormData()],
};
const argsFor = ({ name, part }: Found): readonly unknown[] => (part ? [{ type: part, ...(name === 'editMenuAction' ? EDITS : MOVES)[part] }] : (SENT[name] ?? [IDLE, new FormData()]));

const OWNERS_ONLY = 'Only an owner can do that. Ask the restaurant’s owner.';

/** Runs one and says whether it turned them away: an action or a route in its words, a page by sending them elsewhere or saying so. */
async function isTurnedAway(entry: Found): Promise<boolean> {
  const { [entry.name]: run } = await load(entry.file);
  if (entry.entry.startsWith('action')) {
    const state = await (run as (...args: readonly unknown[]) => Promise<{ readonly message?: string }>)(...argsFor(entry));
    expect(String(state.message)).not.toMatch(/signed out/);
    return state.message === OWNERS_ONLY;
  }
  if (entry.entry.startsWith('route')) {
    const request = new Request('http://localhost:3000/', { method: entry.name, headers: { origin: 'http://localhost:3000' }, ...(entry.name === 'POST' ? { body: '{}' } : {}) });
    const response = await (run as (request: Request) => Promise<Response>)(request);
    const says = await response.text();
    expect(says).not.toMatch(/signed out/);
    return says.includes(OWNERS_ONLY);
  }
  const problems: string[] = [];
  const props = { params: Promise.resolve({ billId: known.billId, ingredientId: known.ingredientId, itemId: 'dosa' }), searchParams: Promise.resolve({}) };
  const stream = await renderToReadableStream(createElement(run as ComponentType<typeof props>, props), { onError: (error) => void problems.push(error instanceof Error ? error.message : String(error)) });
  await stream.allReady;
  const html = await new Response(stream).text();
  const sentAway = problems.filter((problem) => problem.startsWith('Sent to '));
  expect(problems).toEqual(sentAway);
  // A page that let someone in, over data that didn't.
  expect(html).not.toMatch(/We couldn’t (add up|read) (what )?your/);
  return sentAway.length > 0 || /Only an owner can see (sales|past orders|what the TVs played)/.test(html);
}

let cafe: Cafe;
let known: { readonly billId: string; readonly ingredientId: string };

/** Everything saved, as it lies in storage. */
async function saved(): Promise<string> {
  const folder = dirname(process.env.ORDERS_DATA_FILE ?? '');
  return (await Promise.all((await readdir(folder, { recursive: true })).filter((name) => name.endsWith('.json')).sort().map((name) => readFile(join(folder, name), 'utf8')))).join('\n');
}

async function signInStaff(): Promise<void> {
  const accounts = getAccountsRepository();
  const phone = { channel: 'phone', value: '+919811111111' } as const;
  await accounts.addPerson(cafe.id, phone, 'staff', new Date());
  const started = await accounts.startSignIn(phone, new Date());
  const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, new Date()));
  if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
  session.token = verified.token;
}

const { addIngredientAction, saveUsesAction } = await import('./studio/stock/actions');
const { moveOrderAction, takePaymentAction } = await import('./studio/orders/actions');

/** A dosa somebody pays for, and its order. */
async function paidOrder(): Promise<{ readonly orderId: string; readonly billId: string }> {
  const { number } = await placed(cafe.reception, cart(dishes('dosa'), { service: 'takeaway', pickupName: 'Asha' }));
  const { orderId } = ticketOf((await boardOf(cafe.kitchen)).data, number);
  const { bill, message } = await takePaymentAction({ key: `k${number}`, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
  if (!bill) throw new Error(`Not paid: ${message}`);
  return { orderId, billId: bill.billId };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock(START);
  await openStorage('the JSON file');
  const folder = dirname(process.env.ORDERS_DATA_FILE ?? '');
  vi.stubEnv('PLAYS_DATA_FILE', join(folder, 'plays.json'));
  vi.stubEnv('PHOTOS_DIR', join(folder, 'photos'));
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  cafe = await openCafe();
  session.token = cafe.token;
  table.allows = ['bills.take-payment', 'stock.set-up'];
  const { ingredientId = '' } = await addIngredientAction({ name: 'Paneer', unit: 'kg' });
  await saveUsesAction([{ itemId: 'dosa', size: '', ingredientId, amount: '100 g' }]);
  known = { ingredientId, billId: (await paidOrder()).billId };
  table.asked = [];
  table.allows = [];
});

afterEach(async () => {
  session.token = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeStorage();
});

describe('the permission table and the app', () => {
  it('has every action, page and route, once, and nothing that is gone', () => {
    const listed = [...Object.values(ASKS), ...Object.values(NOT_BY_ROLE)].flat();
    expect(found.map(({ entry }) => entry).sort()).toEqual(listed.sort());
    // An action inside a component or a function couldn't be found or run here.
    expect(inside).toEqual([]);
    expect(Object.entries(ASKS).filter(([, entries]) => entries.length === 0)).toEqual([]);
  });

  const asking = Object.entries(ASKS).flatMap(([permission, entries]) => entries.map((entry) => [entry, permission] as const));
  const entryOf = (wanted: string): Found => {
    const one = found.find(({ entry }) => entry === wanted);
    if (!one) throw new Error(`There is no ${wanted}.`);
    return one;
  };

  it.each(asking)('%s turns an owner away without %s, and saves nothing', async (entry, permission) => {
    const before = await saved();
    expect(await isTurnedAway(entryOf(entry))).toBe(true);
    expect(table.asked[0]).toBe(permission);
    expect(await saved()).toBe(before);
  });

  it.each(asking)('%s lets staff in with only %s', async (entry, permission) => {
    await signInStaff();
    table.allows = [permission];
    expect(await isTurnedAway(entryOf(entry))).toBe(false);
  });

  const actionNames = [...new Set(asking.filter(([entry]) => entry.startsWith('action')).map(([entry]) => entry.split(' ')[1]))];
  it.each(actionNames)('%s tells someone signed out just that, whatever they sent', async (name) => {
    session.token = null;
    const { [name]: run } = await load(found.find((entry) => entry.name === name)?.file ?? '');
    expect(await (run as (...args: readonly unknown[]) => Promise<unknown>)(null, null)).toMatchObject({ message: 'You’ve been signed out. Sign in again, then try again.' });
  });

  it.each(asking.map(([entry]) => entry).filter((entry) => entry.startsWith('route')))('%s says apart who is signed out and who may not', async (wanted) => {
    const { file, name } = entryOf(wanted);
    const { [name]: run } = await load(file);
    const status = async (): Promise<number> => (await (run as (request: Request) => Promise<Response>)(new Request('http://localhost:3000/', { method: name, headers: { origin: 'http://localhost:3000' } }))).status;
    expect(await status()).toBe(403);
    session.token = null;
    expect(await status()).toBe(401);
  });
});

/** What is asked further in, about the order or the money itself. */
describe('what an action asks once someone is in', () => {
  const orderNow = async (orderId: string) => (await getOrdersRepository().byIds(cafe.id, [orderId], new Date()))[0];

  it('asks again for an order that is paid, when it is cancelled', async () => {
    table.allows = ['bills.take-payment'];
    const { orderId } = await paidOrder();
    table.allows = ['orders.cancel'];
    expect(await moveOrderAction({ type: 'cancel', orderId, reason: 'Closed' })).toEqual({ status: 'error', message: 'This order is paid, so an owner has to cancel it.' });
    expect((await orderNow(orderId)).state).toBe('placed');
    table.allows = ['orders.cancel', 'orders.cancel-paid'];
    expect(await moveOrderAction({ type: 'cancel', orderId, reason: 'Closed' })).toEqual({ status: 'ok' });
    expect((await orderNow(orderId)).state).toBe('cancelled');
  });

  it('asks for a discount, unless the owner lets staff give one', async () => {
    const pay = async () => {
      const { number } = await placed(cafe.reception, cart(dishes('dosa'), { service: 'takeaway', pickupName: 'Asha' }));
      const { orderId } = ticketOf((await boardOf(cafe.kitchen)).data, number);
      return takePaymentAction({ key: `half-${number}`, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: { kind: 'percent', value: 50, reason: 'Regular' }, payments: [{ method: 'cash', paise: 6_000 }] });
    };
    table.allows = ['bills.take-payment'];
    expect(await pay()).toEqual({ status: 'error', message: 'Only an owner can give a discount here. An owner can let staff do it in the setup.' });
    table.allows = ['bills.take-payment', 'bills.discount'];
    expect(await pay()).toMatchObject({ status: 'ok' });
    table.allows = ['bills.take-payment'];
    await changeOrdering(cafe, { staffDiscounts: true });
    expect(await pay()).toMatchObject({ status: 'ok' });
  });

  it('tells a device apart a job that may not sell and a sale of another restaurant', async () => {
    const { GET, POST } = await import('./api/studio/offline/route');
    const sent = { version: 1, restaurantId: 'another', sentAt: new Date().toISOString(), sale: { kind: 'order', secret: 'a'.repeat(43), ref: 'KTP-1', at: new Date().toISOString(), service: 'takeaway', table: null, pickupName: '', lines: [{ itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: 12_000 }], totalPaise: 12_000, told: true } };
    const request = (method: string) => new Request('http://localhost:3000/', { method, headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(sent) : undefined });
    for (const response of [await GET(request('GET')), await POST(request('POST'))]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ success: false, code: 'not-allowed' });
    }
    table.allows = ['offline.sell'];
    const response = await POST(request('POST'));
    expect(response.status).toBe(403);
    expect(await response.json()).not.toHaveProperty('code');
  });

  it('asks who may sort out a sale, for the device’s copy', async () => {
    const copy = async (): Promise<{ readonly isOwner: boolean; readonly canDiscount: boolean }> => {
      const { GET } = await import('./api/studio/offline/route');
      return ((await (await GET(new Request('http://localhost:3000/'))).json()) as { readonly data: { readonly isOwner: boolean; readonly canDiscount: boolean } }).data;
    };
    table.allows = ['offline.sell'];
    expect(await copy()).toMatchObject({ isOwner: false, canDiscount: false });
    table.allows = ['offline.sell', 'offline.sort-out'];
    expect(await copy()).toMatchObject({ isOwner: true, canDiscount: true });
  });
});
