import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Promo as StudioPromo } from '@/features/promos/schema';
import { mainSlides, sideLoop } from '@/features/screen/loop';
import { applyEdit, emptyMenu } from './edit';
import { sampleMenu } from './sample';
import { menuEditSchema, menusFileSchema, type Menu, type MenuEdit } from './schema';
import { featuredPromos, screenProfile, screenRestaurant } from './to-screen';

const NOW = new Date('2026-10-19T10:00:00.000Z');
const TODAY = '2026-10-19';
/** The outlet's clock at ten in the morning, a Monday, on `today`. */
const clockOn = (today: string, minute = 10 * 60, weekday = 1) => ({ today, weekday, minute });
const profile = { name: 'Chai Point', tagline: 'Fresh chai all day' };
const PHOTO = '0f8fad5b-d9cb-469f-a165-70867728950e';

function ids() {
  let next = 0;
  return () => `id-${(next += 1)}`;
}

function edit(menu: Menu, value: MenuEdit): Menu {
  return applyEdit(menu, menuEditSchema.parse(value), { today: TODAY, now: NOW, newId: ids() });
}

it('a preview is told about calories and allergens, so its pages split where the TV’s do', () => {
  expect(screenProfile({ ...profile, fssai: true })).toEqual({ ...profile, fssai: true });
  for (const page of ['page.tsx', 'tvs/page.tsx', 'menu/page.tsx']) {
    expect(readFileSync(`src/app/studio/${page}`, 'utf8'), page).toMatch(/screenProfile\(restaurant\)/);
  }
});

describe('screenRestaurant', () => {
  it('leaves out a category outside its daypart, so breakfast is gone by the afternoon', () => {
    const ctx = { today: TODAY, now: NOW, newId: ids() };
    const dish = { nameHi: '', description: '', prices: [{ label: '', paise: 5000 }], diet: 'veg' as const, badges: [], kcal: null, serving: '', allergens: [] };
    const edits: MenuEdit[] = [
      { type: 'add-category', name: 'Breakfast', nameHi: '', daypart: { from: 7 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] } },
      { type: 'add-category', name: 'Chai', nameHi: '' },
      { type: 'add-item', categoryId: 'id-1', item: { ...dish, name: 'Poha' } },
      { type: 'add-item', categoryId: 'id-2', item: { ...dish, name: 'Masala chai' } },
    ];
    const menu = edits.reduce((current, change) => applyEdit(current, menuEditSchema.parse(change), ctx), emptyMenu(NOW));
    expect(screenRestaurant(profile, menu, clockOn(TODAY, 8 * 60)).categories.map((category) => category.name)).toEqual(['Breakfast', 'Chai']);
    expect(screenRestaurant(profile, menu, clockOn(TODAY, 15 * 60)).categories.map((category) => category.name)).toEqual(['Chai']);
  });

  it('turns paise into rupees, keeps sizes, and guesses a plate when there is no photo', () => {
    let menu = edit(emptyMenu(NOW), { type: 'add-category', name: 'Mains', nameHi: '' });
    menu = edit(menu, {
      type: 'add-item',
      categoryId: 'id-1',
      item: { name: 'Chicken biryani', nameHi: 'चिकन बिरयानी', description: '', prices: [{ label: 'Half', paise: 18000 }, { label: 'Full', paise: 32050 }], diet: 'nonveg', badges: [], kcal: 650, serving: '', allergens: [] },
    });
    const [item] = screenRestaurant(profile, menu, clockOn(TODAY)).categories[0].items;
    expect(item).toMatchObject({ name: 'Chicken biryani', nameHi: 'चिकन बिरयानी', price: 180, sizes: [{ label: 'Half', price: 180 }, { label: 'Full', price: 320.5 }], diet: 'nonveg', emoji: '🍛', soldOut: false });
    expect(item).not.toHaveProperty('description');
    expect(item).not.toHaveProperty('photo');
  });

  it('marks today’s sold-out items, leaves hidden items and empty categories off the screen', () => {
    const menu = sampleMenu(NOW, ids());
    const [chai, ginger] = menu.categories[0].items;
    let changed = edit(menu, { type: 'set-sold-out', itemId: chai.id, soldOut: true });
    changed = edit(changed, { type: 'set-hidden', itemId: ginger.id, hidden: true });
    changed = { ...changed, categories: [...changed.categories, { id: 'empty', name: 'Empty', nameHi: '', items: [] }] };
    const screen = screenRestaurant(profile, changed, clockOn(TODAY));
    const items = screen.categories[0].items;
    expect(items.find((item) => item.id === chai.id)?.soldOut).toBe(true);
    expect(items.some((item) => item.id === ginger.id)).toBe(false);
    expect(screen.categories.some((category) => category.name === 'Empty')).toBe(false);
    expect(screenRestaurant(profile, changed, clockOn('2026-10-20')).categories[0].items.find((item) => item.id === chai.id)?.soldOut).toBe(false);
  });

  it('links photos through the photo route', () => {
    const menu = sampleMenu(NOW, ids());
    const withPhoto = { ...menu, categories: [{ ...menu.categories[0], items: [{ ...menu.categories[0].items[0], photo: PHOTO }] }] };
    expect(screenRestaurant(profile, withPhoto, clockOn(TODAY)).categories[0].items[0].photo).toBe(`/api/photos/${PHOTO}`);
  });

  it('features marked dishes as promos and the ticker, never sold-out ones', () => {
    const screen = screenRestaurant(profile, sampleMenu(NOW, ids()), clockOn(TODAY));
    expect(screen.promos.length).toBeGreaterThan(0);
    expect(screen.promos.length).toBeLessThanOrEqual(4);
    expect(screen.promos[0]).toMatchObject({ label: 'Bestseller', headline: 'Masala chai', price: 30 });
    expect(screen.ticker[0]).toBe('Bestseller: Masala chai, ₹30');
    expect(screen.ads).toEqual([]);
    const soldOut = featuredPromos([{ id: 'c', name: 'Chai', items: [{ id: 'a', name: 'Chai', price: 30, diet: 'veg', emoji: '☕', soldOut: true, badges: ['bestseller'] }] }]);
    expect(soldOut).toEqual([]);
  });

  it('falls back to plain dishes, then to the name and tagline', () => {
    let menu = edit(emptyMenu(NOW), { type: 'add-category', name: 'Chai', nameHi: '' });
    menu = edit(menu, { type: 'add-item', categoryId: 'id-1', item: { name: 'Cutting chai', nameHi: '', description: '', prices: [{ label: '', paise: 1500 }], diet: 'veg', badges: [], kcal: null, serving: '', allergens: [] } });
    expect(screenRestaurant(profile, menu, clockOn(TODAY)).promos[0]).toMatchObject({ label: 'Chai', headline: 'Cutting chai', line: 'Chai' });
    const empty = screenRestaurant(profile, emptyMenu(NOW), clockOn(TODAY));
    expect(empty).toMatchObject({ categories: [], promos: [], ticker: ['Chai Point', 'Fresh chai all day'] });
  });
});

describe('sampleMenu', () => {
  it('is a valid menu the owner can edit', () => {
    const menu = sampleMenu(NOW, ids());
    expect(() => menusFileSchema.parse({ version: 1, menus: { r: menu } })).not.toThrow();
    expect(menu.categories.flatMap((category) => category.items).every((item) => !item.soldOutOn && !item.hidden)).toBe(true);
  });
});

describe('today’s special on the TV', () => {
  // The sample café: Masala chai is a bestseller; Adrak elaichi chai is a plain dish with no description.
  const menu = sampleMenu(NOW, ids());
  const [masala, adrak] = menu.categories[0].items;
  const special = (itemId: string, base: Menu = menu) => edit(base, { type: 'set-special', itemId });
  const plain = screenRestaurant(profile, menu, clockOn(TODAY));

  it('plays first, at its menu price, with the featured dishes still playing after it', () => {
    const screen = screenRestaurant(profile, special(adrak.id), clockOn(TODAY));
    expect(screen.promos[0]).toEqual({ id: `special-${adrak.id}`, kind: 'special', label: 'Today’s special', headline: 'Adrak elaichi chai', headlineHi: adrak.nameHi, line: 'Chai and coffee', price: 35, emoji: adrak.emoji });
    expect(screen.promos.slice(1)).toEqual(plain.promos);
    expect(screen.ticker[0]).toBe('Today’s special: Adrak elaichi chai, ₹35');
    expect(screen.specialId).toBe(adrak.id);
    expect(plain).not.toHaveProperty('specialId');
  });

  it('leads every layout: the side zone, the first full-board takeover, the ticker and the first Spotlight dish', () => {
    const screen = screenRestaurant(profile, special(adrak.id), clockOn(TODAY));
    const first = sideLoop(screen)[0];
    expect(first.kind === 'promo' && first.promo.id).toBe(`special-${adrak.id}`);
    const takeover = mainSlides('board', screen).find((slide) => slide.kind === 'promo');
    expect(takeover?.kind === 'promo' && takeover.promo.id).toBe(`special-${adrak.id}`);
    const hero = mainSlides('spotlight', screen)[0];
    expect(hero.kind === 'spotlight' && hero.item.id).toBe(adrak.id);
  });

  it('never plays a featured dish twice when it is also the special', () => {
    const screen = screenRestaurant(profile, special(masala.id), clockOn(TODAY));
    expect(screen.promos[0]).toMatchObject({ label: 'Today’s special', headline: 'Masala chai', price: 30 });
    expect(screen.promos.filter((promo) => promo.headline === 'Masala chai')).toHaveLength(1);
  });

  it('shows its description, photo and first size’s price when it has them', () => {
    let sized = edit(emptyMenu(NOW), { type: 'add-category', name: 'Mains', nameHi: '' });
    sized = edit(sized, {
      type: 'add-item',
      categoryId: 'id-1',
      item: { name: 'Chicken biryani', nameHi: '', description: 'Dum cooked, with raita', prices: [{ label: 'Half', paise: 18000 }, { label: 'Full', paise: 32000 }], diet: 'nonveg', badges: [], kcal: null, serving: '', allergens: [] },
    });
    const [biryani] = sized.categories[0].items;
    const withPhoto = { ...sized, categories: [{ ...sized.categories[0], items: [{ ...biryani, photo: PHOTO }] }] };
    const promo = screenRestaurant(profile, special(biryani.id, withPhoto), clockOn(TODAY)).promos[0];
    expect(promo).toMatchObject({ headline: 'Chicken biryani', line: 'Dum cooked, with raita', price: 180, photo: `/api/photos/${PHOTO}` });
  });

  it('stops while sold out and plays again back in stock the same day', () => {
    const soldOut = edit(special(adrak.id), { type: 'set-sold-out', itemId: adrak.id, soldOut: true });
    const screen = screenRestaurant(profile, soldOut, clockOn(TODAY));
    expect(screen.promos).toEqual(plain.promos);
    expect(screen).not.toHaveProperty('specialId');
    const back = edit(soldOut, { type: 'set-sold-out', itemId: adrak.id, soldOut: false });
    expect(screenRestaurant(profile, back, clockOn(TODAY)).promos[0].id).toBe(`special-${adrak.id}`);
  });

  it('doesn’t play outside its category’s daypart, or after its day ends', () => {
    const morning = { from: 7 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] };
    const timed = edit(special(adrak.id), { type: 'update-category', categoryId: menu.categories[0].id, name: 'Chai and coffee', nameHi: '', daypart: morning });
    expect(screenRestaurant(profile, timed, clockOn(TODAY, 8 * 60)).specialId).toBe(adrak.id);
    expect(screenRestaurant(profile, timed, clockOn(TODAY, 15 * 60))).not.toHaveProperty('specialId');
    expect(screenRestaurant(profile, special(adrak.id), clockOn('2026-10-20'))).not.toHaveProperty('specialId');
  });
});

describe('the size next to a price that shows alone (MT-26)', () => {
  // Masala chai, a bestseller, in two sizes; Adrak elaichi chai keeps its one price.
  const HALF = { label: 'Half', paise: 18_000 };
  const FULL = { label: 'Full', paise: 32_000 };
  const base = sampleMenu(NOW, ids());
  const [masala, adrak] = base.categories[0].items;
  const priced = (prices: Menu['categories'][number]['items'][number]['prices'], menu: Menu = base) => edit(menu, { type: 'set-prices', itemId: masala.id, prices: [...prices] });
  const sized = priced([HALF, FULL]);
  const made = (fields: Partial<StudioPromo> = {}): StudioPromo => ({ id: 'p1', template: 'happy-hour', dishes: [{ itemId: masala.id, size: 'Full' }], dealPaise: 25_000, headline: 'Masala chai for less', line: 'Full of ginger', festival: null, link: null, startsAt: null, endsAt: null, daypart: null, countdown: false, paused: false, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...fields });
  const play = (promo: StudioPromo | null, menu: Menu = sized) => screenRestaurant(profile, menu, clockOn(TODAY), { promos: promo ? [promo] : [], timeZone: 'Asia/Kolkata' });
  const sizeFor = (headline: string, menu: Menu = sized, size = 'Full') => play(made({ headline, dishes: [{ itemId: masala.id, size }], dealPaise: 1_000 }), menu).promos[0].size;

  it('names the first size on today’s special, on the card and in the moving line', () => {
    const screen = screenRestaurant(profile, edit(sized, { type: 'set-special', itemId: masala.id }), clockOn(TODAY));
    expect(screen.promos[0]).toMatchObject({ label: 'Today’s special', price: 180, size: 'Half' });
    expect(screen.ticker[0]).toBe('Today’s special: Masala chai (Half), ₹180');
  });

  it('names the first size on a featured dish, and none on a dish with one price', () => {
    const { promos, ticker } = play(null);
    expect(promos[0]).toMatchObject({ headline: 'Masala chai', price: 180, size: 'Half' });
    expect(ticker[0]).toBe('Bestseller: Masala chai (Half), ₹180');
    for (const promo of promos.slice(1)) expect(promo).not.toHaveProperty('size');
    for (const menu of [base, priced([{ label: 'Half', paise: 18_000 }])]) expect(play(null, menu).promos[0]).not.toHaveProperty('size');
  });

  it('names the size the owner picked on a happy hour, a new item and a festival with one dish', () => {
    const happy = play(made());
    expect(happy.promos[0]).toMatchObject({ price: 250, wasPrice: 320, size: 'Full' });
    expect(happy.ticker).toEqual(['Happy hour: Masala chai for less (Full), ₹250']);
    expect(play(made({ template: 'new', dealPaise: null })).promos[0]).toMatchObject({ price: 320, size: 'Full' });
    expect(play(made({ template: 'festival', festival: 'diwali', dealPaise: null, headline: 'Happy Diwali' })).promos[0]).toMatchObject({ price: 320, size: 'Full' });
  });

  it('says the size as the menu has it', () => {
    expect(play(made({ dishes: [{ itemId: masala.id, size: 'full' }] })).promos[0].size).toBe('Full');
    expect(sizeFor('Masala chai for less', priced([HALF, { label: 'फुल', paise: 32_000 }]), 'फुल')).toBe('फुल');
  });

  it('says none on a combo, a festival with two dishes, or a dish with one price', () => {
    const two = [{ itemId: masala.id, size: 'Full' }, { itemId: adrak.id, size: '' }];
    expect(play(made({ template: 'combo', dishes: two })).promos[0]).not.toHaveProperty('size');
    expect(play(made({ template: 'festival', festival: 'diwali', dishes: two, dealPaise: null })).promos[0]).not.toHaveProperty('size');
    expect(play(made({ dishes: [{ itemId: adrak.id, size: '' }], dealPaise: 2_500 })).promos[0]).not.toHaveProperty('size');
  });

  it.each(['Full masala chai for less', 'masala chai, FULL!', 'Masala chai (full) ₹250'])('leaves it out when the headline already says it: %s', (headline) => {
    expect(play(made({ headline })).promos[0]).not.toHaveProperty('size');
    expect(play(made({ headline })).ticker).toEqual([`Happy hour: ${headline}, ₹250`]);
  });

  it.each(['Fuller masala chai', 'Full-on masala chai', 'Masala chai for less'])('keeps it when the headline only looks like it does: %s', (headline) => {
    expect(sizeFor(headline)).toBe('Full');
  });

  it('doesn’t take a word of the dish’s own name, or part of another word, for the size', () => {
    const named = (name: string, nameHi = ''): Menu => ({ ...sized, categories: sized.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === masala.id ? { ...item, name, nameHi } : item)) })) });
    expect(sizeFor('Full moon chai for less', named('Full Moon Chai'))).toBe('Full');
    expect(sizeFor('Full full moon chai', named('Full Moon Chai'))).toBeUndefined();
    const hindi = priced([HALF, { label: 'फुल', paise: 32_000 }], named('Moon chai', 'फुल मून चाय'));
    expect(sizeFor('फुल मून चाय सस्ती', hindi, 'फुल')).toBe('फुल');
    expect(sizeFor('फुलका और चाय', hindi, 'फुल')).toBe('फुल');
    const small = priced([HALF, { label: 'S', paise: 32_000 }]);
    expect(sizeFor('Today’s masala chai', small, 'S')).toBe('S');
    expect(sizeFor("Today's masala chai", small, 'S')).toBe('S');
  });

  it('reads a size of more than one word, or with signs in it', () => {
    const large = priced([HALF, { label: 'Large (500 ml)', paise: 32_000 }]);
    expect(sizeFor('Large 500 ml masala chai', large, 'Large (500 ml)')).toBeUndefined();
    expect(sizeFor('Large masala chai', large, 'Large (500 ml)')).toBe('Large (500 ml)');
    expect(sizeFor('Masala chai + more', priced([HALF, { label: '+', paise: 32_000 }]), '+')).toBe('+');
  });
});

describe('promos from the studio on the TV', () => {
  // The sample café: Masala chai ₹30 (bestseller), Adrak elaichi chai ₹35, Cold coffee ₹120 (new) in Chai and coffee; Samosa ₹40 in Snacks.
  const menu = sampleMenu(NOW, ids());
  const items = menu.categories.flatMap((category) => category.items);
  const dish = (name: string) => items.find((item) => item.name.startsWith(name))?.id ?? '';
  const zone = 'Asia/Kolkata';
  const made = (fields: Partial<StudioPromo> = {}): StudioPromo => ({
    id: 'p1',
    template: 'combo',
    dishes: [{ itemId: dish('Masala chai'), size: '' }, { itemId: dish('Samosa'), size: '' }],
    dealPaise: 6000,
    headline: 'Chai and samosa',
    line: 'Every evening',
    festival: null,
    link: null,
    startsAt: null,
    endsAt: null,
    daypart: null,
    countdown: false,
    paused: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...fields,
  });
  const play = (promos: readonly StudioPromo[], base: Menu = menu, clock = clockOn(TODAY)) => screenRestaurant(profile, base, clock, { promos, timeZone: zone });
  const plain = screenRestaurant(profile, menu, clockOn(TODAY));

  it('replace the featured dishes while one is on air, after today’s special', () => {
    const screen = play([made()]);
    expect(screen.promos).toEqual([
      { id: 'promo-p1', kind: 'combo', label: 'Combo', headline: 'Chai and samosa', line: 'Every evening', price: 60, wasPrice: 70, emoji: items.find((item) => item.id === dish('Masala chai'))?.emoji },
    ]);
    expect(screen.ticker).toEqual(['Combo: Chai and samosa, ₹60']);
    const withSpecial = play([made()], edit(menu, { type: 'set-special', itemId: dish('Adrak') }));
    expect(withSpecial.promos.map((promo) => promo.id)).toEqual([`special-${dish('Adrak')}`, 'promo-p1']);
  });

  it('give the featured dishes back when none is on air: paused, not started, ended, sold out or needing a fix', () => {
    const soldOut = edit(menu, { type: 'set-sold-out', itemId: dish('Samosa'), soldOut: true });
    expect(play([made({ paused: true })]).promos).toEqual(plain.promos);
    expect(play([made({ startsAt: '2026-10-20T09:00' })]).promos).toEqual(plain.promos);
    expect(play([made({ endsAt: '2026-10-19T09:00' })]).promos).toEqual(plain.promos);
    expect(play([made({ dealPaise: 7000 })]).promos).toEqual(plain.promos);
    expect(play([made()], soldOut).promos).toEqual(screenRestaurant(profile, soldOut, clockOn(TODAY)).promos);
  });

  it('leave out a promo whose dish is outside its category’s daypart, and play in the order they were made', () => {
    const breakfast = { from: 7 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] };
    const timed = edit(menu, { type: 'update-category', categoryId: menu.categories[0].id, name: 'Chai and coffee', nameHi: '', daypart: breakfast });
    expect(play([made()], timed, clockOn(TODAY, 15 * 60)).promos.some((promo) => promo.id === 'promo-p1')).toBe(false);
    const second = made({ id: 'p2', template: 'new', dishes: [{ itemId: dish('Cold coffee'), size: '' }], dealPaise: null, headline: 'New: cold coffee' });
    expect(play([made(), second]).promos.map((promo) => promo.id)).toEqual(['promo-p1', 'promo-p2']);
  });

  it('carry their end for the TV to keep, the sooner of the end date and today’s run of their times, and a countdown when asked', () => {
    const happyHour = made({ template: 'happy-hour', dishes: [{ itemId: dish('Adrak'), size: '' }], dealPaise: 2500, daypart: { from: 9 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] }, endsAt: '2026-10-25T23:00', countdown: true });
    // 11:00 in India on 19 October is 05:30 UTC.
    expect(play([happyHour]).promos[0]).toMatchObject({ kind: 'happy-hour', label: 'Happy hour', price: 25, wasPrice: 35, endsAt: Date.parse('2026-10-19T05:30:00.000Z'), countdown: true });
    const tonight = play([made({ endsAt: '2026-10-19T21:00' })]).promos[0];
    expect(tonight).toMatchObject({ endsAt: Date.parse('2026-10-19T15:30:00.000Z') });
    expect(tonight).not.toHaveProperty('countdown');
    expect(play([made()]).promos[0]).not.toHaveProperty('endsAt');
  });

  it('price a new dish at its menu price, a festival at its one dish or not at all, and a QR with no price', () => {
    expect(play([made({ template: 'new', dishes: [{ itemId: dish('Cold coffee'), size: '' }], dealPaise: null })]).promos[0]).toMatchObject({ kind: 'new', label: 'New', price: 120 });
    const diwali = play([made({ template: 'festival', festival: 'diwali', dishes: [], dealPaise: null, headline: 'Happy Diwali' })]);
    expect(diwali.promos[0]).toMatchObject({ kind: 'festival', label: 'Diwali', emoji: '🎉' });
    expect(diwali.promos[0]).not.toHaveProperty('price');
    expect(diwali.ticker).toEqual(['Diwali: Happy Diwali']);
    expect(play([made({ template: 'festival', festival: 'holi', dishes: [{ itemId: dish('Samosa'), size: '' }], dealPaise: null })]).promos[0]).toMatchObject({ price: 40 });
    expect(play([made({ template: 'festival', festival: 'holi', dealPaise: null })]).promos[0]).not.toHaveProperty('price');
    const scan = play([made({ template: 'scan', dishes: [], dealPaise: null, headline: 'Order on Zomato', link: 'https://www.zomato.com/x' })]).promos[0];
    expect(scan).toMatchObject({ kind: 'scan', qrUrl: 'https://www.zomato.com/x', emoji: '📱' });
    expect(scan).not.toHaveProperty('price');
  });

  it('price a festival with two dishes at each dish’s menu price, named with its size, and follow the menu (PRD price table)', () => {
    const diwali = made({ template: 'festival', festival: 'diwali', dealPaise: null, headline: 'Diwali treats' });
    const shown = play([diwali]).promos[0];
    expect(shown.dishPrices).toEqual([
      { label: 'Masala chai', price: 30 },
      { label: items.find((item) => item.id === dish('Samosa'))?.name, price: 40 },
    ]);
    expect(shown).not.toHaveProperty('price');
    expect(shown).not.toHaveProperty('wasPrice');
    expect(play([diwali]).ticker).toEqual([`Diwali: Diwali treats, ${shown.dishPrices?.map(({ label, price }) => `${label} ₹${price}`).join(', ')}`]);
    const sized = edit(menu, { type: 'set-prices', itemId: dish('Masala chai'), prices: [{ label: 'Small', paise: 2500 }, { label: 'Large', paise: 4500 }] });
    const large = made({ ...diwali, dishes: [{ itemId: dish('Masala chai'), size: 'Large' }, { itemId: dish('Samosa'), size: '' }] });
    expect(play([large], sized).promos[0].dishPrices?.[0]).toEqual({ label: 'Masala chai (Large)', price: 45 });
    expect(play([made({ template: 'festival', festival: 'holi', dishes: [{ itemId: dish('Samosa'), size: '' }], dealPaise: null })]).promos[0]).not.toHaveProperty('dishPrices');
    expect(play([made()]).promos[0]).not.toHaveProperty('dishPrices');
  });

  it('bring the featured dishes along only while every one of them can end, for a TV with no internet by then', () => {
    const ends = made({ endsAt: '2026-10-19T21:00' });
    expect(play([ends]).featured).toEqual(plain.promos);
    expect(play([ends, made()])).not.toHaveProperty('featured');
    expect(play([])).not.toHaveProperty('featured');
  });

  it('carry a happy hour’s times for its tag, and no times on other promos', () => {
    const morning = { from: 9 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] };
    const happyHour = made({ template: 'happy-hour', dishes: [{ itemId: dish('Adrak'), size: '' }], dealPaise: 2500, daypart: morning });
    expect(play([happyHour]).promos[0]).toMatchObject({ kind: 'happy-hour', label: 'Happy hour', hours: '9 to 11 am' });
    expect(play([made({ daypart: morning })]).promos[0]).not.toHaveProperty('hours');
  });

  it('show the first dish’s photo', () => {
    const chai = items.find((item) => item.id === dish('Masala chai'));
    const withPhoto = { ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === chai?.id ? { ...item, photo: PHOTO } : item)) })) };
    expect(play([made()], withPhoto).promos[0]).toMatchObject({ photo: `/api/photos/${PHOTO}` });
  });
});

describe('a happy hour with times only (MT-26 check 6)', () => {
  it('counts down to the end of today’s times', () => {
    const menu = sampleMenu(NOW, ids());
    const [, adrak] = menu.categories[0].items;
    const happyHour: StudioPromo = { id: 'hh', template: 'happy-hour', dishes: [{ itemId: adrak.id, size: '' }], dealPaise: 2500, headline: 'Adrak chai ₹25', line: '', festival: null, link: null, startsAt: null, endsAt: null, daypart: { from: 9 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] }, countdown: true, paused: false, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    // 11:00 in India on 19 October is 05:30 UTC.
    expect(screenRestaurant(profile, menu, clockOn(TODAY), { promos: [happyHour], timeZone: 'Asia/Kolkata' }).promos[0]).toMatchObject({ endsAt: Date.parse('2026-10-19T05:30:00.000Z'), countdown: true });
  });
});

describe('Hindi names on promos (MT-28)', () => {
  it('give featured dishes and today’s special the dish’s Hindi name, and typed studio headlines none', () => {
    const menu = sampleMenu(NOW, ids());
    const [masala] = menu.categories[0].items;
    expect(screenRestaurant(profile, menu, clockOn(TODAY)).promos[0]).toMatchObject({ headline: 'Masala chai', headlineHi: masala.nameHi });
    const special = edit(menu, { type: 'set-special', itemId: masala.id });
    expect(screenRestaurant(profile, special, clockOn(TODAY)).promos[0]).toMatchObject({ label: 'Today’s special', headlineHi: masala.nameHi });
    const typed: StudioPromo = { id: 'p1', template: 'new', dishes: [{ itemId: masala.id, size: '' }], dealPaise: null, headline: 'Try our chai', line: '', festival: null, link: null, startsAt: null, endsAt: null, daypart: null, countdown: false, paused: false, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    expect(screenRestaurant(profile, menu, clockOn(TODAY), { promos: [typed], timeZone: 'Asia/Kolkata' }).promos[0]).not.toHaveProperty('headlineHi');
  });
});

describe('calories and allergens on the TV (MT-29)', () => {
  const menu = sampleMenu(NOW, ids());
  const [chai] = menu.categories[0].items;
  const labelled = { ...menu, categories: menu.categories.map((category, index) => (index === 0 ? { ...category, items: category.items.map((item) => (item.id === chai.id ? { ...item, kcal: 120, serving: '150 ml', allergens: ['milk' as const] } : item)) } : category)) };

  it('travel with each dish only while the restaurant shows them', () => {
    const off = screenRestaurant(profile, labelled, clockOn(TODAY));
    expect(off.categories[0].items[0]).not.toHaveProperty('kcal');
    expect(off.categories[0].items[0]).not.toHaveProperty('allergens');
    expect(off).not.toHaveProperty('fssai');
    const on = screenRestaurant({ ...profile, fssai: true }, labelled, clockOn(TODAY));
    expect(on.categories[0].items[0]).toMatchObject({ kcal: 120, serving: '150 ml', allergens: ['milk'] });
    expect(on.fssai).toBe(true);
  });

  it('leave out what a dish doesn’t have: no calories, no serving, no allergens ticked', () => {
    const on = screenRestaurant({ ...profile, fssai: true }, labelled, clockOn(TODAY));
    const plain = on.categories[0].items[1];
    expect(plain).not.toHaveProperty('serving');
    expect(plain).not.toHaveProperty('allergens');
  });
});
