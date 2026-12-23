import {
  KAFELA_COLLECTIONS,
  KAFELA_PAGE_SIZE,
  isKafelaCollectionSlug,
  kafelaCollectionBySlug,
  kafelaTextFromHtml,
  type KafelaBookContentResponse,
  type KafelaBookSummary,
  type KafelaBooksResponse,
  type KafelaChapter,
  type KafelaCollectionInfo,
  type KafelaCollectionSlug,
  type KafelaGrade,
  type KafelaHadith,
  type KafelaReference,
} from '@/lib/kafela';

// Kafela book pages make several upstream calls; allow time on serverless hosts.
export const maxDuration = 60;

const API_BASES = ['https://api.kafela.net/v1', 'https://api.kafela.net/v2'];
const REQUEST_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

interface UpstreamLanguageEntry {
  lang?: string | null;
  name?: string | null;
  title?: string | null;
  intro?: string | null;
}

interface UpstreamCollectionDetail {
  data?: {
    name?: string | null;
    collection?: UpstreamLanguageEntry[] | null;
    totalHadith?: number | null;
    totalAvailableHadith?: number | null;
  } | null;
}

interface UpstreamBook {
  bookNumber?: string | number | null;
  book?: UpstreamLanguageEntry[] | null;
  hadithStartNumber?: string | number | null;
  hadithEndNumber?: string | number | null;
  numberOfHadith?: number | null;
}

interface UpstreamBooksResponse {
  data?: UpstreamBook[] | null;
}

interface UpstreamChapter {
  chapterNumber?: string | number | null;
  chapter?: UpstreamLanguageEntry[] | null;
}

interface UpstreamBookDetail {
  data?:
    | (UpstreamBook & {
        chapters?: UpstreamChapter[] | null;
      })
    | null;
}

interface UpstreamGrade {
  grade?: string | null;
  graded_by?: string | null;
  gradedBy?: string | null;
  name?: string | null;
  scholar?: string | null;
}

interface UpstreamHadithText {
  lang?: string | null;
  chapterNumber?: string | null;
  chapterTitle?: string | null;
  body?: string | null;
  grades?: UpstreamGrade[] | null;
}

interface UpstreamReference {
  label?: string | null;
  value?: string | null;
}

interface UpstreamHadith {
  hadithNumber?: string | number | null;
  arabicNumber?: string | number | null;
  hadith?: UpstreamHadithText[] | null;
  bookNumber?: string | number | null;
  chapterNumber?: string | number | null;
  chapterTitle?: string | null;
  chapterTitleAr?: string | null;
  narrator?: string | null;
  grades?: UpstreamGrade[] | null;
  reference?: UpstreamReference[] | null;
}

interface UpstreamHadithsResponse {
  data?: UpstreamHadith[] | null;
}

class KafelaRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'KafelaRequestError';
    this.status = status;
  }
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

interface CacheStore {
  entries: Map<string, CacheEntry>;
}

const globalForKafela = globalThis as unknown as { __mizanKafelaCache?: CacheStore };

function cacheStore(): CacheStore {
  if (!globalForKafela.__mizanKafelaCache) {
    globalForKafela.__mizanKafelaCache = { entries: new Map() };
  }
  return globalForKafela.__mizanKafelaCache;
}

function getCached<T>(key: string): T | null {
  const cache = cacheStore();
  const entry = cache.entries.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.entries.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached(key: string, value: unknown): void {
  const cache = cacheStore();
  if (cache.entries.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cache.entries.keys().next().value as string | undefined;
    if (oldestKey) cache.entries.delete(oldestKey);
  }
  cache.entries.delete(key);
  cache.entries.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchKafela<T>(path: string): Promise<T> {
  let lastError: unknown = null;

  for (const base of API_BASES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${base}${path}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mizan/1.0 (Kafela Hadith API client)',
        },
        signal: controller.signal,
        cache: 'no-store',
      });
      const raw = await response.text();
      if (!response.ok) {
        throw new KafelaRequestError(
          `Kafela API returned HTTP ${response.status} for ${path}.`,
          response.status,
        );
      }
      try {
        return JSON.parse(raw) as T;
      } catch {
        throw new KafelaRequestError('Kafela API returned a response that was not valid JSON.', 502);
      }
    } catch (error) {
      if (error instanceof KafelaRequestError) {
        lastError = error;
      } else if (error instanceof Error && error.name === 'AbortError') {
        lastError = new KafelaRequestError('Kafela API request timed out.', 504);
      } else {
        const message = error instanceof Error ? error.message : 'Unknown network error';
        lastError = new KafelaRequestError(`Could not reach the Kafela API: ${message}`, 502);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastError instanceof KafelaRequestError) throw lastError;
  throw new KafelaRequestError('Could not reach the Kafela API.', 502);
}

function findLanguageEntry(
  entries: UpstreamLanguageEntry[] | null | undefined,
  lang: string,
): UpstreamLanguageEntry | null {
  if (!Array.isArray(entries)) return null;
  return entries.find((entry) => entry.lang === lang) ?? null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toOptionalString(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function mapCollectionInfo(
  slug: KafelaCollectionSlug,
  detail: UpstreamCollectionDetail,
): KafelaCollectionInfo {
  const fallback = kafelaCollectionBySlug(slug) ?? KAFELA_COLLECTIONS[0];
  const entries = detail.data?.collection;
  const english = findLanguageEntry(entries, 'en');
  const arabic = findLanguageEntry(entries, 'ar');
  return {
    slug,
    name: english?.title?.trim() || fallback.name,
    arabicName: arabic?.title?.trim() || fallback.arabicName,
    totalHadith: toNumber(detail.data?.totalHadith),
    totalAvailableHadith: toNumber(detail.data?.totalAvailableHadith),
  };
}

function mapBook(raw: UpstreamBook, fallbackNumber?: string): KafelaBookSummary {
  const english = findLanguageEntry(raw.book, 'en');
  const arabic = findLanguageEntry(raw.book, 'ar');
  const number = toOptionalString(raw.bookNumber) || fallbackNumber || '';
  return {
    number,
    name: english?.name?.trim() || (number ? `Book ${number}` : 'Untitled book'),
    arabicName: arabic?.name?.trim() || '',
    hadithCount: toNumber(raw.numberOfHadith),
    startNumber: toOptionalString(raw.hadithStartNumber),
    endNumber: toOptionalString(raw.hadithEndNumber),
  };
}

function mapChapter(raw: UpstreamChapter): KafelaChapter | null {
  const number = toOptionalString(raw.chapterNumber);
  if (!number) return null;
  const english = findLanguageEntry(raw.chapter, 'en');
  const arabic = findLanguageEntry(raw.chapter, 'ar');
  const englishName = english?.name?.trim() || '';
  // Some untitled chapters come back as the literal placeholder "Chapter:".
  const title = /^chapter:?$/i.test(englishName) || !englishName ? `Chapter ${number}` : englishName;
  const arabicName = arabic?.name?.trim() || '';
  return {
    number,
    title,
    arabicTitle: /^باب:?$/.test(arabicName) ? '' : arabicName,
    intro: kafelaTextFromHtml(english?.intro) || null,
    arabicIntro: kafelaTextFromHtml(arabic?.intro) || null,
  };
}

function mapGrades(grades: UpstreamGrade[] | null | undefined): KafelaGrade[] {
  if (!Array.isArray(grades)) return [];
  const seen = new Set<string>();
  const result: KafelaGrade[] = [];
  for (const raw of grades) {
    const grade = raw?.grade?.trim();
    if (!grade) continue;
    const gradedBy =
      toOptionalString(raw.graded_by) ||
      toOptionalString(raw.gradedBy) ||
      toOptionalString(raw.name) ||
      toOptionalString(raw.scholar);
    const key = `${grade.toLowerCase()}|${(gradedBy || '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ grade, gradedBy });
  }
  return result;
}

function dedupeGrades(grades: KafelaGrade[]): KafelaGrade[] {
  const seen = new Set<string>();
  const result: KafelaGrade[] = [];
  for (const item of grades) {
    const key = `${item.grade.toLowerCase()}|${(item.gradedBy || '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function extractNarrator(english: string): string | null {
  const match = english.match(/^Narrated\s+([^:\n]{2,120}):/i);
  return match ? `Narrated ${match[1].trim()}:` : null;
}

function mapReferences(
  references: UpstreamReference[] | null | undefined,
  fallbackReference: string,
): KafelaReference[] {
  const result: KafelaReference[] = [];
  if (Array.isArray(references)) {
    for (const reference of references) {
      const label = reference?.label?.trim();
      const value = reference?.value?.trim();
      if (!label || !value) continue;
      result.push({ label, value });
    }
  }
  if (result.length === 0 && fallbackReference) {
    result.push({ label: 'Reference', value: fallbackReference });
  }
  return result;
}

function mapHadith(raw: UpstreamHadith, collectionName: string): KafelaHadith | null {
  const number = toOptionalString(raw.hadithNumber);
  if (!number) return null;

  const entries = Array.isArray(raw.hadith) ? raw.hadith : [];
  const englishEntry = entries.find((entry) => entry.lang === 'en') ?? entries[0] ?? null;
  const arabicEntry = entries.find((entry) => entry.lang === 'ar') ?? null;

  const english = kafelaTextFromHtml(englishEntry?.body);
  const arabic = kafelaTextFromHtml(arabicEntry?.body);

  const flatGrades = mapGrades(raw.grades);
  const englishGrades = mapGrades(englishEntry?.grades);
  const arabicGrades = mapGrades(arabicEntry?.grades);
  const combined = dedupeGrades([...flatGrades, ...englishGrades]);
  const grades = combined.length > 0 ? combined : dedupeGrades(arabicGrades);

  const chapterNumber =
    toOptionalString(raw.chapterNumber) ||
    toOptionalString(englishEntry?.chapterNumber) ||
    null;
  const chapterTitle =
    raw.chapterTitle?.trim() ||
    englishEntry?.chapterTitle?.trim() ||
    (chapterNumber ? `Chapter ${chapterNumber}` : 'Chapter');
  const chapterArabicTitle =
    raw.chapterTitleAr?.trim() || arabicEntry?.chapterTitle?.trim() || '';
  // Kafela's narrator field is usually a short chain intro, but some collections
  // (e.g. Sahih Muslim) repeat the whole first paragraph there. Only trust it
  // when it is short enough to actually be a narrator line.
  const upstreamNarrator = raw.narrator?.trim() || '';
  const narrator =
    upstreamNarrator && upstreamNarrator.length <= 160 && !upstreamNarrator.includes('\n')
      ? upstreamNarrator
      : extractNarrator(english);

  return {
    number,
    arabicNumber: toOptionalString(raw.arabicNumber),
    narrator: narrator || null,
    chapterNumber,
    chapterTitle,
    chapterArabicTitle,
    arabic,
    english,
    grades,
    references: mapReferences(raw.reference, `${collectionName} ${number}`),
  };
}

function parsePage(rawPage: string | null): number {
  if (!rawPage) return 1;
  const parsed = Number.parseInt(rawPage, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(parsed, 500);
}

async function getBooks(collection: KafelaCollectionSlug): Promise<KafelaBooksResponse> {
  const cacheKey = `books:${collection}`;
  const cached = getCached<KafelaBooksResponse>(cacheKey);
  if (cached) return cached;

  const [detail, booksResponse] = await Promise.all([
    fetchKafela<UpstreamCollectionDetail>(`/collections/${collection}`),
    fetchKafela<UpstreamBooksResponse>(`/collections/${collection}/books`),
  ]);

  const collectionInfo = mapCollectionInfo(collection, detail);
  const books = (Array.isArray(booksResponse.data) ? booksResponse.data : [])
    .map((book) => mapBook(book))
    .filter((book) => Boolean(book.number));

  const response: KafelaBooksResponse = { collection: collectionInfo, books };
  setCached(cacheKey, response);
  return response;
}

async function getBookContent(
  collection: KafelaCollectionSlug,
  bookNumber: string,
  page: number,
): Promise<KafelaBookContentResponse> {
  const cacheKey = `book:${collection}:${bookNumber}:${page}`;
  const cached = getCached<KafelaBookContentResponse>(cacheKey);
  if (cached) return cached;

  const encodedBook = encodeURIComponent(bookNumber);
  const [detail, bookDetail, hadithsResponse] = await Promise.all([
    fetchKafela<UpstreamCollectionDetail>(`/collections/${collection}`),
    fetchKafela<UpstreamBookDetail>(`/collections/${collection}/books/${encodedBook}`),
    fetchKafela<UpstreamHadithsResponse>(
      `/collections/${collection}/books/${encodedBook}/hadiths?page=${page}`,
    ),
  ]);

  const collectionInfo = mapCollectionInfo(collection, detail);
  const book = mapBook(bookDetail.data ?? {}, bookNumber);
  const chapters = (Array.isArray(bookDetail.data?.chapters) ? bookDetail.data.chapters : [])
    .map((chapter) => mapChapter(chapter))
    .filter((chapter): chapter is KafelaChapter => Boolean(chapter));

  const rawHadiths = Array.isArray(hadithsResponse.data) ? hadithsResponse.data : [];
  const hadiths = rawHadiths
    .map((hadith) => mapHadith(hadith, collectionInfo.name))
    .filter((hadith): hadith is KafelaHadith => Boolean(hadith));

  const response: KafelaBookContentResponse = {
    collection: collectionInfo,
    book,
    chapters,
    hadiths,
    page,
    pageSize: KAFELA_PAGE_SIZE,
    hasMore: rawHadiths.length >= KAFELA_PAGE_SIZE,
  };
  setCached(cacheKey, response);
  return response;
}

function errorResponse(error: unknown): Response {
  if (error instanceof KafelaRequestError) {
    if (error.status === 404) {
      return Response.json(
        { error: 'That collection or chapter could not be found in the Kafela API.' },
        { status: 404 },
      );
    }
    if (error.status === 504) {
      return Response.json(
        { error: 'The Kafela API timed out. Please try again.' },
        { status: 504 },
      );
    }
    return Response.json(
      { error: 'The Kafela API could not complete this request. Please try again.' },
      { status: 502 },
    );
  }
  console.error('Kafela API request failed:', error);
  return Response.json(
    { error: 'The hadith library could not be loaded. Please try again.' },
    { status: 500 },
  );
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const collectionParam = (url.searchParams.get('collection') || '').trim().toLowerCase();
  if (!isKafelaCollectionSlug(collectionParam)) {
    return Response.json(
      { error: 'Provide a valid collection: bukhari, muslim, abudawud, tirmidhi, nasai, or ibnmajah.' },
      { status: 400 },
    );
  }

  const bookParam = (url.searchParams.get('book') || '').trim();
  try {
    if (!bookParam) {
      return Response.json(await getBooks(collectionParam));
    }

    if (!/^[a-z0-9][a-z0-9-]{0,31}$/i.test(bookParam)) {
      return Response.json({ error: 'Invalid chapter identifier.' }, { status: 400 });
    }

    const page = parsePage(url.searchParams.get('page'));
    const content = await getBookContent(collectionParam, bookParam.toLowerCase(), page);
    return Response.json(content);
  } catch (error) {
    return errorResponse(error);
  }
}
