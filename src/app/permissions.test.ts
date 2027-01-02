import { readdir, readFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refusalOf, type Permission } from '@/features/accounts/permissions';
import { byPrd, EVERY_ROLE } from '@/features/accounts/prd-table';
import { FileAccountsRepository, getAccountsRepository } from '@/features/accounts/repository';
import { getRepsRepository } from '@/features/accounts/reps';
import type { Role } from '@/features/accounts/roles';
import { currentAccess, hasRestaurant } from '@/features/accounts/session';
import { enter, goOut, setOwnPin } from '@/features/counter/run';
import { menuEditSchema } from '@/features/menu/schema';
import { billFor } from '@/features/orders/billing';
import { kitchenMoveSchema } from '@/features/orders/schema';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { boardOf, cart, changeOrdering, dishes, openCafe, placed, setClock, START, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage } from '@/features/orders/verify-storage';
import { loadDrawer, loadPassedOver, loadShift, loadShifts } from '@/features/shifts/studio';
import { JsonFileStore } from '@/lib/json-file-store';

/**
 * Every action, page and route asks the permission table for its line (MT-118, ADR-017). They are found in the code,
 * not listed from memory: a new one fails here until it is under the permission it asks for, or under why it asks none.
 * Then each is run with a made-up table, to see what it asks: by an owner while everything is refused, and by staff while
 * only that line is allowed. And each is run with the real one by all five, to match the PRD's table (its check 1).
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
/** `counter`: this browser is the shared counter, by this key. `lock`: and says that its screen is locked. */
const session = vi.hoisted(() => ({ token: null as string | null, counter: null as string | null, lock: null as string | null, page: '' }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000', referer: session.page }),
  cookies: async () => ({
    get: (name: string) => {
      const value = name === 'mt_session' ? session.token : name === 'mt_counter' ? session.counter : name === 'mt_counter_locked' ? session.lock : null;
      return value ? { name, value } : undefined;
    },
    set: () => undefined,
    delete: () => undefined,
  }),
}));
/** `allows` null: the real table answers. */
const table = vi.hoisted(() => ({ asked: [] as string[], allows: null as string[] | null }));
vi.mock('@/features/accounts/permissions', async (original) => {
  const real = await original<typeof import('@/features/accounts/permissions')>();
  return {
    ...real,
    may: (role: Role, permission: Permission) => {
      table.asked.push(permission);
      return table.allows ? table.allows.includes(permission) : real.may(role, permission);
    },
  };
});
/** What every element of a page was made with: the browser is sent that, also where no text shows it. */
const made = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock('react/jsx-dev-runtime', async (original) => {
  const real = await original<{ readonly jsxDEV: (...args: unknown[]) => unknown }>();
  return { ...real, jsxDEV: (...args: unknown[]) => (made.props.push(args[1]), real.jsxDEV(...args)) };
});

/** The first thing each asks, which lets it in or not. */
const ASKS: Readonly<Record<Exclude<Permission, 'orders.cancel-paid' | 'bills.discount' | 'bills.who' | 'bills.past' | 'bills.totals' | 'shifts.see-all'>, readonly string[]>> = {
  'orders.see': ['page /studio', 'page /studio/orders'],
  'orders.cook': ['start', 'done', 'undo', 'unavailable', 'complete', 'reopen'].map((type) => `action moveOrderAction ${type}`),
  'orders.pause': ['action setOrderingModeAction', 'action pausePlaceAction'],
  'orders.call-number': ['action callNumberAction', 'action collectNumberAction'],
  'orders.take': ['action placeCounterOrderAction', 'action changeOrderAction', 'action moveToTableAction', 'page /studio/orders/new'],
  'orders.cancel': ['action moveOrderAction cancel', 'action cancelWaitingAction'],
  'orders.set-up': [
    ...['turnOnOrdering', 'updateOrdering', 'addTables', 'renameTable', 'removeTable', 'replaceLink', 'saveStation', 'removeStation', 'setPrepMinutes'].map((name) => `action ${name}Action`),
    ...['useThisDevice', 'pairDevice', 'updateDevice', 'removeDevice', 'sendTestOrder', 'saveBillDetails', 'setStaffDiscounts', 'saveUpi', 'stopCounter'].map((name) => `action ${name}Action`),
    'route POST /api/studio/counter',
    'page /studio/orders/setup',
    'page /studio/orders/print',
  ],
  'bills.take-payment': ['action takePaymentAction', 'action moveOrderAction paid', 'action billSlipAction', 'page /studio/bills/amount'],
  'bills.give-back': ['action moveOrderAction refunded'],
  'bills.see': ['page /studio/bills', 'page /studio/bills/[billId]'],
  'shifts.run': ['action startShiftAction', 'action moveCashAction', 'action countShiftAction', 'action endShiftAction', 'page /studio/bills/shifts', 'page /studio/bills/shifts/[shiftId]'],
  'sales.see': ['page /studio/sales', 'route GET /studio/sales/file', 'page /studio/orders/past'],
  'menu.sold-out': ['action setSoldOutAction', 'action editMenuAction set-sold-out', 'action sellOutDishesAction', 'action undoSellOutAction'],
  'menu.edit': [
    ...['add-category', 'update-category', 'remove-category', 'move-category', 'add-item', 'update-item', 'set-prices', 'remove-item', 'move-item', 'set-hidden', 'set-special'].map((type) => `action editMenuAction ${type}`),
    ...['importMenu', 'startFromSample', 'uploadPhoto', 'removePhoto', 'readMenuPhoto', 'answerSpecialNudge'].map((name) => `action ${name}Action`),
    'page /studio/menu',
  ],
  'promos.see': ['page /studio/promos'],
  'promos.change': ['action savePromoAction', 'action setPromoPausedAction', 'action removePromoAction'],
  'stock.record': ['action recordStockAction', 'page /studio/stock', 'page /studio/stock/[ingredientId]'],
  'stock.set-up': ['action addIngredientAction', 'action changeIngredientAction', 'action stopTrackingAction', 'action saveUsesAction', 'action copyRecipeAction', 'page /studio/stock/add', 'page /studio/stock/dish/[itemId]'],
  'offline.sell': ['route GET /api/studio/offline', 'route HEAD /api/studio/offline', 'route POST /api/studio/offline'],
  'offline.sort-out': ['route DELETE /api/studio/offline'],
  'tvs.see': ['page /studio/tvs'],
  'tvs.link': ['action createScreenAction', 'action rotateLinkAction'],
  'tvs.change': ['updateScreen', 'connectTv', 'disconnectTv', 'lookAgain', 'removeScreen', 'keepLook', 'setReadyNumbers'].map((name) => `action ${name}Action`),
  'tvs.plays': ['page /studio/tvs/plays', 'route GET /studio/tvs/plays/file'],
  'restaurant.see': ['page /studio/restaurant'],
  'counter.own-pin': ['action pickMyPinAction'],
  'restaurant.change': ['updateRestaurant', 'addPerson', 'changePerson', 'removePerson', 'addAtCounter', 'setFssai', 'cancelInvite', 'newPin'].map((name) => `action ${name}Action`),
};

/** These ask for no permission, and why. */
const NOT_BY_ROLE: Readonly<Record<string, readonly string[]>> = {
  'signing in and out, before anyone has a role': ['action startSignInAction', 'action verifySignInAction', 'action signOutAction', 'page /sign-in'],
  'making a restaurant, for someone signed in who has none': ['action createRestaurantAction', 'page /studio/setup'],
  'says who can open another page, to someone who works here': ['page /studio/closed'],
  'the names at a shared counter, by its own key, before anyone is in': ['page /studio/counter'],
  'our own field team, by the mark on them, and only in their own demos (MT-35)': [...['startDemo', 'openDemo', 'renameDemo', 'handOver', 'deleteDemo', 'pairDemoTv'].map((name) => `action ${name}Action`), 'page /studio/demos'],
  'the team, by the team’s password, which each asks for itself': ['addRep', 'removeRep'].map((name) => `action ${name}Action`),
  'no session and no data: it shows what the device kept': ['page /studio/offline'],
  'the shared counter, by its own key, before anyone is in': ['route POST /api/studio/counter/visit'],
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
    'page /tracker/funnel',
    'page /tracker/reps',
    'action setTestRestaurantAction',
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
    ...['robots', 'sitemap', 'manifest', 'opengraph-image', 'not-found', 'global-error'].map((name) => `file ${name}`),
  ],
  'the title of our own tracker’s pages, behind the same password': ['metadata /tracker/docs/[slug]'],
  'sends someone without a cookie to sign in: the page and the action still ask': ['file proxy'],
  'the clock, which nobody can call from outside': ['sweep-called-numbers', 'sweep-drafts', 'sweep-orders', 'sweep-plays'].map((name) => `function ${name}`),
};

const APP = import.meta.dirname;
const SRC = dirname(APP);
const FUNCTIONS = join(SRC, '../netlify/functions');
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
/** Actions that do several things are looked at one by one. */
const PARTS: Readonly<Record<string, readonly string[]>> = {
  moveOrderAction: kitchenMoveSchema.options.map((option) => option.shape.type.value),
  editMenuAction: menuEditSchema.options.map((option) => option.shape.type.value),
};

interface Found {
  /** `action <name> <part>`, `page <path>`, `metadata <path>`, `route <method> <path>`, `file <name>` or `function <name>`. */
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
  const special = files.flatMap((file) => {
    const path = relative(APP, file);
    const [, name] = /^(?:.*\/)?(robots|sitemap|manifest|(?:opengraph|twitter)-image|icon|apple-icon|not-found|error|global-error|loading|forbidden|unauthorized)\.[jt]sx?$/.exec(path) ?? [];
    return name && !path.startsWith('..') ? [{ entry: `file ${name}`, file, name: 'default' }] : [];
  });
  const metadata = segments.map(async ({ file, path }): Promise<Found[]> => (/\bgenerateMetadata\b/.test(await readFile(file, 'utf8')) ? [{ entry: `metadata ${path}`, file, name: 'generateMetadata' }] : []));
  const scheduled = (await readdir(FUNCTIONS)).map((file) => ({ entry: `function ${file.replace(/\.[^.]+$/, '')}`, file: join(FUNCTIONS, file), name: 'default' }));
  const proxy = files.filter((file) => /^(proxy|middleware|instrumentation)\./.test(relative(SRC, file))).map((file) => ({ entry: `file ${relative(SRC, file).split('.')[0]}`, file, name: 'default' }));
  const routes = segments.map(async ({ file, kind, path }): Promise<Found[]> => {
    if (kind !== 'route') return [{ entry: `${kind} ${path}`, file, name: 'default' }];
    return Object.keys(await load(file)).filter((name) => METHODS.includes(name)).map((name) => ({ entry: `route ${name} ${path}`, file, name }));
  });
  return { found: [...(await Promise.all([...actions, ...routes, ...metadata])).flat(), ...special, ...scheduled, ...proxy], inside: kinds.filter(({ kind }) => kind === 'inside').map(({ file }) => relative(SRC, file)) };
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

const REFUSALS = [refusalOf('restaurant.change'), refusalOf('menu.edit'), refusalOf('menu.edit', 'rep')];

/** Runs one and says whether it turned them away: an action or a route in its words, a page by sending them elsewhere or saying so. */
async function isTurnedAway(entry: Found, args = argsFor(entry)): Promise<boolean> {
  const { [entry.name]: run } = await load(entry.file);
  if (entry.entry.startsWith('action')) {
    const state = await (run as (...args: readonly unknown[]) => Promise<{ readonly message?: string }>)(...args);
    expect(String(state.message)).not.toMatch(/signed out/);
    return REFUSALS.includes(String(state.message));
  }
  if (entry.entry.startsWith('route')) {
    const request = new Request('http://localhost:3000/', { method: entry.name, headers: { origin: 'http://localhost:3000' }, ...(entry.name === 'POST' ? { body: '{}' } : {}) });
    const response = await (run as (request: Request) => Promise<Response>)(request);
    const says = await response.text();
    expect(says).not.toMatch(/signed out/);
    return REFUSALS.some((refusal) => says.includes(refusal));
  }
  return (await openPage(entry)).isRefused;
}

/** Draws a page for whoever is signed in: whether it turned them away, and all it sends them. */
async function openPage({ name, file }: Found, change: object = {}): Promise<{ readonly isRefused: boolean; readonly sent: string }> {
  const { [name]: run } = await load(file);
  const problems: string[] = [];
  made.props = [];
  const props = { params: Promise.resolve({ billId: known.billId, ingredientId: known.ingredientId, itemId: 'dosa' }), searchParams: Promise.resolve({}), ...change };
  const stream = await renderToReadableStream(createElement(run as ComponentType<typeof props>, props), { onError: (error) => void problems.push(error instanceof Error ? error.message : String(error)) });
  await stream.allReady;
  const html = await new Response(stream).text();
  // Not there, for this person: a page says that as if it never was.
  const sentAway = problems.filter((problem) => problem.startsWith('Sent to ') || problem === 'NEXT_HTTP_ERROR_FALLBACK;404');
  expect(problems).toEqual(sentAway);
  // A page that let someone in, over data that didn't.
  expect(html).not.toMatch(/We couldn’t (add up|read) (what )?your/);
  // React's own marks between two pieces of text would hide a number.
  return { isRefused: sentAway.length > 0 || /Only an owner can see (sales|past orders|what the TVs played)/.test(html), sent: `${html.replaceAll('<!-- -->', '')}\n${made.props.map(plain).join('\n')}` };
}

/** The data in what an element was made with. The elements inside it have their own turn. */
const plain = (props: unknown): string => JSON.stringify(props, (_key, value: unknown) => (typeof value === 'object' && value !== null && '$$typeof' in value ? undefined : value)) ?? '';

/** Every file that was read or written, by its name. */
const stores: string[] = [];

let cafe: Cafe;
let known: { readonly billId: string; readonly ingredientId: string };

/** Everything saved, as it lies in storage. */
async function saved(): Promise<string> {
  const folder = dirname(process.env.ORDERS_DATA_FILE ?? '');
  return (await Promise.all((await readdir(folder, { recursive: true })).filter((name) => name.endsWith('.json')).sort().map((name) => readFile(join(folder, name), 'utf8')))).join('\n');
}

const PHONES: Readonly<Record<Role, string>> = { owner: '+919811111115', manager: '+919811111114', cashier: '+919811111113', kitchen: '+919811111112', staff: '+919811111111' };

async function signInAs(role: Role): Promise<void> {
  const accounts = getAccountsRepository();
  const phone = { channel: 'phone', value: PHONES[role] } as const;
  await accounts.addPerson(cafe.id, phone, role, new Date(), `x-${role}`);
  const started = await accounts.startSignIn(phone, new Date());
  const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, new Date()));
  if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
  session.token = verified.token;
}

const { addIngredientAction, saveUsesAction } = await import('./studio/stock/actions');
const { billSlipAction, changeOrderAction, moveOrderAction, takePaymentAction } = await import('./studio/orders/actions');

/** A dosa somebody pays for, and its order. */
async function paidOrder(): Promise<{ readonly orderId: string; readonly billId: string }> {
  const { number } = await placed(cafe.reception, cart(dishes('dosa'), { service: 'takeaway', pickupName: 'Asha' }));
  const { orderId } = ticketOf((await boardOf(cafe.kitchen)).data, number);
  const { bill, message } = await takePaymentAction({ key: `k-${orderId}`, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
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
  stores.length = 0;
  for (const method of ['read', 'update'] as const) {
    const real = JsonFileStore.prototype[method] as (this: unknown, ...args: unknown[]) => Promise<unknown>;
    vi.spyOn(JsonFileStore.prototype, method).mockImplementation(function (this: unknown, ...args: unknown[]) {
      stores.push(basename((this as { readonly filePath: string }).filePath));
      return real.apply(this, args);
    });
  }
});

afterEach(async () => {
  session.token = null;
  session.counter = null;
  session.lock = null;
  session.page = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeStorage();
});

const asking = Object.entries(ASKS).flatMap(([permission, entries]) => entries.map((entry) => [entry, permission] as const));
const entryOf = (wanted: string): Found => {
  const one = found.find(({ entry }) => entry === wanted);
  if (!one) throw new Error(`There is no ${wanted}.`);
  return one;
};

describe('the permission table and the app', () => {
  it('has every action, page and route, once, and nothing that is gone', () => {
    const listed = [...Object.values(ASKS), ...Object.values(NOT_BY_ROLE)].flat();
    expect(found.map(({ entry }) => entry).sort()).toEqual(listed.sort());
    // An action inside a component or a function couldn't be found or run here.
    expect(inside).toEqual([]);
    expect(Object.entries(ASKS).filter(([, entries]) => entries.length === 0)).toEqual([]);
  });

  it.each(asking)('%s turns an owner away without %s, and saves nothing', async (entry, permission) => {
    const before = await saved();
    expect(await isTurnedAway(entryOf(entry))).toBe(true);
    expect(table.asked[0]).toBe(permission);
    // Nothing but who they are was even looked at.
    expect(stores.filter((name) => name !== 'accounts.json')).toEqual([]);
    expect(await saved()).toBe(before);
  });

  it.each(asking)('%s lets staff in with only %s', async (entry, permission) => {
    await signInAs('staff');
    table.allows = [permission];
    expect(await isTurnedAway(entryOf(entry))).toBe(false);
  });

  it.each(EVERY_ROLE)('match the PRD’s table for a real %s', async (role) => {
    table.allows = null;
    await signInAs(role);
    const isOpen = [];
    for (const [entry, permission] of asking) {
      isOpen.push([entry, !(await isTurnedAway(entryOf(entry)))]);
      expect([entry, table.asked[0]]).toEqual([entry, permission]);
      table.asked = [];
    }
    expect(isOpen).toEqual(asking.map(([entry, permission]) => [entry, byPrd(role, permission as Permission)]));
  });

  /** What a rep may do in a draft (MT-35), from its PRD: the menu, promos and TVs, but never a TV's link. */
  const IN_A_DRAFT = ['menu.sold-out', 'menu.edit', 'promos.see', 'promos.change', 'tvs.see', 'tvs.change'];

  it('let a rep in a draft only at its menu, promos and TVs, and nowhere once they are out of it', async () => {
    table.allows = null;
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: '+919811111110' } as const;
    await getRepsRepository().add(phone, 'Ravi', new Date());
    const started = await accounts.startSignIn(phone, new Date());
    const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, new Date()));
    if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    const draft = await getRepsRepository().start(verified.userId, 'Sharma Sweets', new Date());
    session.page = `http://localhost:3000/studio/menu?demo=${draft.id}`;
    const isOpen = [];
    for (const [entry] of asking) isOpen.push([entry, !(await isTurnedAway(entryOf(entry)))]);
    expect(isOpen).toEqual(asking.map(([entry, permission]) => [entry, IN_A_DRAFT.includes(permission)]));

    // From a tab opened for another demo, or one that doesn't say, they can change nothing at all.
    await getRepsRepository().start(verified.userId, 'Anna Tiffin', new Date());
    const untouched = await saved();
    for (const page of [session.page, 'http://localhost:3000/studio/menu', '']) {
      session.page = page;
      for (const [entry, permission] of asking.filter(([entry, permission]) => entry.startsWith('action') && IN_A_DRAFT.includes(permission))) {
        const { file, name } = entryOf(entry);
        expect([entry, permission, await ((await load(file))[name] as (...args: readonly unknown[]) => Promise<unknown>)(...argsFor(entryOf(entry)))]).toMatchObject([entry, permission, { message: 'You’ve opened another demo since. Open this one again from Demos.' }]);
      }
    }
    expect(await saved()).toBe(untouched);

    await getRepsRepository().remove(verified.userId);
    await getRepsRepository().add(phone, 'Ravi', new Date());
    const before = await saved();
    for (const [wanted] of asking) {
      const entry = entryOf(wanted);
      if (wanted.startsWith('page')) expect([wanted, (await openPage(entry)).sent]).toEqual([wanted, expect.not.stringContaining('Sharma')]);
      else if (wanted.startsWith('action')) expect([wanted, await ((await load(entry.file))[entry.name] as (...args: readonly unknown[]) => Promise<unknown>)(...argsFor(entry))]).toMatchObject([wanted, { message: 'That demo isn’t open any more. Open it again from Demos.' }]);
    }
    expect(await saved()).toBe(before);
  });

  describe('at the shared counter, where the owner is signed in too', () => {
    const at = async () => (await getOrderingRepository().findCounter(session.counter ?? '')) as { readonly restaurantId: string; readonly counterId: string };

    beforeEach(async () => {
      table.allows = null;
      const { userId } = (await getAccountsRepository().team(cafe.id)).members[0];
      await getAccountsRepository().changePerson(cafe.id, userId, { name: 'Meera' });
      session.counter = await getOrderingRepository().addCounter(cafe.id, new Date());
      await setOwnPin(cafe.id, userId, '4826');
      expect(await enter(await at(), userId, '4826', new Date())).toEqual({ status: 'in' });
    });

    it('gives the owner no more than a manager', async () => {
      const isOpen = [];
      for (const [entry] of asking) isOpen.push([entry, !(await isTurnedAway(entryOf(entry)))]);
      expect(isOpen).toEqual(asking.map(([entry, permission]) => [entry, byPrd('manager', permission as Permission)]));
    });

    it.each([
      ['nobody is in', async () => goOut(await at())],
      ['its screen is locked, whoever we think is in', () => void (session.lock = '1')],
    ])('opens nothing while %s, and says so', async (_when, lock) => {
      await lock();
      const before = await saved();
      for (const [wanted] of asking) {
        const entry = entryOf(wanted);
        const { [entry.name]: run } = await load(entry.file);
        if (wanted.startsWith('action')) {
          expect([wanted, await (run as (...args: readonly unknown[]) => Promise<unknown>)(...argsFor(entry))]).toMatchObject([wanted, { message: 'Nobody is in here. Tap your name first, then try again.' }]);
        } else if (wanted.startsWith('route')) {
          const response = await (run as (request: Request) => Promise<Response>)(new Request('http://localhost:3000/', { method: entry.name, headers: { origin: 'http://localhost:3000' } }));
          expect([wanted, response.status]).toEqual([wanted, 401]);
        } else {
          const { isRefused, sent } = await openPage(entry);
          // The names to tap are there, and nothing of what anyone may see.
          expect([wanted, isRefused, /dosa|₹/i.test(sent)]).toEqual([wanted, true, false]);
        }
      }
      expect(table.asked).toEqual([]);
      expect(await saved()).toBe(before);
    });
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

  const payFor = async (orderId: string, discount: object | null = null) =>
    takePaymentAction({ key: `pay-${orderId}`, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: discount as never, payments: [{ method: 'cash', paise: discount ? 6_000 : 12_000 }] });
  const newOrder = async (): Promise<string> => {
    const { number } = await placed(cafe.reception, cart(dishes('dosa'), { service: 'takeaway', pickupName: 'Asha' }));
    return ticketOf((await boardOf(cafe.kitchen)).data, number).orderId;
  };
  const HALF = { kind: 'percent', value: 50, reason: 'Regular' };

  beforeEach(() => {
    table.allows = null;
  });

  it.each(EVERY_ROLE)('is the PRD’s table for a paid order a %s cancels, and the money for it', async (role) => {
    const { orderId } = await paidOrder();
    await signInAs(role);
    const cancelled = await moveOrderAction({ type: 'cancel', orderId, reason: 'Closed' });
    const may = byPrd(role, 'orders.cancel-paid');
    expect(cancelled.status).toBe(may ? 'ok' : 'error');
    expect((await orderNow(orderId)).state).toBe(may ? 'cancelled' : 'placed');
    if (role === 'cashier') expect(cancelled.message).toBe('This order is paid, so you can’t cancel it. Ask an owner or a manager.');
    if (may) expect((await moveOrderAction({ type: 'refunded', orderId, amountPaise: 12_000, method: 'cash', key: 'back' })).status).toBe('ok');
  });

  // Nobody can today (MT-111), so nobody who shouldn't can: a dish off a paid order is money due back, like cancelling it.
  it.each(EVERY_ROLE)('takes no dish off a paid order for a %s, and a change that was in before it was paid stays as it was', async (role) => {
    const two = async () => {
      const { number } = await placed(cafe.reception, cart(dishes('dosa', 'chai'), { service: 'takeaway', pickupName: 'Asha' }));
      return orderNow(ticketOf((await boardOf(cafe.kitchen)).data, number).orderId);
    };
    const chaiOff = ({ id, lines }: Awaited<ReturnType<typeof two>>, key: string) => ({ orderId: id, key, add: [], remove: [lines[1].id], seenTotalPaise: 12_000 });
    const [changed, whole] = [await two(), await two()];
    const made = chaiOff(changed, 'reply-lost');
    expect((await changeOrderAction(made)).status).toBe('ok');
    expect((await payFor(changed.id)).status).toBe('ok');
    expect((await takePaymentAction({ key: 'whole', orderIds: [whole.id], leftOutIds: [], seenTotalPaise: 15_000, discount: null, payments: [{ method: 'cash', paise: 15_000 }] })).status).toBe('ok');
    const before = [await orderNow(changed.id), await orderNow(whole.id)];
    await signInAs(role);
    expect((await changeOrderAction(made)).status).toBe(byPrd(role, 'orders.take') ? 'ok' : 'error');
    expect((await changeOrderAction(chaiOff(whole, 'never-arrived'))).status).toBe('error');
    expect([await orderNow(changed.id), await orderNow(whole.id)]).toEqual(before);
  });

  it.each(EVERY_ROLE)('is the PRD’s table for a discount a %s gives, before and after the owner lets cashiers and staff', async (role) => {
    const [first, second] = [await newOrder(), await newOrder()];
    await signInAs(role);
    const before = await payFor(first, HALF);
    expect(before.status).toBe(byPrd(role, 'bills.discount') ? 'ok' : 'error');
    if (role === 'cashier') expect(before.message).toBe('Only an owner or a manager can give a discount here. An owner can let cashiers and staff do it in the setup.');
    await changeOrdering(cafe, { staffDiscounts: true });
    expect((await payFor(second, HALF)).status).toBe(byPrd(role, 'bills.take-payment') ? 'ok' : 'error');
  });

  it.each(EVERY_ROLE)('is the PRD’s table for the bills a %s opens: another day’s, the day’s takings, and who did it', async (role) => {
    const pages = Object.fromEntries(['/studio', '/studio/bills', '/studio/bills/[billId]', '/studio/orders'].map((path) => [path, found.find(({ entry }) => entry === `page ${path}`) as Found]));
    // Yesterday, one bill of ₹120, by the owner before this. Today, two of ₹120 and a finished order of them.
    const yesterday = known.billId;
    setClock(START + 24 * 60 * 60_000);
    await boardOf(cafe.kitchen);
    await getAccountsRepository().changePerson(cafe.id, (await getAccountsRepository().team(cafe.id)).members[0].userId, { name: 'x-founder' });
    const [first, second] = [await paidOrder(), await paidOrder()];
    for (const { orderId } of [first, second]) {
      const lineIds = (await orderNow(orderId)).lines.map(({ id }) => id);
      for (const move of [{ type: 'done', lineIds }, { type: 'complete', orderId }] as const) expect(await moveOrderAction(move)).toEqual({ status: 'ok' });
    }
    await signInAs(role);
    const team = vi.spyOn(FileAccountsRepository.prototype, 'team');

    const mayTotal = byPrd(role, 'bills.totals');
    const TOTAL = /24[,_]?000|₹240\b/;
    const today = await openPage(pages['/studio']);
    const bills = await openPage(pages['/studio/bills']);
    const orders = await openPage(pages['/studio/orders']);
    expect([today, orders].map(({ isRefused }) => isRefused)).toEqual([false, false]);
    expect([today, orders, bills].map(({ sent }) => TOTAL.test(sent))).toEqual([mayTotal, mayTotal, mayTotal]);

    const maySeePast = byPrd(role, 'bills.past');
    const day = '2026-12-29';
    const past = await openPage(pages['/studio/bills'], { searchParams: Promise.resolve({ day }) });
    expect(past.sent.includes(yesterday)).toBe(maySeePast);
    const opened = async (billId: string) => (await openPage(pages['/studio/bills/[billId]'], { params: Promise.resolve({ billId }) })).sent;
    const [theirs, old] = [await opened(first.billId), await opened(yesterday)];
    expect(theirs.includes('Masala dosa')).toBe(byPrd(role, 'bills.see'));
    expect(old.includes('Masala dosa')).toBe(maySeePast);
    expect(Boolean((await billSlipAction(first.billId)).slip)).toBe(byPrd(role, 'bills.take-payment'));
    expect(Boolean((await billSlipAction(yesterday)).slip)).toBe(maySeePast);

    // The list of people isn't even read for someone who may see no names.
    const seesNames = byPrd(role, 'bills.who');
    expect(team.mock.calls.length > 0).toBe(seesNames);
    const access = await currentAccess();
    const given = hasRestaurant(access) ? JSON.stringify(await billFor(access, first.billId, new Date())) : '';
    expect(given.includes('x-founder')).toBe(seesNames);
    for (const sent of [theirs, ...[today, bills, orders, past].map((page) => page.sent)]) if (!seesNames) expect(sent).not.toContain('x-founder');
  });

  it.each(EVERY_ROLE)('is the PRD’s table for what a drawer nobody counted should have held, with a %s starting the next shift', async (role) => {
    const { startShiftAction } = await import('./studio/bills/shifts/actions');
    const start = (key: string, over?: string) => startShiftAction({ key, cashPaise: 700_000, ...(over ? { over } : {}) });
    const access = async () => {
      const found = await currentAccess();
      if (!hasRestaurant(found)) throw new Error('Nobody is signed in.');
      return found;
    };
    expect(await start('00000000-0000-4000-8000-000000000001')).toEqual({ status: 'ok' });
    setClock(START + 60_000);
    await paidOrder();
    const { drawer } = await loadDrawer(await access(), new Date());
    if (drawer.status !== 'open') throw new Error('The shift isn’t open.');
    setClock(START + 24 * 60 * 60_000);
    await signInAs(role);
    const answer = await start('00000000-0000-4000-8000-000000000002', drawer.shiftId);
    expect(answer.status).toBe(byPrd(role, 'shifts.run') ? 'ok' : 'error');
    if (answer.status === 'error') {
      const mine = session.token;
      session.token = cafe.token;
      expect(await start('00000000-0000-4000-8000-000000000003', drawer.shiftId)).toEqual({ status: 'ok' });
      session.token = mine;
    }

    // ₹7,000 and a dosa. Its row in the list, its own page and its address, and what the next shift's own page says.
    const [who, should] = [await access(), /712[,_]?000|7,120\b/];
    const loaded = [await loadShifts(who, null), await loadPassedOver(who, drawer.shiftId), await loadShift(who, drawer.shiftId), await loadDrawer(who, new Date())].map((data) => JSON.stringify(data));
    const seesAll = byPrd(role, 'shifts.see-all');
    expect(loaded.map((data) => should.test(data))).toEqual([seesAll, seesAll, false, false]);
    expect(JSON.stringify(answer)).not.toMatch(should);
    for (const page of found.filter(({ entry }) => entry.startsWith('page /studio/bills/shifts'))) {
      const { sent } = await openPage(page, { params: Promise.resolve({ shiftId: drawer.shiftId }) });
      expect([page.entry, should.test(sent)]).toEqual([page.entry, seesAll]);
    }
  });

  it.each(EVERY_ROLE)('sends a %s no page with someone else’s number or name, unless they may see it', async (role) => {
    await signInAs(role);
    const mine = session.token;
    for (const other of EVERY_ROLE.filter((one) => one !== role)) await signInAs(other);
    session.token = mine;
    const team = vi.spyOn(FileAccountsRepository.prototype, 'team');
    for (const page of found.filter(({ entry }) => entry.startsWith('page /studio') && entry !== 'page /studio/setup')) {
      const { sent } = await openPage(page);
      // Setting up the shared counter lists who has a PIN: names for an owner, never a number.
      const seesNames = byPrd(role, 'orders.set-up') && page.entry === 'page /studio/orders/setup';
      const others = EVERY_ROLE.filter((one) => one !== role && (sent.includes(PHONES[one].slice(3)) || (!seesNames && sent.includes(`x-${one}`))));
      if (!(byPrd(role, 'restaurant.change') && page.entry === 'page /studio/restaurant')) expect([page.entry, others]).toEqual([page.entry, []]);
    }
    if (!byPrd(role, 'bills.who')) expect(team).not.toHaveBeenCalled();
  });

  it.each(EVERY_ROLE.filter((role) => role !== 'owner'))('leaves all an owner sets as it was, whatever a %s adds to any action', async (role) => {
    await signInAs(role);
    // Everyone may pause, and whoever edits the menu answers "Add today's special?".
    const settings = async () => {
      const [ordering, accounts] = [{ ...(await getOrderingRepository().get(cafe.id)), mode: undefined }, JSON.parse(await readFile(process.env.ACCOUNTS_DATA_FILE ?? '', 'utf8')) as object];
      const others = await Promise.all(['SCREENS', 'PROMOS'].map((name) => readFile(process.env[`${name}_DATA_FILE`] ?? '', 'utf8').catch(() => '')));
      return JSON.stringify([ordering, accounts, others]).replace(/"(paused|specialNudgeAnswered)":(true|false)/g, '');
    };
    const before = await settings();
    const { orderId } = await paidOrder().catch(() => ({ orderId: NO_ORDER }));
    const ON = { staffDiscounts: true, isOwner: true, mayDiscount: true, role: 'owner' };
    for (const entry of found.filter((one) => asking.some(([name]) => name === one.entry && name.startsWith('action')))) {
      const { [entry.name]: run } = await load(entry.file);
      for (const first of [argsFor(entry)[0], cafe.reception, cafe.tables[0].id, orderId, cafe.id]) {
        for (const more of [[true, true, true], [ON, ON], ['owner', 'owner']]) await (run as (...args: readonly unknown[]) => Promise<unknown>)(first, ...more).catch(() => undefined);
      }
    }
    expect(await settings()).toBe(before);
  });

  it('is only handed what this person may see: no page or action loads the money past that', async () => {
    const files = (await readdir(APP, { recursive: true })).filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.test.ts'));
    const texts = await Promise.all(files.map(async (file) => [file, await readFile(join(APP, file), 'utf8')] as const));
    expect(texts.filter(([, text]) => /\b(loadBills|loadBill|loadOrdersToday|loadOfflineSnapshot)\b/.test(text)).map(([file]) => file)).toEqual([]);
  });

  it('tells a device apart a job that may not sell and a sale of another restaurant', async () => {
    const { GET, POST } = await import('./api/studio/offline/route');
    const sent = { version: 1, sentAt: new Date().toISOString(), sale: { kind: 'order', secret: 'a'.repeat(43), ref: 'KTP-1', at: new Date().toISOString(), service: 'takeaway', table: null, pickupName: '', lines: [{ itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: 12_000 }], totalPaise: 12_000, told: true } };
    const request = (method: string, restaurantId = 'another') => new Request('http://localhost:3000/', { method, headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify({ ...sent, restaurantId }) : undefined });
    table.allows = [];
    for (const response of [await GET(request('GET')), await POST(request('POST'))]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ success: false, code: 'not-allowed' });
    }
    // Which kind of sale it is counts too.
    table.allows = ['offline.sell', 'bills.take-payment'];
    expect(await (await POST(request('POST', cafe.id))).json()).toMatchObject({ code: 'not-allowed' });
    table.allows = ['offline.sell', 'orders.take'];
    const response = await POST(request('POST'));
    expect(response.status).toBe(403);
    expect(await response.json()).not.toHaveProperty('code');
  });
});
