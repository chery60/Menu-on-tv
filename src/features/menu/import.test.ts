import { describe, expect, it } from 'vitest';
import { parseDelimited, parseMenuText, readMenuRows, toItemInput, type ImportedItem } from './import';
import { itemInputSchema } from './schema';

const brief = (items: readonly ImportedItem[]) => items.map(({ category, name, prices, diet, flag }) => ({ category, name, prices: prices.map(({ label, paise }) => (label ? `${label} ${paise / 100}` : paise / 100)), diet, flag }));
const one = (text: string) => brief(parseMenuText(text))[0];

describe('pasted text', () => {
  it('reads a WhatsApp menu with headings, rupee signs and half and full prices', () => {
    const text = [
      '*Sharma Ji Ka Dhaba* 🍛',
      '',
      '*Snacks*',
      '1. Samosa - ₹20',
      '• Vada pav 25/-',
      'Paneer pakoda Rs. 80',
      'Aloo tikki chaat......Rs 60',
      '',
      'Main course:',
      'Chicken biryani half 180 full 320',
      'Dal makhani (H) 140 (F) 240',
      'Mutton rogan josh 260 half 480 full',
      '',
      'DRINKS',
      'Masala chai 30',
      'Cold coffee ₹ 1,200',
    ].join('\n');

    expect(brief(parseMenuText(text))).toEqual([
      { category: 'Snacks', name: 'Samosa', prices: [20], diet: 'veg', flag: null },
      { category: 'Snacks', name: 'Vada pav', prices: [25], diet: 'veg', flag: null },
      { category: 'Snacks', name: 'Paneer pakoda', prices: [80], diet: 'veg', flag: null },
      { category: 'Snacks', name: 'Aloo tikki chaat', prices: [60], diet: 'veg', flag: null },
      { category: 'Main course', name: 'Chicken biryani', prices: ['Half 180', 'Full 320'], diet: 'nonveg', flag: null },
      { category: 'Main course', name: 'Dal makhani', prices: ['Half 140', 'Full 240'], diet: 'veg', flag: null },
      { category: 'Main course', name: 'Mutton rogan josh', prices: ['Half 260', 'Full 480'], diet: 'nonveg', flag: null },
      { category: 'Drinks', name: 'Masala chai', prices: [30], diet: 'veg', flag: null },
      { category: 'Drinks', name: 'Cold coffee', prices: [1200], diet: 'veg', flag: null },
    ]);
  });

  it('keeps line numbers so the owner can find each dish', () => {
    expect(parseMenuText('Snacks\nSamosa 20\n\nChai 10').map((item) => item.line)).toEqual([2, 4]);
  });

  it('names two bare prices Half and Full, but asks the owner to check', () => {
    expect(one('Chicken curry 180/320')).toMatchObject({ prices: ['Half 180', 'Full 320'], flag: expect.stringMatching(/Half and Full/) });
    expect(one('Lassi 80 60')).toMatchObject({ prices: [80, 60], flag: 'Name each size, like Half and Full.' });
    expect(one('Pizza 199 299 399')).toMatchObject({ prices: [199, 299, 399], flag: 'Name each size, like Half and Full.' });
  });

  it('reads sizes before or after their prices, and small sizes, units and plates', () => {
    expect(one('Chicken biryani 180 half 320 full').prices).toEqual(['Half 180', 'Full 320']);
    expect(one('Margherita S 199 M 299 L 399').prices).toEqual(['Small 199', 'Medium 299', 'Large 399']);
    expect(one('Farmhouse pizza 7 inch 249 10 inch 399').prices).toEqual(['7 inch 249', '10 inch 399']);
    expect(one('Paneer tikka half plate 160 full plate 280').prices).toEqual(['Half 160', 'Full 280']);
    expect(one('Egg curry adha 70 poora 120')).toMatchObject({ prices: ['Half 70', 'Full 120'], diet: 'nonveg' });
  });

  it('keeps a pack size in the name when there is only one price', () => {
    expect(one('Pepsi 500 ml 40')).toMatchObject({ name: 'Pepsi 500 ml', prices: [40] });
    expect(one('Samosa (2 pcs) 30')).toMatchObject({ name: 'Samosa (2 pcs)', prices: [30] });
  });

  it.each([
    ['Gulab jamun, 2 pieces 60', 'Gulab jamun 2 pieces', 60],
    ['Gulab jamun 2pieces 60', 'Gulab jamun 2pieces', 60],
    ['2 pieces gulab jamun 60', '2 pieces gulab jamun', 60],
    ['Idli (2 pcs) 40', 'Idli (2 pcs)', 40],
    ['Idli 40 (2 pcs)', 'Idli (2 pcs)', 40],
    ['Coke 500 ml 40', 'Coke 500 ml', 40],
    ['COKE 500 ML 40', 'Coke 500 ml', 40],
    ['7 Up 40', '7 Up', 40],
    ['7 Up 500 ml 40', '7 Up 500 ml', 40],
    ['गुलाब जामुन, 2 पीस 60', 'गुलाब जामुन 2 पीस', 60],
    ['गुलाब जामुन, 2 pieces 60', 'गुलाब जामुन 2 pieces', 60],
    ['इडली (2 पीस) 40', 'इडली (2 पीस)', 40],
    ['चिकन 65 ₹180', 'चिकन 65', 180],
    ['कोक 500 मिली 40', 'कोक 500 मिली', 40],
    ['7 अप 40', '7 अप', 40],
    ['इडली (२ पीस) ४०', 'इडली (2 पीस)', 40],
  ])('keeps a number in the name as the owner typed it: %s', (text, name, price) => {
    expect(parseMenuText(text)).toMatchObject([{ name, nameHi: '', prices: [{ label: '', paise: price * 100 }], flag: null }]);
  });

  it('asks about a bare number in a Hindi name too', () => {
    expect(one('चिकन 90 180')).toMatchObject({ name: 'चिकन 90', prices: [180], flag: expect.stringContaining('“90”') });
    expect(one('चिकन 65 180')).toMatchObject({ name: 'चिकन 65', prices: [180], flag: null });
  });

  it('keeps a number before named sizes in the name, and asks unless it is a dish like Chicken 65', () => {
    expect(one('Chicken 90 half 180 full 320')).toMatchObject({ name: 'Chicken 90', prices: ['Half 180', 'Full 320'], flag: expect.stringContaining('“90”') });
    expect(one('Chicken 65 half 180 full 320')).toMatchObject({ name: 'Chicken 65', prices: ['Half 180', 'Full 320'], flag: null });
    // Which size is 65 or 180 can't be told here.
    expect(one('Chicken 65 half 180')).toMatchObject({ flag: 'Name each size, like Half and Full.' });
  });

  it.each([
    ['Gulab jamun गुलाब जामुन 2 pieces 60', 'Gulab jamun 2 pieces', 'गुलाब जामुन'],
    ['Idli (2 pcs) इडली (2 पीस) 40', 'Idli (2 pcs)', 'इडली (2 पीस)'],
    ['Chicken 65 चिकन 65 ₹180', 'Chicken 65', 'चिकन 65'],
    ['7 Up 7 अप 40', '7 Up', '7 अप'],
    ['Chai & samosa चाय & समोसा 45', 'Chai & samosa', 'चाय & समोसा'],
    ['Samosa (समोसा) 20', 'Samosa', 'समोसा'],
    ['Samosa/समोसा 20', 'Samosa', 'समोसा'],
  ])('puts each number with its own language: %s', (text, name, nameHi) => {
    expect(parseMenuText(text)).toMatchObject([{ name, nameHi, flag: null }]);
  });

  it('reads pack sizes with a price each, in English and Hindi', () => {
    expect(one('Coke 1 litre 50 2 litres 90')).toMatchObject({ name: 'Coke', prices: ['1 litre 50', '2 litres 90'] });
    expect(one('Momos (6 pcs) 80 (12 pcs) 150')).toMatchObject({ name: 'Momos', prices: ['6 pcs 80', '12 pcs 150'] });
    expect(one('मोमोज 6 पीस 80 12 पीस 150')).toMatchObject({ name: 'मोमोज', prices: ['6 पीस 80', '12 पीस 150'] });
    expect(one('चिकन बिरयानी हाफ 180 फुल 320')).toMatchObject({ name: 'चिकन बिरयानी', prices: ['Half 180', 'Full 320'] });
  });

  it('keeps a pack size after a comma with the dish before it', () => {
    const read = (text: string) => brief(parseMenuText(text)).map(({ name, prices }) => `${name}: ${prices.join(', ')}`);
    expect(read('Chicken wings 6 pieces 180, 12 pieces 320')).toEqual(['Chicken wings: 6 pieces 180, 12 pieces 320']);
    expect(read('Gulab jamun, 2 pieces 60, Rasgulla, 2 pieces 50')).toEqual(['Gulab jamun 2 pieces: 60', 'Rasgulla 2 pieces: 50']);
    expect(read('Chicken biryani half 180, full 320, Samosa 20')).toEqual(['Chicken biryani: Half 180, Full 320', 'Samosa: 20']);
  });

  it('uses only the marked price when a number belongs to the name', () => {
    expect(one('Chicken 65 ₹220')).toMatchObject({ name: 'Chicken 65', prices: [220], flag: null });
    expect(one('Biryani for 2 Rs. 450/-')).toMatchObject({ name: 'Biryani for 2', prices: [450], flag: null });
    expect(one('7up 40')).toMatchObject({ name: '7up', prices: [40] });
  });

  it('splits a line that lists several dishes, but not a line of sizes', () => {
    expect(brief(parseMenuText('Samosa 20, Kachori 25; Vada pav 30')).map((item) => `${item.name} ${item.prices.join()}`)).toEqual(['Samosa 20', 'Kachori 25', 'Vada pav 30']);
    expect(one('Chicken biryani half 180, full 320').prices).toEqual(['Half 180', 'Full 320']);
    expect(one('Lassi sweet, salted 60')).toMatchObject({ name: 'Lassi sweet salted', prices: [60] });
    expect(one('Masala dosa ₹60 Rava dosa ₹70').flag).toMatch(/more than one dish/);
  });

  it('flags a dish with no price instead of guessing, and drops headings with nothing under them', () => {
    const items = brief(parseMenuText('Our menu\n\nSnacks\nSamosa 20\nPaneer tikka\nVada pav 25\n\n-----\nThank you'));
    expect(items).toEqual([
      { category: 'Snacks', name: 'Samosa', prices: [20], diet: 'veg', flag: null },
      { category: 'Snacks', name: 'Paneer tikka', prices: [], diet: 'veg', flag: 'No price found. Type the price.' },
      { category: 'Snacks', name: 'Vada pav', prices: [25], diet: 'veg', flag: null },
    ]);
    expect(one('30 Masala chai')).toMatchObject({ prices: [], flag: 'No price found. Type the price.' });
  });

  it('reads a section name between dishes as a heading, but not an unpriced dish', () => {
    const items = brief(parseMenuText('Chai and coffee\nMasala chai 20\nFilter coffee 30\nSnacks\nSamosa 15\nMasala dosa\nHot drinks & coolers\nCold coffee 60\nBakes\nBanana cake 45'));
    expect(items.map((item) => [item.category, item.name, item.prices.length > 0])).toEqual([
      ['Chai and coffee', 'Masala chai', true],
      ['Chai and coffee', 'Filter coffee', true],
      ['Snacks', 'Samosa', true],
      ['Snacks', 'Masala dosa', false],
      ['Hot drinks & coolers', 'Cold coffee', true],
      ['Bakes', 'Banana cake', true],
    ]);
  });

  it('reads a heading with a note in brackets, after the shop name at the top', () => {
    const items = brief(parseMenuText('*GUPTA SWEETS* 🍬\nMITHAI (per kg)\nKaju katli Rs 900\nSoan papdi 400/-\nSamosa 15\nSweets (fresh daily)\nRasgulla 40'));
    expect(items.map((item) => [item.category, item.name, item.flag])).toEqual([
      ['Mithai (per kg)', 'Kaju katli', null],
      ['Mithai (per kg)', 'Soan papdi', null],
      ['Mithai (per kg)', 'Samosa', null],
      ['Sweets (fresh daily)', 'Rasgulla', null],
    ]);
  });

  it('skips phone numbers, links and WhatsApp copy headers', () => {
    const text = '[19/10/26, 10:15 am] Ramesh Kumar: Samosa 20\nCall 98765 43210 to order\nwww.example.com\nOrder on +91-98765-43210';
    expect(brief(parseMenuText(text))).toEqual([{ category: '', name: 'Samosa', prices: [20], diet: 'veg', flag: null }]);
  });

  it('asks when a line with commas may hold more than one dish', () => {
    const ask = 'This line may hold more than one dish. Check it.';
    expect(one('Lassi sweet, salted 60, Chai 20').flag).toBe(ask);
    expect(one('Samosa 20 | Lassi sweet | salted 60').flag).toBe(ask);
    for (const text of ['Lassi sweet, salted 60', 'Gulab jamun, 2 pieces 60', 'Chicken biryani half 180, full 320', '1 | Samosa | 20', 'Paneer tikka | spicy | 200', 'Samosa 20, Kachori 25']) expect(one(text).flag, text).toBeNull();
  });

  it('reads Hindi names, veg marks and capital letters', () => {
    expect(parseMenuText('Masala chai मसाला चाय 30')[0]).toMatchObject({ name: 'Masala chai', nameHi: 'मसाला चाय' });
    expect(parseMenuText('समोसा 20')[0]).toMatchObject({ name: 'समोसा', nameHi: '' });
    expect(one('Mushroom tikka (NV) 200').diet).toBe('nonveg');
    expect(one('🔴 Keema pav 120').diet).toBe('nonveg');
    expect(one('Eggless cake (veg) 90')).toMatchObject({ name: 'Eggless cake', diet: 'veg' });
    expect(one('Fish fry 240').diet).toBe('nonveg');
    expect(one('CHICKEN TIKKA MASALA 280').name).toBe('Chicken tikka masala');
  });

  it.each(['चिकन 65 ₹180', 'मटन करी 260', 'अंडा भुर्जी 60', 'अण्डा करी 90', 'मछली फ्राई 240', 'मुर्ग मुसल्लम 420', 'कीमा पाव 120', 'झींगा करी 340', 'Special thali चिकन 250'])('marks a dish with meat, fish or egg in its Hindi name as non-veg: %s', (text) => {
    expect(one(text).diet).toBe('nonveg');
  });

  it('leaves other Hindi dishes veg', () => {
    for (const text of ['पनीर टिक्का 220', 'आलू पराठा 60', 'एगलेस केक 90']) expect(one(text).diet, text).toBe('veg');
  });

  it('says which marks are only a guess', () => {
    const guessed = (text: string) => parseMenuText(text).filter((item) => item.dietGuessed).map((item) => item.name);
    expect(guessed('Shami kebab 320\nகோழி குழம்பு 220\nHouse special 90')).toEqual(['Shami kebab', 'கோழி குழம்பு', 'House special']);
    // A mark, or the word, on the line itself.
    expect(guessed('🟢 Kofta 180\nKofta (veg) 180\nVeg burger 90\nवेज पुलाव 120\nFish fry 240')).toEqual([]);
    // A column for it, except where its cell is empty.
    for (const head of ['Veg/Non-veg', 'Type']) expect(guessed(`Item,Price,${head}\nKofta,180,Veg\nTikka,220,Non-veg\nPulao,120,`), head).toEqual(['Pulao']);
    expect(parseMenuText('Item,Price,Type\nBrownie,120,Eggless\nBhurji,90,Egg').map((item) => item.diet)).toEqual(['veg', 'nonveg']);
  });

  it('keeps a Hindi word whole when it is typed with a joiner', () => {
    expect(one('गोश्\u200dत बिरयानी 320')).toMatchObject({ name: 'गोश्\u200dत बिरयानी', diet: 'nonveg' });
  });

  it('reads a Hindi name column, and keeps the name', () => {
    const [thali, tikka] = parseMenuText('Name,Name (Hindi),Price\nHouse special,मटन थाली,220\n,पनीर टिक्का,180');
    expect(thali).toMatchObject({ name: 'House special', nameHi: 'मटन थाली', diet: 'nonveg' });
    expect(tikka).toMatchObject({ name: 'पनीर टिक्का', nameHi: '', diet: 'veg' });
  });

  it('believes the sheet’s veg column over the name', () => {
    const marks = (text: string) => parseMenuText(text).map((item) => item.diet);
    expect(marks('Item,Price,Veg?\nHouse special,220,No\nChicken curry,180,Yes')).toEqual(['nonveg', 'veg']);
    expect(marks('Item,Price,वेज/नॉन वेज\nHouse special,220,N\nKofta,180,वेज')).toEqual(['nonveg', 'veg']);
    expect(marks('Item,Price,Type,Veg/Non-veg\nHouse special,220,Starter,N')).toEqual(['nonveg']);
    expect(marks('Item,Price,Egg\nMasala dosa,90,Yes\nIdli,40,No')).toEqual(['nonveg', 'veg']);
    expect(marks('Item,Price,Veg,Non-veg\nHouse special,220,,Yes\nKofta,180,Yes,')).toEqual(['nonveg', 'veg']);
    expect(marks('Item,Price,Veg?\nDal special,220,Nope\nDal fry,180,Non-vegeterian')).toEqual(['nonveg', 'nonveg']);
    // "Both" says something, but not which, so even a plain veg name is a guess.
    expect(parseMenuText('Item,Price,Veg/Non-veg\nPaneer tikka,220,Both\nDal fry,120,')).toMatchObject([{ diet: 'veg', dietGuessed: true }, { diet: 'veg' }]);
  });

  it('takes the mark from a heading that says it, unless the dish says otherwise', () => {
    const marks = (text: string) => parseMenuText(text).map((item) => `${item.name}: ${item.diet}${item.dietGuessed ? ', guessed' : ''}`);
    expect(marks('Non-veg starters\nTandoori platter 420\nVeg platter 300\n\nVeg starters\nHara bhara 180\nEgg roll 90')).toEqual(['Tandoori platter: nonveg', 'Veg platter: veg', 'Hara bhara: veg', 'Egg roll: nonveg']);
    expect(marks('CHICKEN\nChicken lollipop 220\nButter naan 30\n\nनॉन वेज\nटिक्का 250')).toEqual(['Chicken lollipop: nonveg', 'Butter naan: nonveg, guessed', 'टिक्का: nonveg']);
    expect(marks('🍗 House special 220\n🐟 Platter 300')).toEqual(['House special: nonveg, guessed', 'Platter: nonveg, guessed']);
    expect(marks('Item,Price,Category\nLollipop,220,Chicken\nPlatter,420,Non-veg starters')).toEqual(['Lollipop: nonveg, guessed', 'Platter: nonveg']);
    expect(marks('Veg / non-veg\nManchurian 180\n\nEgg and paneer rolls\nKathi roll 90')).toEqual(['Manchurian: veg, guessed', 'Kathi roll: veg, guessed']);
  });

  it.each(['Non veg', 'Non–veg', 'Non  Veg', 'Non veg rolls', '2. Non veg', 'Chicken rolls', 'Seafood', 'नॉन वेज', 'Nonn vej', 'Kosha specials', 'Samudri (8 pcs)', 'Samudri 2026 wale specials', 'Call 98765 43210', '-----'])('never lets "Veg" speak for the dishes after a line like “%s”', (line) => {
    const [first, ...others] = parseMenuText(`Veg\nPaneer roll 80\n${line}\nHouse roll 120\nKolkata roll 130`);
    const rest = others.filter((item) => item.prices.length > 0);
    for (const unplaced of others.filter((item) => item.prices.length === 0)) expect(unplaced.diet === 'nonveg' || unplaced.dietGuessed).toBe(true);
    expect(first).toMatchObject({ name: 'Paneer roll', diet: 'veg' });
    expect(rest).toHaveLength(2);
    for (const dish of rest) expect(dish.diet === 'nonveg' || dish.dietGuessed, dish.name).toBe(true);
  });

  it('ends "Veg" at a dish that isn’t, and at a row of a sheet it can’t place', () => {
    const silent = (text: string) => parseMenuText(text).filter((item) => item.diet === 'veg' && !item.dietGuessed && item.prices.length > 0).map((item) => item.name);
    expect(silent('Veg\nHouse roll 80\nChicken roll 120\nKolkata roll 130')).toEqual(['House roll']);
    expect(silent('Veg\nHouse roll 80\n\nTawa roll 90')).toEqual(['House roll', 'Tawa roll']);
    for (const row of ['Non–veg,', 'Samudri,', 'Samudri,Price', 'Samudri,-']) expect(silent(`Item,Price\nVeg,\nHouse roll,80\n${row}\nKolkata roll,130`), row).toEqual(['House roll']);
    expect(silent('Item,Note,Price\nVeg,,\nHouse roll,,80\n,Samudri,\nKolkata roll,,130')).toEqual(['House roll']);
  });

  it('never lets "Non veg" speak for sure after a heading it can’t place', () => {
    for (const line of ['Pure veg', 'Veg items', 'Veg momos', 'Kosha specials']) expect(parseMenuText(`Non veg\nChicken roll 120\n${line}\nHouse roll 80`).at(-1)?.dietGuessed, line).toBe(true);
  });

  it('reads isVeg, and lets the sheet’s other columns only cast doubt', () => {
    const marks = (text: string) => parseMenuText(text).map((item) => `${item.diet}${item.dietGuessed ? ', guessed' : ''}`);
    for (const head of ['isVeg', 'is_veg', 'IsVeg', 'isveg', 'Veg?', 'Veg']) expect(marks(`Item,Price,${head}\nMasala dosa,90,0\nHouse special,90,1\nDal fry,90,maybe`), head).toEqual(['nonveg', 'veg', 'veg, guessed']);
    expect(marks('Item,Price,Type\nMasala dosa,90,Eggetarian\nDal fry,90,Red\nDal tadka,90,Starters')).toEqual(['nonveg', 'veg, guessed', 'veg']);
    for (const [head, value] of [['Description', 'Slow cooked with mutton'], ['Ingredients', '"Rice, lentil, chicken"'], ['Contains', 'Egg'], ['Attribute', 'Non-veg']]) expect(marks(`Item,Price,${head}\nMasala dosa,90,${value}`), head).toEqual(['nonveg, guessed']);
    expect(marks('Item,Price,Description\nHouse special,90,Pure veg')).toEqual(['veg, guessed']);
  });

  it('flags prices it can’t read, a name it can’t find, long names and prices that look too high', () => {
    expect(one('Thali ₹1,50,000').flag).toMatch(/Check the price/);
    expect(one('Thali 180320').flag).toBe('Check the price “180320”.');
    expect(one('Half 120').flag).toBe('No dish name found. Type the name.');
    expect(one(`${'Very long dish name '.repeat(5)} 120`).flag).toMatch(/Shorten the name/);
    expect(one('Sea food platter 12000').flag).toBe('₹12000 looks high. Check the price.');
    expect(one('Biryani half 180 full').flag).toMatch(/size has no price/);
    expect(one('Biryani 180 half full').flag).toMatch(/size has no price/);
    expect(one('Tea Q 10 S 15 M 20 L 25').flag).toMatch(/More than 3 prices/);
  });
});

describe('spreadsheet rows', () => {
  it('maps a billing export’s columns and joins sizes listed on separate rows', () => {
    const csv = [
      '﻿Item Code,Item Name,Category,Variation,Price (₹),Veg/Non-veg',
      'S01,Masala Chai,Beverages,,30,Veg',
      'M01,Chicken Biryani,Main Course,Half,180,Non Veg',
      'M01,Chicken Biryani,Main Course,Full,320,Non Veg',
      'M02,"Paneer Tikka, Dry",Starters,,"1,200",Veg',
      'M03,Egg Bhurji,Main Course,,90,Egg',
      ',,,Full,,',
      'M04,Lemon soda,Beverages,,free,Veg',
    ].join('\r\n');
    expect(brief(parseMenuText(csv))).toEqual([
      { category: 'Beverages', name: 'Masala Chai', prices: [30], diet: 'veg', flag: null },
      { category: 'Main Course', name: 'Chicken Biryani', prices: ['Half 180', 'Full 320'], diet: 'nonveg', flag: null },
      { category: 'Starters', name: 'Paneer Tikka, Dry', prices: [1200], diet: 'veg', flag: null },
      { category: 'Main Course', name: 'Egg Bhurji', prices: [90], diet: 'nonveg', flag: null },
      { category: 'Beverages', name: 'Lemon soda', prices: [], diet: 'veg', flag: 'Check the price “free”.' },
    ]);
  });

  it('reads size columns and category rows from cells copied out of a spreadsheet', () => {
    const tsv = 'Dish\tHalf\tFull\nCURRIES\t\t\nDal tadka\t110\t190\nKadai chicken\t\t300\nRoti\t\t15\nRoti\t\t15';
    expect(brief(parseMenuText(tsv))).toEqual([
      { category: 'Curries', name: 'Dal tadka', prices: ['Half 110', 'Full 190'], diet: 'veg', flag: null },
      { category: 'Curries', name: 'Kadai chicken', prices: ['Full 300'], diet: 'nonveg', flag: null },
      { category: 'Curries', name: 'Roti', prices: ['Full 15'], diet: 'veg', flag: null },
      { category: 'Curries', name: 'Roti', prices: ['Full 15'], diet: 'veg', flag: 'Listed twice. Remove one, or name its sizes.' },
    ]);
  });

  it('reads rows without a header as lines', () => {
    expect(brief(readMenuRows([['Snacks'], ['Samosa', '', '20'], ['Masala chai', '30']]))).toEqual([
      { category: 'Snacks', name: 'Samosa', prices: [20], diet: 'veg', flag: null },
      { category: 'Snacks', name: 'Masala chai', prices: [30], diet: 'veg', flag: null },
    ]);
    expect(parseMenuText('Samosa,20\nChai,10').map((item) => item.name)).toEqual(['Samosa', 'Chai']);
  });

  it('flags a table row with a name but no price', () => {
    expect(brief(parseMenuText('Name,Category,Price\nSamosa,Snacks,'))[0].flag).toBe('No price found. Type the price.');
  });
});

describe('parseDelimited', () => {
  it('reads quotes, doubled quotes, line breaks inside quotes and Windows line ends', () => {
    expect(parseDelimited('a,"b, c","say ""hi"""\r\n"two\nlines",7" pizza,\n', ',')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['two\nlines', '7" pizza', ''],
    ]);
    expect(parseDelimited('x\ty', '\t')).toEqual([['x', 'y']]);
  });
});

describe('toItemInput', () => {
  it('turns every cleanly read dish into a valid menu item', () => {
    const items = parseMenuText('Snacks\nSamosa 20\nChicken biryani half 180 full 320\nMasala chai मसाला चाय 30\nPizza S 199 M 299 L 399');
    for (const item of items) {
      const result = toItemInput(item);
      expect(result).toHaveProperty('input');
      if ('input' in result) expect(itemInputSchema.safeParse(result.input).success).toBe(true);
    }
  });

  it('says what to fix when a dish isn’t ready', () => {
    expect(toItemInput({ name: 'Samosa', nameHi: '', prices: [], diet: 'veg' })).toEqual({ error: 'Enter a price in rupees.' });
    expect(toItemInput({ name: 'Biryani', nameHi: '', prices: [{ label: '', paise: 100 }, { label: '', paise: 200 }], diet: 'veg' })).toEqual({ error: 'Name each size, like “Half” and “Full”.' });
  });
});

describe('numbers and headings the reader must not guess (QA, MT-18)', () => {
  it('keeps a number that may belong to the name, and asks, instead of calling two prices Half and Full', () => {
    expect(one('Chicken 65 220')).toEqual({ category: '', name: 'Chicken 65', prices: [220], diet: 'nonveg', flag: null });
    for (const name of ['Paneer 65', 'Gobi 65', 'Gobhi 65', 'Mushroom 65', 'Baby corn 65', 'Veg 65']) expect(one(`${name} 180`), name).toMatchObject({ name, prices: [180], flag: null });
    // 65 may be a price elsewhere, and only 65 is a dish's name.
    for (const name of ['Masala chai 65', 'Chicken 90']) expect(one(`${name} 120`), name).toMatchObject({ flag: expect.stringMatching(/“\d+” part of the name/) });
    // With a slash between them, two bare prices are still sizes to check.
    expect(one('Chicken curry 180/320')).toMatchObject({ name: 'Chicken curry', prices: ['Half 180', 'Full 320'], flag: expect.stringMatching(/Half and Full/) });
  });

  it('keeps 65 in the name when it is the only number, and asks for the price', () => {
    for (const name of ['Chicken 65', 'Gobi 65', 'Chicken 65 (6 pcs)', 'चिकन 65']) expect(one(name), name).toMatchObject({ name, prices: [], flag: 'We read 65 as part of the name. Type the price.' });
    expect(one('Chicken-65')).toMatchObject({ name: 'Chicken 65', prices: [] });
    expect(brief(parseMenuText('Chicken 65, Naan 20')).map(({ name, prices }) => [name, prices])).toEqual([['Chicken 65', []], ['Naan', [20]]]);
    expect(one('Chicken 65 चिकन 65')).toMatchObject({ name: 'Chicken 65', prices: [] });
    // With more in the name, 65 is what the dish costs, unless a price follows it.
    for (const name of ['Butter chicken', 'Sweet corn', 'Masala egg']) {
      expect(one(`${name} 65`), name).toMatchObject({ name, prices: [65], flag: null });
      expect(one(`${name} 65 180`), name).toMatchObject({ name: `${name} 65`, prices: [180], flag: null });
    }
    expect(one('Butter chicken 65 (6 pcs) 240')).toMatchObject({ name: 'Butter chicken 65 (6 pcs)', prices: [240], flag: null });
    // A ₹, a dash or a cell of its own says it is the price.
    for (const text of ['Chicken ₹65', 'Chicken 65/-', 'Chicken - 65', 'Chicken: 65', 'Chicken..... 65', 'Chicken,65', 'Chicken\t65']) expect(one(text), text).toMatchObject({ name: 'Chicken', prices: [65], flag: null });
    expect(one('Masala chai 65')).toMatchObject({ name: 'Masala chai', prices: [65], flag: null });
  });

  it('reads a pack size after Chicken 65 with the price that follows it', () => {
    expect(one('Chicken 65 (6 pcs) 240')).toMatchObject({ name: 'Chicken 65 (6 pcs)', prices: [240], flag: null });
    expect(one('Chicken 65 6 pieces 240')).toMatchObject({ name: 'Chicken 65 6 pieces', prices: [240], flag: null });
    expect(one('Chicken 65 240 (6 pcs)')).toMatchObject({ name: 'Chicken 65 (6 pcs)', prices: [240], flag: null });
  });

  it('asks when a number that looks like a price is left inside the name', () => {
    for (const text of ['Roti 12 butter roti 15', 'Tea 5 coffee 10', 'Momos 8 pcs steamed 80 fried 100', 'Coffee small 40 big 60', 'Biryani half 180 full 320 family 500', 'Veg biryani 120 serves 2']) expect(one(text).flag, text).toBe('This line may hold more than one dish. Check it.');
    for (const text of ['Biryani half 180 full 320', 'Momos 8 pcs steamed 80', 'Chicken 65 biryani 220', 'Pizza 8 inch cheese 250', 'Combo 1 burger fries 150', 'Family thali 4 roti 2 sabzi 300', 'Idli 10 nos 40', '12 idli sambar 80', 'Maggi 2 minute 30']) expect(one(text).flag, text).toBeNull();
  });

  it('keeps an unpriced last line made only of section words, flagged, instead of dropping it', () => {
    const items = brief(parseMenuText('Thali\nVeg thali 120\nSpecial thali'));
    expect(items).toEqual([
      { category: 'Thali', name: 'Veg thali', prices: [120], diet: 'veg', flag: null },
      { category: 'Thali', name: 'Special thali', prices: [], diet: 'veg', flag: 'No price found. Type the price.' },
    ]);
    // Section words with dishes under them are still a heading.
    expect(brief(parseMenuText('Samosa 20\nSpecial thali\nVeg thali 120')).map((item) => [item.category, item.name])).toEqual([
      ['', 'Samosa'],
      ['Special thali', 'Veg thali'],
    ]);
  });
});
