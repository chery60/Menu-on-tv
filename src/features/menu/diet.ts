import type { MenuItemData } from './schema';

/**
 * What a pasted menu or sheet says about a dish being veg or non-veg. Each answers null when nothing is said:
 * no list of words knows every dish or script, so the reader never takes silence for an answer.
 */

export type Diet = MenuItemData['diet'];

/** Whole words only, in any script: "ham" isn't in "hamper", nor "पाया" in "पपाया". A digit ends a word, as in "Chicken65". */
const word = (pattern: string): string => `(?<![\\p{L}\\p{M}])(?:${pattern})(?![\\p{L}\\p{M}])`;
const any = (pattern: string, flags = 'iu'): RegExp => new RegExp(word(pattern), flags);

const MEAT = [
  // Chicken, mutton and other meat, with the spellings menus use.
  'chi(?:ck|kk?)[ae]n|chi?kn|murgh?[ai]?|kukk?ad|kombdi|kozhi|kodi|kori|mutt?[aeo]n|matt?[ao]n|lamb|goat(?!\\s+cheese)|gh?osht?|(?:kh?|q)eema|kima|nihari|haleem|halim|paya|nalli|raan|burra|bheja|kaleji|liver|la?al\\s+maa?n?s|mangsh[oa]|beef|veal|pork|bacon|ham|salami|pepperoni|sausages?|turkey|duck|quails?|meat(?:\\s?balls?)?|tang[dr]i',
  // Fish and seafood.
  'fish(?:es)?|mac+h+l?i|maach(?:h?er)?|mac+h+er|meen|chemmeen|prawns?|jh(?:i|ee)nga|shrimps?|kolambi|crabs?|kek[dr]a|lobsters?|squids?|calamari|octopus|clams?|mussels?|oysters?(?!\\s+mushroom)|pomfrets?|paplet|surmai|banga?da|rawas|hilsa|ilish|rohu|katla|bombil|basa|tuna|salmon|sardines?|mackerel|anchov(?:y|ies)|sea\\s?food',
  // Egg.
  'eggs?(?:\\s?rolls?)?|and(?:aa?|e)|baida|muttai|om+[ae]?l[ae]t+e?s?',
].join('|');
/** As plain() writes them: no dots under letters, and one way to write a nasal. */
const MEAT_HINDI = [
  'च[िी]क्?क?[ेै]?न|मुर्ग[ाीे]?|म(?:ट्)?ट[नण]|[गघ]ोश्त|[कख]ीमा|मांस|मीट|कोंबडी|निहारी|हलीम|पाया|कलेजी|भेजा|टंगडी|तंगडी|लैंब|बीफ|पोर्क|हैम|बेकन|सॉसेज|सलामी',
  'फ[िी]श|मछ्?ली|मच्छी|माछ(?:ेर)?|झ[िी]ंग[ाे]|प्रॉ(?:न|ंस)|प[ोॉ](?:म|ं)फ्रेट|पापलेट|सुरमई|बांगडा|रावस|केकडा|टूना',
  'अंड[ाेी]|[एऐ]ग|[ऑआओ](?:म|ं)लेट',
].join('|');

const NONVEG_SAID = any('non[\\s-]*veg(?:etarian)?|nv|नॉन[\\s-]*वेज|मांसाहारी');
const NONVEG = any(`${MEAT}|${MEAT_HINDI}`);
/** "चिकनकरी" run together; "चिकनी" is another word. */
const JOINED = /(?<![\p{L}\p{M}])(?:चिकन|मटन)(?!\p{M})/u;
const VEG = any('veg(?:an|gies?|etables?|etarian)?|eggless|वेज|शाकाहारी|एग्?लेस');
/** Names that say the meat or egg isn't there: "egg-less", "fishless", "no egg", "soya keema", "mock chicken". */
const WITHOUT = any(
  `egg[\\s-]*less\\s+om+[ae]?l[ae]t+e?|(?:${MEAT}|${MEAT_HINDI})[\\s-]*(?:less|लेस)|(?:egg|meat)[\\s-]*free|(?:no|without)\\s+(?:eggs?|meat)|बिना\\s+(?:${MEAT_HINDI})|(?:mock|vegan|vegetarian)\\s+(?:${MEAT})|(?:veg|soya|paneer|mushroom)\\s+keema|(?:वेज|सोया|पनीर)\\s+कीमा`,
  'giu',
);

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

/** "Non-veg starters" and "Mutton and chicken" speak for the dishes under them; "Veg / non-veg" and "Egg and paneer" don't. */
export function headingDiet(heading: string): Diet | null {
  const mark = writtenMark(heading);
  if (mark) return mark;
  const [first, ...others] = heading.split(/[&/,+]|\band\b|\sऔर\s/i).map(wordDiet);
  return others.every((diet) => diet === first) ? first : null;
}

const YES = /^(?:yes|y|true|1|✓|✔️?|✅|हां)$/iu;
const NO = /^(?:no?|false|0|x|✗|✘|❌|नहीं)$/iu;

/** A cell of the sheet's veg column. "No" under "Veg" is non-veg, but under "Non-veg" it is veg. */
export function cellDiet(cell: string, head: string): Diet | null {
  const text = plain(cell).trim();
  const asksNonveg = NONVEG_SAID.test(plain(head));
  const asksVeg = VEG.test(plain(head).replace(NONVEG_SAID, ' '));
  if (asksNonveg !== asksVeg) {
    if (YES.test(text)) return asksVeg ? 'veg' : 'nonveg';
    if (NO.test(text)) return asksVeg ? 'nonveg' : 'veg';
  }
  if (/^(?:n|n\s?[/.]\s?v\.?|non)$/i.test(text)) return 'nonveg';
  if (/^(?:v|jain)$/i.test(text)) return 'veg';
  return writtenMark(text) ?? wordDiet(text);
}
