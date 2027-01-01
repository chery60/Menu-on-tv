import { describe, expect, it } from 'vitest';
import { cellDiet, headingAfter, headingDiet, readDiet, withDetails, wordDiet } from './diet';

const list = (text: string): string[] => text.split('|').map((word) => word.trim());

describe('the veg or non-veg mark a dish is read with', () => {
  it.each(
    list(
      'Chiken curry|Chickan korma|Chikken roll|Murgi curry|Murga masala|Muton curry|Matton biryani|Matan sukka|Ghosht korma|Qeema matar|Nihari|Haleem|Paya soup|Bheja fry|Kaleji fry|Jhinga masala|Machhli curry|Maach bhaja|Pomfret fry|Surmai fry|Bangda fry|Rawas curry|Hilsa fry|Rohu curry|Bombil fry|Bombay duck|Kekda curry|Squid rings|Calamari|Basa fillet|Tangdi kebab|Laal maas|Kosha mangsho|Kombdi vada|Omelet|Omlet|Ande ki bhurji|Baida roti|ChickenRoll|Chicken65|Meatball pasta|Oyster fry|Non vegetarian thali|Non veg keema|Chicken paneer keema|Chicken roll, egg free|Veg omelette|' +
        'चीकन टिक्का|चिकेन रोल|चिकनकरी|मुर्ग़ मुसल्लम|मट्टन करी|मटण सुक्का|ग़ोश्त|गोश्\u200dत|क़ीमा मटर|मच्छी फ्राई|फ़िश करी|झिंगा फ्राई|प्रॉन्स कोलीवाड़ा|पोमफ्रेट|पापलेट फ्राई|सुरमई फ्राई|केकड़ा करी|टंगड़ी कबाब|निहारी|हलीम|पाया सूप|कलेजी फ्राई|भेजा फ्राई|बीफ|पोर्क|सलामी|लाल मांस|मीट करी|ओमलेट|ऑम्लेट पाव|अन्डा करी|अण्डा करी|नॉन-वेज मोमोज|मांसाहारी थाली|कोंबडी वडा',
    ),
  )('knows meat, fish or egg, however it is spelled: %s', (name) => expect(wordDiet(name)).toBe('nonveg'));

  it.each(list('Veggie burger|Mock chicken|Vegetarian chicken|Veg keema pav|Veg seekh kebab|Mix veg|Veg hakka noodles|वेज कीमा|शाकाहारी थाली'))('takes "veg" at its word when it knows the other words: %s', (name) => expect(wordDiet(name)).toBe('veg'));

  it.each(list('Egg-less pastry|Eggless omelette|Egg less brownie|Egg free cake|Cake (no egg)|Eggless chocolate cake|Soya keema|Paneer keema|बिना अंडे का केक|एग-लेस केक|सोया कीमा'))('knows a name that clears the egg or meat and leaves nothing unknown: %s', (name) => expect(readDiet(null, name, null)).toEqual({ diet: 'veg' }));

  it.each(list('Eggless chorizo pizza|Eggless hot dog|No egg nethili fry|Without egg chorizo burger|Eggless wings|Fishless fry|Chicken-less spicy|Veg or nethili momos|Veg or chorizo pizza|Veg - nethili fry|Veg – nethili fry|Veg chorizo pizza|Veg bratwurst|Kebab aloo|Chicken-less spicy dal'))('doesn’t let "veg" or "eggless" speak for a word it doesn’t know: %s', (name) => expect(readDiet(null, name, null)).toEqual({ diet: 'veg', dietGuessed: true }));

  it('reads every dash, space or none the same', () => {
    for (const gap of ['-', '–', '—', '‑', '−', ' ', ' - ', '\u00a0', '']) {
      expect(wordDiet(`House special non${gap}veg`), gap).toBe('nonveg');
      expect(headingDiet(`Non${gap}veg starters`), gap).toEqual({ diet: 'nonveg' });
      expect(cellDiet(`Non${gap}veg`, 'diet'), gap).toBe('nonveg');
    }
  });

  it('lets "Veg" speak only while it understands the lines under it', () => {
    const veg = headingDiet('Veg');
    expect(headingAfter(veg, 'Paneer roll 80', true)).toEqual({ diet: 'veg' });
    expect(headingAfter(veg, 'Kosha specials', false)).toBeNull();
    expect(headingAfter(veg, 'Chicken roll 120', true)).toBeNull();
    expect(headingAfter(veg, 'Chicken rolls', false)).toEqual({ diet: 'nonveg', dietGuessed: true });
  });

  it('makes "Non-veg" a guess after a line it can’t place, and ends it at one that says veg', () => {
    const nonveg = headingDiet('Non-veg');
    expect(headingAfter(nonveg, 'Chicken roll 120', true)).toEqual({ diet: 'nonveg' });
    expect(headingAfter(nonveg, 'Kosha specials', false)).toEqual({ diet: 'nonveg', dietGuessed: true });
    for (const line of ['Pure veg', 'Veg items', 'Veg momos']) expect(headingAfter(nonveg, line, false), line).toBeNull();
  });

  it('doesn’t read the "n" of "cheese n veg" as non-veg', () => {
    for (const name of ['Cheese n veg sandwich', 'Rice n veggies']) expect(readDiet(null, name, null).diet, name).toBe('veg');
    for (const name of ['N.Veg roll', 'N-veg roll', 'Nveg roll', 'N. Veg roll']) expect(wordDiet(name), name).toBe('nonveg');
  });

  it('knows "dum" as a way of cooking, which says nothing of what is in the pot', () => {
    for (const name of ['Veg dum biryani', 'Vegetable dum biryani', 'वेज दम बिरयानी', 'Paneer dum biryani']) expect(readDiet(null, name, null), name).toEqual({ diet: 'veg' });
    expect(readDiet(null, 'Chicken dum biryani', null)).toEqual({ diet: 'nonveg' });
    for (const name of ['Dum biryani', 'दम बिरयानी', 'Dum biryani with raita', 'Veg dum chorizo']) expect(readDiet(null, name, null), name).toEqual({ diet: 'veg', dietGuessed: true });
  });

  it('lets a description make a dish less certain, never veg', () => {
    expect(withDetails({ diet: 'veg' }, null, ['Slow cooked with mutton'])).toEqual({ diet: 'nonveg', dietGuessed: true });
    expect(withDetails({ diet: 'veg' }, 'veg', ['Rice, lentil, chicken'])).toEqual({ diet: 'veg', dietGuessed: true });
    expect(withDetails({ diet: 'veg', dietGuessed: true }, null, ['Pure veg'])).toEqual({ diet: 'veg', dietGuessed: true });
  });

  it.each(list('Chicken less spicy|Fish less oil|Egg less spicy|चिकन लेस स्पाइसी|Veg chickn roll|Mtn dal|Khima matar|Dal gosth|Aloo anday|Palak mans|Mushroom amlet|दाल गोस्त|चिकण कॉर्न सूप|N.V. Dal special|Dal special N/V|Dal special non-vegeterian|Dal, not veg|गैर शाकाहारी थाली'))('isn’t talked out of a meat word by "less", "veg" or a spelling: %s', (name) => expect(wordDiet(name)).toBe('nonveg'));

  it.each(list('Eggplant parmigiana|Gift hamper|Papaya shake|Oyster mushroom|Goat cheese salad|Murugan idli|Matar paneer|पपाया शेक|मीठा पान|एगप्लांट|चिकनी'))('leaves the rest for a heading or the owner to say: %s', (name) => expect(wordDiet(name)).toBeNull());

  it('takes a heading that says veg or non-veg at its word, and guesses from one that only names meat', () => {
    for (const text of ['Non veg starters', 'NON-VEG', 'Starters (NV)', '🔴 Kebabs', 'नॉन वेज']) expect(headingDiet(text), text).toEqual({ diet: 'nonveg' });
    for (const text of ['Veg starters', 'Pure veg', 'Veg main course', 'शाकाहारी']) expect(headingDiet(text), text).toEqual({ diet: 'veg' });
    for (const text of ['CHICKEN', 'Mutton and chicken', 'Egg items', 'चिकन', 'Seekh kebabs']) expect(headingDiet(text), text).toEqual({ diet: 'nonveg', dietGuessed: true });
    for (const text of ['Veg / non-veg', 'Veg and non veg starters', 'Egg and paneer rolls', 'Kebabs', 'Breads', 'Eggless cakes', 'Veg Tunday specials']) expect(headingDiet(text), text).toBeNull();
  });

  it.each(list('Seekh kebab|Sheekh kabab|Shami kebab|Shammi kabab|Galouti kebab|Galawti kabab|Kakori kebab|Reshmi kebab|Boti kebab|Rogan josh|सीख कबाब|शामी कबाब|गलौटी कबाब|काकोरी कबाब|रेशमी कबाब|बोटी कबाब|रोगन जोश'))('guesses non-veg for a dish that is usually meat: %s', (name) => {
    expect(readDiet(null, name, null)).toEqual({ diet: 'nonveg', dietGuessed: true });
    // The owner's own word comes first. A mark is surely meant for this dish; a heading may not be.
    expect(readDiet('veg', name, null)).toEqual({ diet: 'veg' });
    expect(readDiet(null, name, headingDiet('Veg starters'))).toEqual({ diet: 'veg', dietGuessed: true });
    expect(readDiet(null, name, headingDiet('Non-veg starters'))).toEqual({ diet: 'nonveg' });
  });

  it.each(list('Seekh kebab with butter naan|Rogan josh with jeera rice|Shami kebab and dal combo|Galouti kebab, rumali roti|Shawarma with juice|Boti kebab masala dahi|Kalmi kebab with lassi|Seekh kebab roll + tea|Paneer tikka & seekh kebab|Veg pulao with seekh kebab|Shami kebab + veg raita|रोगन जोश और दाल|सीख कबाब और बटर नान लस्सी'))('doesn’t let a veg side clear a dish that is usually meat: %s', (name) => expect(readDiet(null, name, null)).toEqual({ diet: 'nonveg', dietGuessed: true }));

  it.each(list('Paneer seekh kebab|Soya boti|Corn seekh kebab|Rajma galouti|Mushroom galouti with naan|Kathal shami kebab|पनीर सीख कबाब|सोया बोटी'))('guesses veg when such a dish says what it is made of: %s', (name) => expect(readDiet(null, name, null)).toEqual({ diet: 'veg', dietGuessed: true }));

  it.each(
    list(
      'Chorizo paneer|Prosciutto corn pizza|BBQ ribs with corn|Pepper steak with mushroom|Hot dog with mushroom|Corn dog|Dal with trotters|Bater masala dal|Shutki aloo|Aloo lollipop|Xacuti with lemon rice|Sorpotel and plain rice|Erachi dosa|Kari dosa|Bhuna tea|Nandu rasam|Kola urundai sambar|Ghee roast|Samosa|Khargosh curry|Tunday kebab paneer side|Chital muitha aloo|Veg rice with chorizo|Eggless cake with ribs|' +
        'Tikka with butter naan|Kebab, lassi|Curry and plain rice|Special with jeera rice|Tikka butter naan|Masala dal kebab|Fried rice|Coffee cake|Beetroot brownie|Soy garlic wings|Chaap|Dim sum|Jumbo combo with lassi|Half with masala chai|Biryani with dahi|Paneer கோழி|Dal with ముటన్|पनीर कोशा|House special',
    ),
  )('leaves a name with a word it doesn’t know, or nothing veg to go by, as a guess: %s', (name) => expect(readDiet(null, name, null)).toEqual({ diet: 'veg', dietGuessed: true }));

  it.each(list('Dimer dal|Dim bhaji|Dim bhurji'))('knows egg in Bengali: %s', (name) => expect(readDiet(null, name, null)).toEqual({ diet: 'nonveg' }));

  it.each(list('Paneer tikka|Paneer butter masala (half)|Hara bhara kebab|Masala dosa|Dal makhani|Dal tadka|Aloo paratha|Aloo gobi|Chole bhature|Kadai paneer|Gobi 65|Mushroom masala|Masala chai|Special chai|Kesar lassi|Filter coffee|Mango shake|Butter naan|Jeera rice|Gulab jamun (2 pcs)|Dal fry with jeera rice|Aloo paratha + lassi|Veg pulao with raita|Podi idli|Onion uttapam|Malai kofta|Badam milk|Fresh lime soda|Dahi papdi chaat|Rasmalai|Paneer dosa|फ़िल्टर कॉफ़ी|वड़ा पाव|पनीर टिक्का|मसाला चाय|आलू पराठा|छोले भटूरे|दाल मखनी|बटर नान|Paneer tikka पनीर टिक्का'))('knows a dish when every word of it is plain veg food: %s', (name) => {
    expect(readDiet(null, name, null)).toEqual({ diet: 'veg' });
  });

  it('lets a heading that names meat, or says non-veg, speak before plain veg food', () => {
    expect(readDiet(null, 'Butter naan', headingDiet('CHICKEN'))).toEqual({ diet: 'nonveg', dietGuessed: true });
    expect(readDiet(null, 'Paneer tikka', headingDiet('Non-veg starters'))).toEqual({ diet: 'nonveg' });
  });

  it('is sure of a veg or meat word, and of nothing else', () => {
    expect(readDiet(null, 'Veg seekh kebab', headingDiet('CHICKEN'))).toEqual({ diet: 'veg' });
    expect(readDiet(null, 'Chicken paneer seekh', null)).toEqual({ diet: 'nonveg' });
    for (const name of ['Dal gosht', 'Aloo keema', 'Paneer chicken roll', 'Anda chole', 'दाल गोश्त', 'Veg rice, egg curry']) expect(readDiet(null, name, null), name).toEqual({ diet: 'nonveg' });
  });

  it('reads the sheet’s own column by what its heading asks', () => {
    for (const head of ['veg non veg', 'diet', 'type', 'वेज नॉन वेज']) {
      for (const value of ['N', 'N/V', 'nv', 'Non-veg', 'Egg', 'नॉन वेज', 'मांसाहारी', '🔴']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('nonveg');
      for (const value of ['V', 'Veg', 'Pure veg', 'Vegetarian', 'Jain', 'वेज', 'शाकाहारी', '🟢']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('veg');
      for (const value of ['', 'Main course', 'Yes', 'Both', 'Veg/Non-veg', 'Veg chorizo', 'Eggless']) expect(cellDiet(value, head), `${head}: ${value}`).toBeNull();
    }
    for (const head of ['veg', 'is veg', 'pure veg', 'veg or not']) {
      for (const value of ['No', 'N', 'FALSE', '0', 'Non-veg']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('nonveg');
      for (const value of ['Yes', 'Y', 'TRUE', '1', 'Veg']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('veg');
    }
    expect([cellDiet('Yes', 'non veg'), cellDiet('No', 'non veg')]).toEqual(['nonveg', 'veg']);
  });
});
