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
  'eggs?(?:\\s?rolls?)?|and(?:aa?|ey?|ay)|baida|mutta|dim(?:er)?(?!\\s+sums?)|muttai|[oa]m+[ae]?l+[ae]t+e?s?',
].join('|');
/** As plain() writes them: no dots under letters, and one way to write a nasal. */
const MEAT_HINDI = [
  'च[िी]क्?क?[ेै]?[नण]|मुर्ग[ाीे]?|म(?:ट्)?ट[नण]|[गघ]ो[शस]्?त|[कख]ीमा|मांस|मीट|कोंबडी|निहारी|हलीम|पाया|कलेजी|भेजा|टंगडी|तंगडी|लैंब|बीफ|पोर्क|हैम|बेकन|सॉसेज|सलामी',
  'फ[िी]श|मछ्?ली|मच्छी|माछ(?:ेर)?|झ[िी]ंग[ाे]|कोलंबी|प्रॉ(?:न|ंस)|प[ोॉ](?:म|ं)फ्रेट|पापलेट|सुरमई|बांगडा|रावस|केकडा|टूना',
  'अंड[ाेी]|[एऐ]ग|[ऑआओ](?:म|ं)लेट',
].join('|');

const NONVEG_SAID = any('non[\\s.-]*veg\\p{L}*|not\\s+veg\\p{L}*|nveg|n\\s?[/.]?\\s?v|नॉन[\\s-]*वेज|गैर[\\s-]*शाकाहारी|मांसाहारी');
const NONVEG = any(`${MEAT}|${MEAT_HINDI}`);
/** "चिकनकरी" run together; "चिकनी" is another word. */
const JOINED = /(?<![\p{L}\p{M}])(?:चिकन|मटन)(?!\p{M})/u;
const VEG = any('veg(?:an|gies?|etables?|\\p{L}+rian)?|eggless|वेज|शाकाहारी|एग्?लेस');
const BAKED = '(?:cup|pan)?cakes?|pastr(?:y|ies)|brownies?|muffins?|cookies?|mayo(?:nnaise)?|puddings?|waffles?';
/** Names that say the meat or egg isn't there. "Less" after a space may be "less spicy", so it counts only before baking: "egg-less", "fishless", "no egg", "soya keema", "mock chicken". */
const WITHOUT = any(
  `egg(?:-?|\\s+)less\\s+om+[ae]?l[ae]t+e?|egg\\s+(?:less|free)(?=\\s+(?:${BAKED}))|(?:${MEAT}|${MEAT_HINDI})-?(?:less|लेस)|(?:egg|meat)-?free|(?:no|without)\\s+(?:eggs?|meat)|बिना\\s+(?:${MEAT_HINDI})|(?:mock|vegan|vegetarian)\\s+(?:${MEAT})|(?:veg|soya|paneer|mushroom)\\s+kh?(?:ee|i)ma|(?:वेज|सोया|पनीर)\\s+कीमा`,
  'giu',
);

/** Usually meat, though some kitchens make them without, and say what with. */
const OFTEN_MEAT = any('see?kh?|shee?kh?|shamm?i|gal(?:ou|au|aw|av)a?ti|kakori|reshmi|boti|kalmi|chapli|sha[wv]arma|rog(?:h)?an\\s+josh|सीख|शामी|गलौटी|गलावटी|काकोरी|रेशमी|बोटी|शवरमा|रोगन\\s+जोश');

/**
 * The words of plain veg food, to tell it from a name with a word we don't know. A word goes in only if no one cooks
 * meat under it: "kari dosa", "fried rice" and "chaap" can be meat, so those stay a guess.
 */
/** What a veg dish is made of. */
const MADE_OF = word('paneer|soya|tofu|hara\\s*bhara|rajma|chole|chana|corn(?!\\s+dogs?)|makk?ai|mushrooms?|aloo|kathal|jackfruit|gobi|matar|palak|bhindi|baingan|beetroot|su?bz|sabzi|पनीर|सोया|हरा\\s*भरा|राजमा|छोले|चना|कॉर्न|मक्का|मशरूम|आलू|कटहल|गोभी|मटर|पालक|भिंडी|बैंगन|सब्जी');
/** How it is cooked or served. Alone these could be meat: "Tikka", "Butter masala". */
const COOKED = word(
  'tikka|masala|butter|makha?ni|fry|fried|curry|kadh?ai|karahi|korma|kofta|bhurji|rolls?|kathi|kebabs?|kababs?|tandoori|pakod[ai]|pakor[ai]|parathas?|naan|kulch[ae]|rotis?|bhatur[ae]|sandwich|toast|burger|dosas?|pav|rice|pulao|biryani|tikkis?|chaat|cutlets?|momos?|chill[iy]|manchurian|malai|achari|hariyali|shahi|lababdar|pasanda|handi|tawa|tadka|jeera|methi|saag|bhaji|cheese|capsicum|pepper|onion|tomato|garlic|stuffed|crispy|dry|gravy|special|ghee|punjabi|amritsari|kolhapuri|hyderabadi|k[aei]|टिक्का|मसाला|बटर|मखनी|फ्राई|करी|कडाही|कोरमा|कोफ्ता|रोल|कबाब|तंदूरी|पकोड[ाे]|पराठा|नान|कुलच[ाे]|रोटी|भटूर[ाे]|टिक्की|चाट|चिल्ली|मलाई|शाही|बिरयानी|पुलाव|सैंडविच|स्पेशल|क[ाीे]',
);
/** Sides, drinks and sweets, whole. */
const SIDE = word(
  [
    '(?:(?:chana|moong|toor)\\s+)?dal(?:\\s+(?:fry|tadka|makha?ni|palak))?|(?:(?:masala|plain|rava|ghee|butter|paper|set|onion|mysore|special)\\s+)+dosas?|(?:podi\\s+)?idlis?|(?:medu|curd|dahi|sambar)\\s+vada|vada\\s+pav|pav\\s+bhaji|(?:onion\\s+)?uttapam|pesarattu|adai|(?:mysore\\s+)?bonda|onion\\s+pakoda|poori(?:\\s+masala)?|upma|poha|pongal|bisi\\s+bele\\s+bath|dhokla|sambar|rasam|raita|papad|dahi|(?:papdi|dahi\\s+papdi)\\s+chaat|(?:bhel|sev|pani|dahi)\\s+puri|malai\\s+kofta|bun\\s+maska',
    '(?:(?:butter|plain|garlic|tandoori|rumali|missi|lach+a)\\s+)+(?:naan|roti|kulcha|paratha)|chapati|(?:jeera|plain|steamed|curd|lemon|sambar)\\s+rice',
    '(?:(?:masala|special)\\s+)*(?:lassi|chai|tea|coffee|juice|(?:milk)?shakes?|soda|sharbat|chaas|buttermilk|nimbu\\s+pani|rooh\\s+afza|milk)|(?:mineral\\s+)?water|kheer|payasam|kesari|ras\\s?malai|rasgulla|halwa|kulfi|gulab\\s+jamuns?|jalebi|barfi|lad+[ou]o?s?',
    'दाल(?:\\s+(?:फ्राई|तडका|मखनी))?|मसाला\\s+डोसा|इडली|पोहा|उपमा|वडा\\s+पाव|पाव\\s+भाजी|(?:दही\\s+)?पापडी\\s+चाट|(?:भेल|सेव|पानी)\\s+पूरी|बन\\s+मस्का|रायता|पापड|दही|(?:बटर|तंदूरी|रुमाली)\\s+(?:नान|रोटी)|जीरा\\s+(?:राइस|चावल)|(?:(?:मसाला|स्पेशल)\\s+)*(?:लस्सी|चाय|कॉफी|जूस|शेक|शरबत|छाछ|सोडा|दूध)|खीर|हलवा|कुल्फी|गुलाब\\s+जामुन|जलेबी|बर्फी|लड्डू',
  ].join('|'),
);
/** Sizes and flavours. */
const PLAIN_WORD = word('half|full|quarter|plate|pcs?|pieces?|small|medium|large|regular|mini|jumbo|ml|combo|hot|cold|iced?|fresh|sweet|salted|filter|green|black|lemon|lime|ginger|adrak|elaichi|kesar|mango|banana|orange|strawberry|rose|badam|pista|gajar|हाफ|फुल|प्लेट|मीठी|केसर|अदरक|नींबू|कोल्ड|फिल्टर|इलायची|आम|बादाम');

/** The dishes of a name, as in "Seekh kebab with butter naan". Each has to speak for itself. */
const TOGETHER = new RegExp(`[&/,+|;]|${word('with|and|plus|aur|और|के\\s+साथ')}`, 'iu');
const partsOf = (name: string): readonly string[] => plain(name).split(TOGETHER).filter((part) => /\p{L}/u.test(part));

/** One way to write what menus write in many: "क़ीमा" and "कीमा", "अण्डा" and "अंडा", "ChickenRoll" and "Chicken Roll". */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u093c\u200b-\u200d]/g, '')
    .replace(/ँ|[नणम]्(?=[क-ह])/g, 'ं')
    .replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ')
    .replaceAll('_', ' ');
}

/** What the words of a name say. */
export function wordDiet(text: string): Diet | null {
  const said = plain(text);
  if (NONVEG_SAID.test(said)) return 'nonveg';
  const left = said.replace(WITHOUT, ' ');
  if (NONVEG.test(left) || JOINED.test(left)) return 'nonveg';
  return left !== said || VEG.test(left) ? 'veg' : null;
}

/** A mark written on the line: a coloured dot, "(NV)" or "(veg)". */
export function writtenMark(text: string): Diet | null {
  if (/🔴|🟥|🟤|🔺|\(\s*(?:nv|non[\s-]?veg)\s*\)/iu.test(text)) return 'nonveg';
  if (/🟢|🟩|\(\s*(?:v|veg)\s*\)/iu.test(text)) return 'veg';
  return null;
}

/** It names veg food and every word is one we know to be harmless, so an unknown meat never passes, whatever its language. */
function isPlainVeg(part: string): boolean {
  const made = has(MADE_OF, part);
  if (!made && !has(SIDE, part)) return false;
  const known = new RegExp(made ? `${SIDE}|${MADE_OF}|${PLAIN_WORD}|${COOKED}` : `${SIDE}|${PLAIN_WORD}`, 'giu');
  return !/\p{L}/u.test(part.replace(known, ' '));
}

/** Only what it is made of excuses a kebab, not the dal or naan beside it. */
const isOftenMeat = (text: string): boolean => partsOf(text).some((part) => OFTEN_MEAT.test(part) && !has(MADE_OF, part) && wordDiet(part) !== 'veg');

/** A picture of meat or fish beside a dish or heading is a hint, not a mark. */
export const picturedDiet = (text: string): DietReading | null => (/🍗|🍖|🥩|🥓|🐟|🐠|🐔|🍤|🦐|🦀|🦞|🦑|🥚/u.test(text) ? { diet: 'nonveg', dietGuessed: true } : null);

/**
 * What a heading says of the dishes under it. "Non-veg starters" is the owner's word; "CHICKEN" is a guess, as a
 * naan may stand under it too. "Veg / non-veg" and "Egg and paneer" say nothing.
 */
export function headingDiet(heading: string): DietReading | null {
  const mark = writtenMark(heading);
  if (mark) return { diet: mark };
  const [first, ...others] = heading.split(/[&/,+]|\band\b|\sऔर\s/i).map(wordDiet);
  if (others.some((diet) => diet !== first)) return null;
  if (first === 'veg') return { diet: 'veg' };
  if (NONVEG_SAID.test(plain(heading))) return { diet: 'nonveg' };
  return first || isOftenMeat(heading) ? { diet: 'nonveg', dietGuessed: true } : picturedDiet(heading);
}

/**
 * A dish's mark: what is said first, then what is likely. No list knows every dish, so the rest is a guess.
 * A wrong non-veg mark loses a sale; a wrong veg mark feeds someone meat. So a doubt about meat goes to non-veg.
 */
export function readDiet(marked: Diet | null, name: string, heading: DietReading | null): DietReading {
  if (marked) return { diet: marked };
  if (wordDiet(name) === 'nonveg') return { diet: 'nonveg' };
  const parts = partsOf(name);
  const isSaidVeg = (part: string): boolean => wordDiet(part) === 'veg';
  if (parts.length > 0 && parts.every(isSaidVeg)) return { diet: 'veg' };
  if (heading) return heading;
  if (isOftenMeat(name)) return { diet: 'nonveg', dietGuessed: true };
  return parts.length > 0 && parts.every((part) => isSaidVeg(part) || isPlainVeg(part)) ? { diet: 'veg' } : { diet: 'veg', dietGuessed: true };
}

const YES = /^(?:yes|y|true|1|✓|✔️?|✅|हां)$/iu;
const NO = /^(?:no?|nope|false|0|x|✗|✘|❌|नहीं)$/iu;

/** A cell of a veg, non-veg or egg column. "No" under "Veg" is non-veg, but under "Non-veg" it is veg. */
export function cellDiet(cell: string, head: string): Diet | null {
  const text = plain(cell).trim();
  const asksVeg = VEG.test(plain(head).replace(NONVEG_SAID, ' '));
  if (wordDiet(head) === 'nonveg' && !asksVeg) {
    if (YES.test(text)) return 'nonveg';
    // No egg in it says nothing of meat.
    if (NO.test(text)) return NONVEG_SAID.test(plain(head)) ? 'veg' : null;
  }
  if (asksVeg && !NONVEG_SAID.test(plain(head))) {
    if (YES.test(text)) return 'veg';
    if (NO.test(text)) return 'nonveg';
  }
  if (/^(?:n|non)$/i.test(text)) return 'nonveg';
  if (/^(?:v|jain)$/i.test(text)) return 'veg';
  return writtenMark(text) ?? wordDiet(text);
}
