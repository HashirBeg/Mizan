export const KAFELA_COLLECTIONS = [
  { slug: 'bukhari', name: 'Sahih al-Bukhari', arabicName: 'صحيح البخاري' },
  { slug: 'muslim', name: 'Sahih Muslim', arabicName: 'صحيح مسلم' },
  { slug: 'abudawud', name: 'Sunan Abi Dawud', arabicName: 'سنن أبي داود' },
  { slug: 'tirmidhi', name: "Jami' at-Tirmidhi", arabicName: 'جامع الترمذي' },
  { slug: 'nasai', name: "Sunan an-Nasa'i", arabicName: 'سنن النسائي' },
  { slug: 'ibnmajah', name: 'Sunan Ibn Majah', arabicName: 'سنن ابن ماجه' },
] as const;

export type KafelaCollection = (typeof KAFELA_COLLECTIONS)[number];
export type KafelaCollectionSlug = KafelaCollection['slug'];

export function isKafelaCollectionSlug(value: string): value is KafelaCollectionSlug {
  return KAFELA_COLLECTIONS.some((collection) => collection.slug === value);
}

export function kafelaCollectionBySlug(slug: string): KafelaCollection | null {
  return KAFELA_COLLECTIONS.find((collection) => collection.slug === slug) ?? null;
}

export interface KafelaCollectionInfo {
  slug: KafelaCollectionSlug;
  name: string;
  arabicName: string;
  totalHadith: number | null;
  totalAvailableHadith: number | null;
}

export interface KafelaBookSummary {
  number: string;
  name: string;
  arabicName: string;
  hadithCount: number | null;
  startNumber: string | null;
  endNumber: string | null;
}

export interface KafelaChapter {
  number: string;
  title: string;
  arabicTitle: string;
  intro: string | null;
  arabicIntro: string | null;
}

export interface KafelaGrade {
  grade: string;
  gradedBy: string | null;
}

export interface KafelaReference {
  label: string;
  value: string;
}

export interface KafelaHadith {
  number: string;
  arabicNumber: string | null;
  narrator: string | null;
  chapterNumber: string | null;
  chapterTitle: string;
  chapterArabicTitle: string;
  arabic: string;
  english: string;
  grades: KafelaGrade[];
  references: KafelaReference[];
}

export interface KafelaBooksResponse {
  collection: KafelaCollectionInfo;
  books: KafelaBookSummary[];
}

export interface KafelaBookContentResponse {
  collection: KafelaCollectionInfo;
  book: KafelaBookSummary;
  chapters: KafelaChapter[];
  hadiths: KafelaHadith[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export const KAFELA_PAGE_SIZE = 50;

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return HTML_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Kafela bodies are a mix of plain text and simple HTML (paragraphs, italics).
 * Convert them to safe plain text so the UI never needs to inject remote HTML.
 */
export function kafelaTextFromHtml(input: string | null | undefined): string {
  if (!input) return '';
  const withMarkers = input
    .replace(/<br\s*\/?>/gi, '\u0001')
    .replace(/<\/(p|div|li|blockquote|h[1-6])>/gi, '\u0000')
    .replace(/<(p|div|li|blockquote|h[1-6])(\s[^>]*)?>/gi, '\u0000');
  const withoutTags = withMarkers.replace(/<[^>]*>/g, ' ');
  const decoded = decodeEntities(withoutTags);
  return decoded
    .split('\u0000')
    .map((part) =>
      part
        .replace(/\u0001/g, '\n')
        .replace(/[ \t\f\v]+/g, ' ')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n'),
    )
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

export function formatHadithCount(count: number | null): string {
  if (count == null) return '';
  return `${count.toLocaleString('en-US')} hadith${count === 1 ? '' : 's'}`;
}
