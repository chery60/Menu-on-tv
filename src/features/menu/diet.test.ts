import { describe, expect, it } from 'vitest';
import { cellDiet, headingDiet, wordDiet } from './diet';

const list = (text: string): string[] => text.split('|').map((word) => word.trim());

describe('the veg or non-veg mark a dish is read with', () => {
  it.each(
    list(
      'Chiken curry|Chickan korma|Chikken roll|Murgi curry|Murga masala|Muton curry|Matton biryani|Matan sukka|Ghosht korma|Qeema matar|Nihari|Haleem|Paya soup|Bheja fry|Kaleji fry|Jhinga masala|Machhli curry|Maach bhaja|Pomfret fry|Surmai fry|Bangda fry|Rawas curry|Hilsa fry|Rohu curry|Bombil fry|Bombay duck|Kekda curry|Squid rings|Calamari|Basa fillet|Tangdi kebab|Laal maas|Kosha mangsho|Kombdi vada|Omelet|Omlet|Ande ki bhurji|Baida roti|ChickenRoll|Chicken65|Meatball pasta|Oyster fry|Non vegetarian thali|Non veg keema|Chicken paneer keema|Chicken roll, egg free|Veg omelette|' +
        'चीकन टिक्का|चिकेन रोल|चिकनकरी|मुर्ग़ मुसल्लम|मट्टन करी|मटण सुक्का|ग़ोश्त|गोश्\u200dत|क़ीमा मटर|मच्छी फ्राई|फ़िश करी|झिंगा फ्राई|प्रॉन्स कोलीवाड़ा|पोमफ्रेट|पापलेट फ्राई|सुरमई फ्राई|केकड़ा करी|टंगड़ी कबाब|निहारी|हलीम|पाया सूप|कलेजी फ्राई|भेजा फ्राई|बीफ|पोर्क|सलामी|लाल मांस|मीट करी|ओमलेट|ऑम्लेट पाव|अन्डा करी|अण्डा करी|नॉन-वेज मोमोज|मांसाहारी थाली|कोंबडी वडा',
    ),
  )('knows meat, fish or egg, however it is spelled: %s', (name) => expect(wordDiet(name)).toBe('nonveg'));

  it.each(list('Egg-less pastry|Eggless omelette|Egg less brownie|Egg free cake|Cake (no egg)|Fishless fry|Soya keema|Paneer keema|Veg keema pav|Mock chicken|Vegetarian chicken|Veggie burger|बिना अंडे का केक|एग-लेस केक|सोया कीमा|वेज कीमा|शाकाहारी थाली'))('knows when a name says there is none: %s', (name) => expect(wordDiet(name)).toBe('veg'));

  it.each(list('Eggplant parmigiana|Gift hamper|Papaya shake|Oyster mushroom|Goat cheese salad|Murugan idli|Matar paneer|Shami kebab|पपाया शेक|मीठा पान|एगप्लांट|चिकनी'))('leaves the rest for a heading or the owner to say: %s', (name) => expect(wordDiet(name)).toBeNull());

  it('reads a heading for the dishes under it, unless it names both', () => {
    for (const text of ['Non veg starters', 'NON-VEG', 'Mutton and chicken', 'Starters (NV)', '🔴 Kebabs', 'नॉन वेज']) expect(headingDiet(text), text).toBe('nonveg');
    expect(headingDiet('Veg starters')).toBe('veg');
    for (const text of ['Veg / non-veg', 'Veg and non veg starters', 'Egg and paneer rolls', 'Kebabs']) expect(headingDiet(text), text).toBeNull();
  });

  it('reads the sheet’s own column by what its heading asks', () => {
    for (const head of ['veg non veg', 'diet', 'type', 'वेज नॉन वेज']) {
      for (const value of ['N', 'N/V', 'nv', 'Non-veg', 'Egg', 'नॉन वेज', 'मांसाहारी', '🔴']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('nonveg');
      for (const value of ['V', 'Veg', 'Pure veg', 'Eggless', 'Jain', 'वेज', 'शाकाहारी', '🟢']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('veg');
      for (const value of ['', 'Main course', 'Yes']) expect(cellDiet(value, head), `${head}: ${value}`).toBeNull();
    }
    for (const head of ['veg', 'is veg']) {
      for (const value of ['No', 'N', 'FALSE', '0', 'Non-veg']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('nonveg');
      for (const value of ['Yes', 'Y', 'TRUE', '1', 'Veg']) expect(cellDiet(value, head), `${head}: ${value}`).toBe('veg');
    }
    expect([cellDiet('Yes', 'non veg'), cellDiet('No', 'non veg')]).toEqual(['nonveg', 'veg']);
  });
});
