import type {
  ExplicitReference,
  QueryLanguage,
} from './types';

const ARABIC_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const ARABIC_CHAR_GLOBAL = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN_CHAR_GLOBAL = /[A-Za-z]/g;

const ARABIC_DIACRITICS =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u06DF\u06E0-\u06E8\u06EA-\u06ED]/g;

const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;

export const COLLECTION_DISPLAY_NAMES: Record<string, string> = {
  bukhari: 'Sahih al-Bukhari',
  muslim: 'Sahih Muslim',
  abudawud: 'Sunan Abu Dawud',
  tirmidhi: "Jami' at-Tirmidhi",
  nasai: "Sunan an-Nasa'i",
  ibnmajah: 'Sunan Ibn Majah',
  malik: 'Muwatta Malik',
  ahmad: 'Musnad Ahmad',
  riyadussalihin: 'Riyad as-Salihin',
  adab: 'Al-Adab al-Mufrad',
  shamail: 'Shamail Muhammadiyah',
  nawawi40: 'Forty Hadith of an-Nawawi',
  qudsi40: 'Forty Hadith Qudsi',
  mishkat: 'Mishkat al-Masabih',
  bulugh: 'Bulugh al-Maram',
  hisn: 'Hisn al-Muslim',
  forty: 'Forty Hadith',
  dehlawi: 'Forty Hadith of Shah Waliullah Dehlawi',
};

const REFERENCE_ALIAS_GROUPS: Array<{ key: string; aliases: string[] }> = [
  {
    key: 'bukhari',
    aliases: [
      'Sahih al-Bukhari',
      'Sahih al Bukhari',
      'Sahih Bukhari',
      'Bukhari',
      'صحيح البخاري',
      'البخاري',
      'بخاري',
    ],
  },
  {
    key: 'muslim',
    aliases: ['Sahih Muslim', 'Muslim', 'صحيح مسلم', 'مسلم'],
  },
  {
    key: 'abudawud',
    aliases: [
      'Sunan Abu Dawud',
      'Sunan Abu Dawood',
      'Sunan Abi Dawud',
      'Abu Dawud',
      'Abu Dawood',
      'Abu Dawud',
      'Abudawud',
      'سنن أبي داود',
      'سنن ابي داود',
      'أبي داود',
      'ابي داود',
      'أبو داود',
      'ابو داود',
    ],
  },
  {
    key: 'tirmidhi',
    aliases: [
      "Jami' at-Tirmidhi",
      'Jami at Tirmidhi',
      'Jami al-Tirmidhi',
      'Tirmidhi',
      'جامع الترمذي',
      'الترمذي',
      'ترمذي',
    ],
  },
  {
    key: 'nasai',
    aliases: [
      "Sunan an-Nasa'i",
      'Sunan an Nasai',
      'Sunan Nasai',
      'Nasai',
      "Nasa'i",
      'النسائي',
      'سنن النسائي',
      'نسائي',
    ],
  },
  {
    key: 'ibnmajah',
    aliases: [
      'Sunan Ibn Majah',
      'Sunan Ibn Maja',
      'Ibn Majah',
      'Ibn Maja',
      'Ibn Majah',
      'Ibnmajah',
      'سنن ابن ماجه',
      'سنن ابن ماجة',
      'ابن ماجه',
      'ابن ماجة',
    ],
  },
  {
    key: 'malik',
    aliases: [
      'Muwatta Malik',
      'Muwatta Imam Malik',
      'Muwatta',
      'Malik',
      'موطأ مالك',
      'الموطأ',
      'مالك',
    ],
  },
  {
    key: 'ahmad',
    aliases: [
      'Musnad Ahmad',
      'Musnad Imam Ahmad',
      'Musnad Ahmad ibn Hanbal',
      'Ahmad',
      'مسند أحمد',
      'مسند احمد',
      'أحمد',
      'احمد',
    ],
  },
  {
    key: 'riyadussalihin',
    aliases: [
      'Riyad as-Salihin',
      'Riyad us-Salihin',
      'Riyadussalihin',
      'رياض الصالحين',
    ],
  },
  {
    key: 'adab',
    aliases: ['Al-Adab al-Mufrad', 'Adab al-Mufrad', 'الأدب المفرد'],
  },
  {
    key: 'shamail',
    aliases: ['Shamail Muhammadiyah', 'Shamail', 'الشمائل المحمدية'],
  },
  {
    key: 'nawawi40',
    aliases: [
      'Nawawi 40',
      'Nawawi Forty',
      'Forty Hadith of an-Nawawi',
      'الأربعين النووية',
    ],
  },
  {
    key: 'qudsi40',
    aliases: ['Qudsi 40', 'Qudsi Forty', 'Forty Hadith Qudsi', 'الأربعين القدسية'],
  },
  {
    key: 'mishkat',
    aliases: ['Mishkat al-Masabih', 'Mishkat', 'مشكاة المصابيح'],
  },
  {
    key: 'bulugh',
    aliases: ['Bulugh al-Maram', 'Bulugh al Maram', 'Bulugh', 'بلوغ المرام'],
  },
  {
    key: 'hisn',
    aliases: ['Hisn al-Muslim', 'Fortress of the Muslim', 'حصن المسلم'],
  },
];

const ARABIC_STOPWORDS = new Set([
  'في',
  'من',
  'على',
  'الى',
  'الي',
  'عن',
  'ان',
  'انه',
  'انها',
  'انما',
  'قال',
  'قالت',
  'قالوا',
  'رسول',
  'الرسول',
  'الله',
  'لله',
  'صلى',
  'عليه',
  'وسلم',
  'عليهم',
  'رضي',
  'عنها',
  'عنه',
  'عنهم',
  'كان',
  'كانت',
  'يكون',
  'هذا',
  'هذه',
  'ذلك',
  'تلك',
  'الذي',
  'التي',
  'الذين',
  'ما',
  'لا',
  'لم',
  'لن',
  'قد',
  'ثم',
  'او',
  'يا',
  'ايها',
  'بن',
  'ابن',
  'ابي',
]);

const ENGLISH_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'for',
  'with',
  'from',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'it',
  'its',
  'this',
  'that',
  'these',
  'those',
  'he',
  'she',
  'they',
  'them',
  'his',
  'her',
  'their',
  'him',
  'i',
  'we',
  'you',
  'your',
  'our',
  'said',
  'says',
  'say',
  'narrated',
  'reported',
  'messenger',
  'prophet',
  'allah',
  'hadith',
  'peace',
  'blessings',
  'upon',
  'may',
  'who',
  'whom',
  'which',
  'what',
  'when',
  'where',
  'how',
  'not',
  'no',
  'so',
  'then',
  'than',
  'also',
  'about',
  'into',
  'over',
  'after',
  'before',
  'has',
  'have',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'can',
  'could',
  'should',
  'there',
  'here',
  'one',
]);

const CONNECTOR_TOKENS = new Set(['hadith', 'hadeeth', 'number', 'no', 'narration']);

export function normalizeText(input: string): string {
  if (!input) return '';
  let text = input.normalize('NFD');
  // Remove Latin combining marks and Arabic diacritics/tatweel.
  text = text.replace(/[\u0300-\u036f]/g, '').replace(ARABIC_DIACRITICS, '');
  // Arabic letter variants -> consistent forms.
  text = text
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0626/g, '\u064A')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0629/g, '\u0647');
  // Arabic-Indic digits -> Latin digits for reference parsing.
  text = text.replace(ARABIC_DIGITS, (d) =>
    String.fromCharCode(/[\u0660-\u0669]/.test(d) ? Number(d) - 0x0660 + 48 : Number(d) - 0x06f0 + 48),
  );
  text = text.toLowerCase();
  text = text.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

export function detectLanguage(input: string): QueryLanguage {
  const arabicCount = (input.match(ARABIC_CHAR_GLOBAL) || []).length;
  const latinCount = (input.match(LATIN_CHAR_GLOBAL) || []).length;
  if (arabicCount === 0 && latinCount === 0) return 'unknown';
  if (arabicCount === 0) return 'english';
  if (latinCount === 0) return 'arabic';
  const total = arabicCount + latinCount;
  if (arabicCount / total >= 0.2 && latinCount / total >= 0.2) return 'mixed';
  return arabicCount > latinCount ? 'arabic' : 'english';
}

export function languageLabel(language: QueryLanguage): string {
  switch (language) {
    case 'arabic':
      return 'Arabic';
    case 'english':
      return 'English';
    case 'mixed':
      return 'Arabic & English';
    default:
      return 'Unknown';
  }
}

export function tokenize(normalized: string): string[] {
  return normalized.split(' ').filter(Boolean);
}

function stemArabic(token: string): string {
  let result = token;
  if (result === 'اللهم') return result;

  if (result.startsWith('ال') && result.length > 3) {
    result = result.slice(2);
  } else if (result.length > 4 && /^[وفبلك]/.test(result)) {
    const withoutPrefix = result.slice(1);
    if (withoutPrefix.startsWith('ال') && withoutPrefix.length > 3) {
      result = withoutPrefix.slice(2);
    }
  }

  if (result.length > 5) {
    if (/ات$/.test(result) || /ون$/.test(result) || /ين$/.test(result)) {
      result = result.slice(0, -2);
    }
  }
  return result;
}

function stemEnglish(token: string): string {
  let result = token;
  if (result.length > 4 && result.endsWith('ies')) {
    return `${result.slice(0, -3)}y`;
  }
  if (result.length > 4 && result.endsWith('es')) {
    result = result.slice(0, -2);
  } else if (result.length > 3 && result.endsWith('s') && !result.endsWith('ss')) {
    result = result.slice(0, -1);
  }
  if (result.length > 5 && result.endsWith('ing')) {
    result = result.slice(0, -3);
  } else if (result.length > 4 && result.endsWith('ed')) {
    result = result.slice(0, -2);
  }
  if (result.length > 4 && result.endsWith('e')) {
    result = result.slice(0, -1);
  }
  return result;
}

export function stemToken(token: string): string {
  if (!token) return '';
  if (ARABIC_CHAR.test(token)) return stemArabic(token);
  return stemEnglish(token);
}

export function contentTokens(input: string): string[] {
  const normalized = normalizeText(input);
  const tokens = tokenize(normalized);
  const result: string[] = [];
  for (const token of tokens) {
    if (ARABIC_CHAR.test(token)) {
      if (ARABIC_STOPWORDS.has(token)) continue;
      if (token.length < 2) continue;
      result.push(stemToken(token));
    } else {
      if (ENGLISH_STOPWORDS.has(token)) continue;
      if (token.length < 2) continue;
      result.push(stemToken(token));
    }
  }
  return result;
}

const NORMALIZED_ALIAS_ENTRIES: Array<{ key: string; tokens: string[] }> = (() => {
  const entries: Array<{ key: string; tokens: string[] }> = [];
  const seen = new Set<string>();
  for (const group of REFERENCE_ALIAS_GROUPS) {
    for (const alias of group.aliases) {
      const normalizedAlias = normalizeText(alias);
      if (!normalizedAlias) continue;
      const id = `${group.key}:${normalizedAlias}`;
      if (seen.has(id)) continue;
      seen.add(id);
      entries.push({ key: group.key, tokens: normalizedAlias.split(' ') });
    }
  }
  // Prefer longer aliases so "sahih al bukhari" matches before "bukhari".
  entries.sort((a, b) => b.tokens.length - a.tokens.length);
  return entries;
})();

function tokensMatchAt(tokens: string[], start: number, aliasTokens: string[]): boolean {
  if (start + aliasTokens.length > tokens.length) return false;
  for (let i = 0; i < aliasTokens.length; i += 1) {
    if (tokens[start + i] !== aliasTokens[i]) return false;
  }
  return true;
}

export function extractExplicitReference(text: string): ExplicitReference | null {
  const normalized = normalizeText(text);
  if (!normalized) return null;
  const tokens = normalized.split(' ');

  for (const entry of NORMALIZED_ALIAS_ENTRIES) {
    for (let i = 0; i <= tokens.length - entry.tokens.length; i += 1) {
      if (!tokensMatchAt(tokens, i, entry.tokens)) continue;
      let cursor = i + entry.tokens.length;
      let skipped = 0;
      while (cursor < tokens.length && CONNECTOR_TOKENS.has(tokens[cursor]) && skipped < 2) {
        cursor += 1;
        skipped += 1;
      }
      if (cursor >= tokens.length) continue;
      const candidate = tokens[cursor];
      if (!/^\d+[a-z]?$/.test(candidate)) continue;
      const collectionName = COLLECTION_DISPLAY_NAMES[entry.key] || entry.key;
      return {
        collectionKey: entry.key,
        collectionName,
        hadithNumber: candidate.replace(/^0+(?=\d)/, ''),
        raw: tokens.slice(i, cursor + 1).join(' '),
      };
    }
  }
  return null;
}

export function collectionDisplayName(collectionKey: string | null | undefined): string | null {
  if (!collectionKey) return null;
  const key = collectionKey.toLowerCase().replace(/[^a-z0-9]/g, '');
  return COLLECTION_DISPLAY_NAMES[key] || null;
}

export function canonicalCollectionKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  const compact = raw.replace(/[^a-z0-9]/g, '');
  if (COLLECTION_DISPLAY_NAMES[compact]) return compact;
  // Handle names like "sahih al-bukhari", "sunan abu dawud".
  const normalized = normalizeText(value);
  for (const entry of NORMALIZED_ALIAS_ENTRIES) {
    if (entry.tokens.length > 1 && normalized.includes(entry.tokens.join(' '))) {
      return entry.key;
    }
  }
  if (compact === 'sahihalbukhari' || compact === 'sahihbukhari') return 'bukhari';
  if (compact === 'sahihmuslim') return 'muslim';
  if (compact === 'sunanabudawud' || compact === 'sunanabidawood') return 'abudawud';
  if (compact === 'sunannasai' || compact === 'sunanannasai' || compact === 'sunananasai') return 'nasai';
  if (compact === 'jamiattirmidhi' || compact === 'jamialtirmidhi') return 'tirmidhi';
  if (compact === 'sunanibnmajah' || compact === 'sunanibnmaja') return 'ibnmajah';
  return raw.replace(/[^a-z0-9]/g, '') || null;
}

export function canonicalRefKey(
  collectionKey: string | null | undefined,
  hadithNumber: string | null | undefined,
): string | null {
  if (!collectionKey || !hadithNumber) return null;
  const key = canonicalCollectionKey(collectionKey);
  const number = normalizeText(String(hadithNumber)).replace(/\s+/g, '');
  if (!key || !number) return null;
  return `${key}:${number}`;
}

export function extractNumberFromReference(reference: string | null | undefined): string | null {
  if (!reference) return null;
  const trimmed = reference.trim();
  const match = trimmed.match(/(\d+[a-zA-Z]?(?:\s*[,-]\s*\d+[a-zA-Z]?)*)\s*$/);
  if (!match) return null;
  return match[1].replace(/\s+/g, '').toLowerCase();
}

export function extractCollectionFromReference(reference: string | null | undefined): string | null {
  if (!reference) return null;
  const normalized = normalizeText(reference);
  for (const entry of NORMALIZED_ALIAS_ENTRIES) {
    if (entry.tokens.length > 1 && normalized.startsWith(entry.tokens.join(' '))) {
      return entry.key;
    }
  }
  const firstToken = normalized.split(' ')[0];
  const bySingle = NORMALIZED_ALIAS_ENTRIES.find(
    (entry) => entry.tokens.length === 1 && entry.tokens[0] === firstToken,
  );
  return bySingle ? bySingle.key : null;
}

export function hasArabic(text: string | null | undefined): boolean {
  return Boolean(text && ARABIC_CHAR.test(text));
}
