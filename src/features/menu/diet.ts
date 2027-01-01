import type { MenuItemData } from './schema';

/**
 * What a pasted menu or sheet says about a dish being veg or non-veg. Each answers null when nothing is said:
 * no list of words knows every dish or script, so the reader never takes silence for an answer.
 */

export type Diet = MenuItemData['diet'];

export interface DietReading {
  readonly diet: Diet;
  /** Nothing said so outright: no mark, no word we know, no "Veg" or "Non-veg" heading. The owner is asked to check it. */
  readonly dietGuessed?: boolean;
}

/** Whole words only, in any script: "ham" isn't in "hamper", nor "पाया" in "पपाया". A digit ends a word, as in "Chicken65". */
const word = (pattern: string): string => `(?<![\\p{L}\\p{M}])(?:${pattern})(?![\\p{L}\\p{M}])`;
const has = (words: string, text: string): boolean => new RegExp(words, 'iu').test(text);
const any = (pattern: string, flags = 'iu'): RegExp => new RegExp(word(pattern), flags);

const MEAT = [
  // Chicken, mutton and other meat, with the spellings menus use.
  'ch[ie]c?k+[aei]?n|chkn|ckn|chick(?!\\s+peas?)|murgh?[ai]?|kukk?ad|kombdi|kozhi|kodi|kori|mutt?[aeo]?n|mtn|matt?[ao]n|lamb|goat(?!\\s+cheese)|gh?osht?|gosth|(?:kh?|q)eema|kh?ima|minced?|nihari|haleem|halim|paya|nalli|raan|burra|bheja|kaleji|liver|maa?ns|maas|mangsh[oa]|beef|veal|pork|bacon|ham|salami|pepperoni|sausages?|turkey|duck|quails?|meat(?:\\s?balls?)?|tang[dr]i',
  // Fish and seafood.
  'fi?sh(?:es)?|mac+h+l?i|maach(?:h?er)?|mac+h+er|meen|chemmeen|prawa?ns?|prwans?|jh?(?:i|ee)nga|shrimps?|kolambi|crabs?|kek[dr]a|lobsters?|squids?|calamari|octopus|clams?|mussels?|oysters?(?!\\s+mushroom)|pomfrets?|paplet|surmai|banga?da|rawas|hilsa|ilish|rohu|katla|bombil|basa|tuna|salmon|sardines?|mackerel|anchov(?:y|ies)|sea\\s?food',
  // Egg.
  'eggs?(?:\\s?rolls?)?|egg[ei]tarian|and(?:aa?|ey?|ay)|baida|mutta|dim(?:er)?(?!\\s+sums?)|muttai|[oa]m+[ae]?l+[ae]t+e?s?',
].join('|');
/** As plain() writes them: no dots under letters, and one way to write a nasal. */
const MEAT_HINDI = [
  'च[िी]क्?क?[ेै]?[नण]|मुर्ग[ाीे]?|म(?:ट्)?ट[नण]|[गघ]ो[शस]्?त|[कख]ीमा|मांस|मीट|कोंबडी|निहारी|हलीम|पाया|कलेजी|भेजा|टंगडी|तंगडी|लैंब|बीफ|पोर्क|हैम|बेकन|सॉसेज|सलामी',
  'फ[िी]श|मछ्?ली|मच्छी|माछ(?:ेर)?|झ[िी]ंग[ाे]|कोलंबी|प्रॉ(?:न|ंस)|प[ोॉ](?:म|ं)फ्रेट|पापलेट|सुरमई|बांगडा|रावस|केकडा|टूना',
  'अंड[ाेी]|[एऐ]ग|[ऑआओ](?:म|ं)लेट',
].join('|');

const NONVEG_SAID = any('non?[\\s.-]*veg\\p{L}*|not\\s+veg\\p{L}*|n(?:[.-]\\s*)?veg\\p{L}*|n\\s?[/.]?\\s?v|नॉन[\\s-]*वेज|गैर[\\s-]*शाकाहारी|मांसाहारी');
const NONVEG = any(`${MEAT}|${MEAT_HINDI}`);
/** "चिकनकरी" run together; "चिकनी" is another word. */
const JOINED = /(?<![\p{L}\p{M}])(?:चिकन|मटन)(?!\p{M})/u;
const VEG_WORD = word('veg(?:an|gies?|etables?|\\p{L}+rian)?|वेज|शाकाहारी');
const BAKED = '(?:cup|pan)?cakes?|pastr(?:y|ies)|brownies?|muffins?|cookies?|mayo(?:nnaise)?|puddings?|waffles?|केक|पेस्ट्री|ब्राउनी|कुकीज?';
/**
 * "Egg-less", "no egg", "fishless": it clears that word and no other, so "Eggless chorizo pizza" stays a guess.
 * "Less" after a space may be "less spicy", so it counts only before baking.
 */
const WITHOUT = any(`egg(?:-?|\\s+)less\\s+om+[ae]?l[ae]t+e?|egg\\s+(?:less|free)(?=\\s+(?:${BAKED}))|(?:${MEAT}|${MEAT_HINDI})-?(?:less|लेस)|एग्लेस|(?:egg|meat)-?free|(?:no|without)\\s+(?:eggs?|meat)|बिना\\s+(?:${MEAT_HINDI})(?:\\s+क[ाेी])?`, 'giu');
/** Veg food named after meat: "mock chicken", "veg keema", "soya keema". */
const MOCK = any(`(?:mock|vegan|vegetarian)\\s+(?:${MEAT})|veg\\s+kh?(?:ee|i)ma|वेज\\s+कीमा`, 'giu');
const MINCED_VEG = /(?<=(?:soya|paneer|mushroom)\s+)kh?(?:ee|i)ma(?!\p{L})|(?<=(?:सोया|पनीर)\s+)कीमा(?!\p{M})/giu;

/** Usually meat, though some kitchens make them without, and say what with. */
const OFTEN_MEAT = word('see?kh?|shee?kh?|shamm?i|gal(?:ou|au|aw|av)a?ti|kakori|reshmi|boti|kalmi|chapli|sha[wv]arma|rog(?:h)?an\\s+josh|सीख|शामी|गलौटी|गलावटी|काकोरी|रेशमी|बोटी|शवरमा|रोगन\\s+जोश');

/**
 * The words of plain veg food, to tell it from a name with a word we don't know. A word goes in only if no one cooks
 * meat under it: "kari dosa", "fried rice" and "chaap" can be meat, so those stay a guess.
 */
/** What a veg dish is made of. */
const MADE_OF = word('paneer|soya|tofu|hara\\s*bhara|rajma|chole|chana|corn(?!\\s+dogs?)|makk?ai|mushrooms?|aloo|kathal|jackfruit|gobi|matar|palak|bhindi|baingan|beetroot|su?bz|sabzi|पनीर|सोया|हरा\\s*भरा|राजमा|छोले|चना|कॉर्न|मक्का|मशरूम|आलू|कटहल|गोभी|मटर|पालक|भिंडी|बैंगन|सब्जी');
/** How it is cooked or served. Alone these could be meat: "Tikka", "Butter masala". */
const COOKED = word(
  'tikka|masala|dum|butter|makha?ni|fry|fried|curry|kadh?ai|karahi|korma|kofta|bhurji|rolls?|kathi|kebabs?|kababs?|tandoori|pakod[ai]|pakor[ai]|parathas?|naan|kulch[ae]|rotis?|bhatur[ae]|sandwich|toast|burger|dosas?|pav|rice|chawal|bharta|pulao|biryani|tikkis?|chaat|cutlets?|momos?|chill[iy]|manchurian|malai|achari|hariyali|shahi|lababdar|pasanda|handi|tawa|tadka|jeera|methi|saag|bhaji|cheese|capsicum|pepper|onion|tomato|garlic|stuffed|crispy|dry|gravy|special|ghee|punjabi|amritsari|kolhapuri|hyderabadi|k[aei]|टिक्का|मसाला|दम|बटर|मखनी|फ्राई|करी|कडाही|कोरमा|कोफ्ता|रोल|कबाब|तंदूरी|पकोड[ाे]|पराठा|नान|कुलच[ाे]|रोटी|भटूर[ाे]|टिक्की|चाट|चिल्ली|मलाई|शाही|बिरयानी|पुलाव|सैंडविच|स्पेशल|क[ाीे]',
);
/** Sides, drinks and sweets, whole. */
const SIDE = word(
  [
    // A longer name first: "curd rice" before "curd".
    '(?:(?:butter|plain|garlic|tandoori|rumali|missi|lach+a)\\s+)+(?:naan|roti|kulcha|paratha)|chapati|(?:jeera|plain|steamed|curd|lemon|sambar)\\s+rice',
    '(?:(?:chana|moong|toor)\\s+)?dal(?:\\s+(?:fry|tadka|makha?ni|palak))?|(?:(?:masala|plain|rava|ghee|butter|paper|set|onion|mysore|special)\\s+)+dosas?|(?:podi\\s+)?idlis?|(?:medu|curd|dahi|sambar)\\s+vada|vada\\s+pav|pav\\s+bhaji|(?:onion\\s+)?uttapam|pesarattu|adai|(?:mysore\\s+)?bonda|onion\\s+pakoda|poori(?:\\s+masala)?|upma|poha|pongal|bisi\\s+bele\\s+bath|dhokla|sambar|rasam|raita|papad|dahi(?!\\s+puri)|(?<!lemon\\s+)curd|(?:(?:french|peri\\s+peri)\\s+)?fries|misal\\s+pav|dum\\s+aloo|boondi\\s+raita|roasted\\s+papad|thepla|khandvi|sabudana\\s+khichdi|gajar\\s+ka\\s+halwa|kadhi(?:\\s+pakora)?|sarson\\s+ka\\s+saag|makki\\s+ki\\s+roti|(?:papdi|dahi\\s+papdi)\\s+chaat|(?:bhel|sev|pani|dahi)\\s+puri|malai\\s+kofta|bun\\s+maska',
    '(?:(?:masala|special|cutting)\\s+)*(?:lassi|chai|tea|coffee|cappuccino|latte|espresso|americano|juice|(?:milk)?shakes?|soda|sharbat|chaas|buttermilk|nimbu\\s+pani|rooh\\s+afza|milk)|(?:mineral\\s+)?water(?:\\s+bottle)?|kheer|payasam|kesari|ras\\s?malai|rasgulla|halwa|kulfi|gulab\\s+jamuns?|jalebi|barfi|lad+[ou]o?s?',
    'दाल(?:\\s+(?:फ्राई|तडका|मखनी))?|मसाला\\s+डोसा|इडली|पोहा|उपमा|वडा\\s+पाव|पाव\\s+भाजी|(?:दही\\s+)?पापडी\\s+चाट|(?:भेल|सेव|पानी)\\s+पूरी|बन\\s+मस्का|रायता|पापड|दही|(?:बटर|तंदूरी|रुमाली)\\s+(?:नान|रोटी)|जीरा\\s+(?:राइस|चावल)|(?:(?:मसाला|स्पेशल)\\s+)*(?:लस्सी|चाय|कॉफी|जूस|शेक|शरबत|छाछ|सोडा|दूध)|खीर|हलवा|कुल्फी|गुलाब\\s+जामुन|जलेबी|बर्फी|लड्डू',
  ].join('|'),
);
/** Sizes and flavours. */
const PLAIN_WORD = word('half|full|quarter|plate|pcs?|pieces?|small|medium|large|regular|mini|jumbo|ml|combo|rs|inr|per|only|jain|hot|cold|iced?|fresh|sweet|salted|filter|green|black|lemon|lime|ginger|adrak|elaichi|kesar|mango|banana|orange|strawberry|rose|badam|pista|gajar|papaya|chocolate|vanilla|हाफ|फुल|प्लेट|मीठी|केसर|अदरक|नींबू|कोल्ड|फिल्टर|इलायची|आम|बादाम');

/** Known to be harmless once the name says "veg". */
const WITH_VEG = word('mix(?:ed)?|pure|noodles|hakka|schezwan|chow\\s?mein|spring|clear|manchow|sour|soup|pizza|pasta|thali|platter|salad|frankie|wrap|puff|patt(?:y|ies)|kurma|jalfrezi|grilled|club|meals?|मिक्स|थाली|मोमोज|नूडल्स|सूप');
/** What a heading or a cell may say beside "veg". */
const HEADING = word('starters?|appeti[sz]ers?|snacks?|mains?|course|grav(?:y|ies)|curries|dish(?:es)?|items?|specials?|section|menu|food|type|biryanis|breads?|soups|salads|sandwiches|burgers|pizzas|desserts?|beverages?|drinks?|combos|breakfast|lunch|dinner|indian|chinese|south|north|our|स्टार्टर');
/** "Kebab aloo" is two things; "aloo kebab" is one. */
const DISH_BEFORE = new RegExp(`${word('kebabs?|kababs?|tikka|rolls?|curry|korma|biryani|burger|sandwich|momos?|cutlets?')}(?=[^ऀ-ॿ]*(?=[a-z])${MADE_OF})`, 'iu');

/** The dishes of a name, as in "Seekh kebab with butter naan". Each has to speak for itself. */
const TOGETHER = new RegExp(`[&/,+|;:]|\\s-+\\s|${word('with|and|or|plus|aur|ya|और|या|के\\s+साथ')}`, 'iu');
const partsOf = (name: string): readonly string[] => plain(name).split(TOGETHER).filter((part) => /\p{L}/u.test(part));

/** One way to write what menus write in many: "क़ीमा" and "कीमा", "अण्डा" and "अंडा", every dash, "ChickenRoll" and "Chicken Roll". */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u093c\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/(?<!\p{L})(non?|नॉन|गैर)\s*-\s*(?=veg|वेज|शाकाहारी)/giu, '$1-')
    .replace(/ँ|[नणम]्(?=[क-ह])/g, 'ं')
    .replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ')
    .replaceAll('_', ' ');
}

const namesMeat = (text: string): boolean => {
  const left = plain(text).replace(MOCK, 'veg').replace(MINCED_VEG, '').replace(WITHOUT, ' ');
  return NONVEG_SAID.test(left) || NONVEG.test(left) || JOINED.test(left);
};

/**
 * Whether a part of a name is veg because it says so, or because it is plain veg food. Either way only when every word
 * is one we know to be harmless, so an unknown meat never passes, whatever its language.
 */
function knownVeg(part: string, besides = ''): 'said' | 'plain' | null {
  const named = part.replace(MOCK, 'veg').replace(MINCED_VEG, '');
  const left = named.replace(WITHOUT, ' ');
  const says = has(VEG_WORD, left);
  const made = has(MADE_OF, left);
  const noEgg = left !== named;
  if (!says && !made && !noEgg && !has(SIDE, left)) return null;
  if (!says && DISH_BEFORE.test(left)) return null;
  const known = [SIDE, PLAIN_WORD, ...(says || made ? [MADE_OF, COOKED] : []), ...(says ? [VEG_WORD, WITH_VEG, OFTEN_MEAT] : []), ...(says || noEgg ? [word(BAKED)] : []), ...(besides ? [besides] : [])];
  if (/\p{L}/u.test(left.replace(new RegExp(known.join('|'), 'giu'), ' '))) return null;
  return says ? 'said' : 'plain';
}

/** What the words of a name say. */
export function wordDiet(text: string, besides = ''): Diet | null {
  if (namesMeat(text)) return 'nonveg';
  const parts = partsOf(text);
  return parts.length > 0 && parts.every((part) => knownVeg(part, besides) === 'said') ? 'veg' : null;
}

/** A mark written on the line: a coloured dot, "(NV)" or "(veg)". */
export function writtenMark(text: string): Diet | null {
  if (/🔴|🟥|🟤|🔺|\(\s*(?:nv|non[\s-]*veg)\s*\)/iu.test(plain(text))) return 'nonveg';
  if (/🟢|🟩|\(\s*(?:v|veg)\s*\)/iu.test(text)) return 'veg';
  return null;
}

/** Only what it is made of excuses a kebab, not the dal or naan beside it. */
const isOftenMeat = (text: string): boolean => partsOf(text).some((part) => has(OFTEN_MEAT, part) && !has(MADE_OF, part) && !has(VEG_WORD, part));

/** A picture of meat or fish beside a dish or heading is a hint, not a mark. */
export const picturedDiet = (text: string): DietReading | null => (/🍗|🍖|🥩|🥓|🐟|🐠|🐔|🍤|🦐|🦀|🦞|🦑|🥚/u.test(text) ? { diet: 'nonveg', dietGuessed: true } : null);

/**
 * What a heading says of the dishes under it. "Non-veg starters" is the owner's word; "CHICKEN" is a guess, as a
 * naan may stand under it too. "Veg / non-veg", "Egg and paneer" and a heading with a word we don't know say nothing.
 */
export function headingDiet(heading: string): DietReading | null {
  const mark = writtenMark(heading);
  if (mark) return { diet: mark };
  if (wordDiet(heading, HEADING) === 'veg') return { diet: 'veg' };
  if (partsOf(heading).some((part) => !namesMeat(part) && knownVeg(part, HEADING))) return null;
  if (NONVEG_SAID.test(plain(heading))) return { diet: 'nonveg' };
  return namesMeat(heading) || isOftenMeat(heading) ? { diet: 'nonveg', dietGuessed: true } : picturedDiet(heading);
}

/**
 * What the heading still says after another line. A heading speaks for sure only while every line under it is
 * understood: a line with no price that we can't place may be a heading we don't know. So that ends "Veg", as does a
 * dish that isn't veg, and it makes "Non-veg" a guess.
 */
export function headingAfter(heading: DietReading | null, line: string, placed: boolean): DietReading | null {
  const meat = namesMeat(line);
  if (!placed && meat) return headingDiet(line);
  if (heading?.diet === 'veg') return placed && !meat ? heading : null;
  if (placed || !heading) return heading;
  return has(VEG_WORD, plain(line)) ? null : { diet: 'nonveg', dietGuessed: true };
}

/**
 * A dish's mark: what is said first, then what is likely. No list knows every dish, so the rest is a guess.
 * A wrong non-veg mark loses a sale; a wrong veg mark feeds someone meat. So a doubt about meat goes to non-veg.
 */
export function readDiet(marked: Diet | null, name: string, heading: DietReading | null): DietReading {
  const said = marked ?? wordDiet(name);
  if (said) return { diet: said };
  if (heading?.diet === 'veg' && isOftenMeat(name)) return { diet: 'veg', dietGuessed: true };
  if (heading) return heading;
  if (isOftenMeat(name)) return { diet: 'nonveg', dietGuessed: true };
  const parts = partsOf(name);
  return parts.length > 0 && parts.every((part) => knownVeg(part)) ? { diet: 'veg' } : { diet: 'veg', dietGuessed: true };
}

/** A description or a list of ingredients can only make a dish less certain, or non-veg. It never makes one veg. */
export function withDetails(reading: DietReading, marked: Diet | null, details: readonly string[]): DietReading {
  if (reading.diet === 'nonveg' || !details.some(namesMeat)) return reading;
  return { diet: marked ?? 'nonveg', dietGuessed: true };
}

const YES = /^(?:yes|y|true|1|✓|✔️?|✅|हां)$/iu;
const NO = /^(?:no?|nope|false|0|x|✗|✘|❌|नहीं)$/iu;

/** A cell of a veg, non-veg or egg column. "No" under "Veg" is non-veg, but under "Non-veg" it is veg. */
export function cellDiet(cell: string, head: string): Diet | null {
  const text = plain(cell).trim();
  const asked = plain(head);
  const asksNonveg = NONVEG_SAID.test(asked);
  const asksVeg = has(VEG_WORD, asked.replace(NONVEG_SAID, ' '));
  const asksEgg = !asksNonveg && !asksVeg && namesMeat(asked);
  if (YES.test(text) && asksNonveg !== asksVeg) return asksVeg ? 'veg' : 'nonveg';
  if (NO.test(text) && asksNonveg !== asksVeg) return asksVeg ? 'nonveg' : 'veg';
  // No egg in it says nothing of meat.
  if (asksEgg) return YES.test(text) ? 'nonveg' : null;
  if (/^(?:n|non)$/i.test(text)) return 'nonveg';
  if (/^(?:v|jain)$/i.test(text)) return 'veg';
  const both = NONVEG_SAID.test(text) && has(VEG_WORD, text.replace(NONVEG_SAID, ' '));
  return both ? null : (writtenMark(text) ?? wordDiet(text, HEADING));
}
