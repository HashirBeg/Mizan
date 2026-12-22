import type {
  GradeReport,
  NarrationRecord,
  ProviderMatchMeta,
  ProviderOutcome,
  ProviderSearchInput,
  ReferenceLookup,
} from '../types';
import {
  canonicalCollectionKey,
  canonicalRefKey,
  collectionDisplayName,
  contentTokens,
} from '../normalize-text';
import { kafelaTextFromHtml } from '@/lib/kafela';
import {
  ProviderRequestError,
  describeProviderError,
  fetchJson,
  providerTimeoutMs,
  truncateQuery,
} from './http';
import { resolveFawazBookNumber } from './fawaz';

const PROVIDER_LABEL = 'Kafela API';
const DOCS_URL = 'https://api.kafela.net/docs';
const DEFAULT_BASE_URL = 'https://api.kafela.net/v1';
const FALLBACK_BASE_URL = 'https://api.kafela.net/v2';
const MAX_SEARCH_RECORDS = 15;
const MAX_LOOKUP_REFS = 4;
const MAX_BOOK_PAGES = 30;
const PAGE_FETCH_BATCH = 4;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 160;

const KAFELA_COLLECTION_KEYS = new Set([
  'bukhari',
  'muslim',
  'abudawud',
  'tirmidhi',
  'nasai',
  'ibnmajah',
]);

interface UpstreamLanguageEntry {
  lang?: string | null;
  name?: string | null;
}

interface UpstreamBook {
  bookNumber?: string | number | null;
  book?: UpstreamLanguageEntry[] | null;
  hadithStartNumber?: string | number | null;
  hadithEndNumber?: string | number | null;
  numberOfHadith?: number | string | null;
}

interface UpstreamBooksResponse {
  data?: UpstreamBook[] | null;
}

interface UpstreamGrade {
  grade?: string | null;
  graded_by?: string | null;
  gradedBy?: string | null;
  name?: string | null;
  scholar?: string | null;
  arabic?: string | null;
}

interface UpstreamHadithText {
  lang?: string | null;
  chapterNumber?: string | null;
  chapterTitle?: string | null;
  body?: string | null;
  grades?: UpstreamGrade[] | null;
}

interface UpstreamReferenceItem {
  label?: string | null;
  value?: string | null;
}

interface UpstreamCollectionRef {
  slug?: string | null;
  key?: string | null;
  name?: string | null;
}

interface UpstreamHadith {
  hadithNumber?: string | number | null;
  arabicNumber?: string | number | null;
  bookNumber?: string | number | null;
  chapterNumber?: string | number | null;
  chapterTitle?: string | null;
  chapterTitleAr?: string | null;
  narrator?: string | null;
  grades?: UpstreamGrade[] | null;
  reference?: UpstreamReferenceItem[] | null;
  hadith?: UpstreamHadithText[] | null;
  collection?: string | UpstreamCollectionRef | null;
  collection_slug?: string | null;
  collection_name?: string | null;
}

interface UpstreamHadithsResponse {
  data?: UpstreamHadith[] | null;
  total?: number | string | null;
  limit?: number | string | null;
  next?: number | string | null;
  previous?: number | string | null;
}

interface BookMeta {
  bookNumber: string;
  name: string;
  startNumber: number | null;
  endNumber: number | null;
  total: number | null;
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

interface KafelaCacheState {
  books?: Map<string, CacheEntry<BookMeta[]>>;
  pages?: Map<string, CacheEntry<UpstreamHadithsResponse>>;
  bookPromises?: Map<string, Promise<BookMeta[]>>;
  pagePromises?: Map<string, Promise<UpstreamHadithsResponse>>;
}

const globalForKafela = globalThis as unknown as {
  __mizanKafelaProviderCache?: KafelaCacheState;
};

function cacheState(): {
  books: Map<string, CacheEntry<BookMeta[]>>;
  pages: Map<string, CacheEntry<UpstreamHadithsResponse>>;
  bookPromises: Map<string, Promise<BookMeta[]>>;
  pagePromises: Map<string, Promise<UpstreamHadithsResponse>>;
} {
  if (!globalForKafela.__mizanKafelaProviderCache) {
    globalForKafela.__mizanKafelaProviderCache = {
      books: new Map(),
      pages: new Map(),
      bookPromises: new Map(),
      pagePromises: new Map(),
    };
  }
  const state = globalForKafela.__mizanKafelaProviderCache;
  if (!state.books) state.books = new Map();
  if (!state.pages) state.pages = new Map();
  if (!state.bookPromises) state.bookPromises = new Map();
  if (!state.pagePromises) state.pagePromises = new Map();
  return {
    books: state.books,
    pages: state.pages,
    bookPromises: state.bookPromises,
    pagePromises: state.pagePromises,
  };
}

function cacheGet<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet<T>(map: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (map.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = map.keys().next().value as string | undefined;
    if (oldestKey) map.delete(oldestKey);
  }
  map.delete(key);
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function baseUrls(): string[] {
  const configured = process.env.KAFELA_API_BASE_URL?.trim();
  if (configured) return [configured.replace(/\/+$/, '')];
  return [DEFAULT_BASE_URL, FALLBACK_BASE_URL];
}

function kafelaRequestTimeoutMs(): number {
  return Math.min(providerTimeoutMs(), 8000);
}

async function fetchKafelaJson<T>(
  path: string,
  label = PROVIDER_LABEL,
  timeoutMs = kafelaRequestTimeoutMs(),
): Promise<T> {
  const bases = baseUrls();
  let lastError: unknown = null;
  for (let index = 0; index < bases.length; index += 1) {
    const base = bases[index];
    try {
      return await fetchJson<T>(`${base}${path}`, {
        providerLabel: label,
        timeoutMs,
      });
    } catch (error) {
      lastError = error;
      const isLastBase = index === bases.length - 1;
      // Only fall through to the alternate API version when v1 lacks the route.
      if (isLastBase || !(error instanceof ProviderRequestError) || error.status !== 404) {
        throw error;
      }
    }
  }
  if (lastError) throw lastError;
  throw new ProviderRequestError(`${label} request failed.`, 'network');
}

function unique(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function dedupeGrades(grades: GradeReport[]): GradeReport[] {
  const seen = new Set<string>();
  const result: GradeReport[] = [];
  for (const item of grades) {
    const grade = item.grade?.trim();
    if (!grade) continue;
    const key = `${(item.gradedBy || '').toLowerCase()}|${grade.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ ...item, grade });
  }
  return result;
}

function normalizeNumberKey(value: string | number | null | undefined): string | null {
  if (value == null) return null;
  const normalized = String(value).trim().toLowerCase().replace(/\s+/g, '');
  return normalized || null;
}

function parseNumeric(value: string | number | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function leadingNumeric(value: string): number | null {
  const match = value.match(/^(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function findLanguageEntry(
  entries: UpstreamLanguageEntry[] | null | undefined,
  lang: string,
): UpstreamLanguageEntry | null {
  if (!Array.isArray(entries)) return null;
  return entries.find((entry) => (entry.lang || '').toLowerCase() === lang) ?? null;
}

function parseStandardReference(raw: UpstreamHadith): {
  referenceValue: string | null;
  label: string | null;
  number: string | null;
} {
  const refs = Array.isArray(raw.reference) ? raw.reference : [];
  const primary = refs.find(
    (ref) => (ref.label || '').trim().toLowerCase() === 'reference' && ref.value?.trim(),
  );
  const referenceValue = primary?.value?.trim() || null;
  if (referenceValue) {
    const match = referenceValue.match(/^(.*?)\s+(\d+(?:\.\d+)?\s*[a-zA-Z]?)\s*$/);
    if (match && match[1].trim()) {
      const number = normalizeNumberKey(match[2]);
      if (number) {
        return { referenceValue, label: match[1].trim(), number };
      }
    }
  }
  const fallbackNumber = normalizeNumberKey(raw.hadithNumber);
  return {
    referenceValue: referenceValue || (fallbackNumber ? `Hadith ${fallbackNumber}` : null),
    label: null,
    number: fallbackNumber,
  };
}

function mapGrades(
  rawGrades: UpstreamGrade[] | null | undefined,
  sourceName: string,
): GradeReport[] {
  if (!Array.isArray(rawGrades)) return [];
  const grades: GradeReport[] = [];
  for (const raw of rawGrades) {
    const grade = raw?.grade?.trim();
    if (!grade) continue;
    const gradedBy =
      raw?.graded_by?.trim() || raw?.gradedBy?.trim() || raw?.name?.trim() || raw?.scholar?.trim() || null;
    grades.push({
      grade,
      gradedBy: gradedBy || null,
      provider: 'kafela',
      sourceName,
    });
  }
  return dedupeGrades(grades);
}

function extractNarrator(english: string): string | null {
  const match = english.match(/^Narrated\s+([^:\n]{2,120}):/i);
  return match ? match[1].trim() : null;
}

function mapKafelaHadith(
  raw: UpstreamHadith,
  fallbackCollectionKey: string | null,
  match: ProviderMatchMeta,
  fallbackBookName: string | null = null,
): NarrationRecord | null {
  const parsedRef = parseStandardReference(raw);
  const rawCollection =
    raw.collection_slug ||
    (typeof raw.collection === 'string'
      ? raw.collection
      : raw.collection?.slug || raw.collection?.key || raw.collection?.name || null) ||
    raw.collection_name ||
    null;
  const collectionKey =
    canonicalCollectionKey(rawCollection) ||
    (fallbackCollectionKey ? canonicalCollectionKey(fallbackCollectionKey) : null) ||
    (parsedRef.label ? canonicalCollectionKey(parsedRef.label) : null);

  const number = parsedRef.number || normalizeNumberKey(raw.hadithNumber);
  if (!number) return null;

  const collectionName =
    collectionDisplayName(collectionKey) ||
    parsedRef.label ||
    raw.collection_name?.trim() ||
    (fallbackCollectionKey ? collectionDisplayName(fallbackCollectionKey) : null) ||
    'Kafela collection';

  const entries = Array.isArray(raw.hadith) ? raw.hadith : [];
  const englishEntry = entries.find((entry) => (entry.lang || '').toLowerCase() === 'en') ?? null;
  const arabicEntry = entries.find((entry) => (entry.lang || '').toLowerCase() === 'ar') ?? null;
  const english = kafelaTextFromHtml(englishEntry?.body) || null;
  const arabic = kafelaTextFromHtml(arabicEntry?.body) || null;

  const flatGrades = mapGrades(raw.grades, collectionName);
  const englishGrades = mapGrades(englishEntry?.grades, collectionName);
  const arabicGrades = mapGrades(arabicEntry?.grades, collectionName);
  const combined = dedupeGrades([...flatGrades, ...englishGrades]);
  const grades = combined.length > 0 ? combined : arabicGrades;

  const chapterTitle =
    raw.chapterTitle?.trim() || englishEntry?.chapterTitle?.trim() || null;
  const bookNumber = raw.bookNumber != null ? String(raw.bookNumber).trim() : null;
  const book = fallbackBookName || (bookNumber ? `Book ${bookNumber}` : null);

  const upstreamNarrator = raw.narrator?.trim() || '';
  const narrator =
    upstreamNarrator && upstreamNarrator.length <= 160 && !upstreamNarrator.includes('\n')
      ? upstreamNarrator
      : english
        ? extractNarrator(english)
        : null;

  const reference =
    parsedRef.referenceValue || `${collectionName} ${number}`;
  const gradeSummary =
    grades.length > 0
      ? grades
          .map((grade) => `${grade.grade}${grade.gradedBy ? ` — ${grade.gradedBy}` : ''}`)
          .join('; ')
      : null;

  return {
    id: `kafela:${collectionKey || 'collection'}:${number}`,
    provider: 'kafela',
    providerRecordId: `${collectionKey || 'collection'}:${number}`,
    providerUrl: null,
    collection: collectionName,
    collectionKey: collectionKey || null,
    book,
    chapter: chapterTitle,
    hadithNumber: number,
    reference,
    arabic,
    matnArabic: null,
    english,
    narrator,
    grades,
    gradeSummary,
    explanation: null,
    attribution: ['Kafela API (api.kafela.net)'],
    licenseNotes: [
      'Kafela API is a public keyless hadith API; bodies are converted from upstream HTML into plain text.',
    ],
    textAvailability: arabic && english ? 'full' : arabic || english ? 'partial' : 'reference_only',
    match,
    related: [],
    matchedExcerpt: null,
  };
}

function extractSearchItems(payload: unknown): UpstreamHadith[] {
  if (Array.isArray(payload)) return payload as UpstreamHadith[];
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;
  const queue: unknown[] = [record.data, record.hadiths, record.results, record.items];
  while (queue.length > 0) {
    const candidate = queue.shift();
    if (Array.isArray(candidate)) return candidate as UpstreamHadith[];
    if (candidate && typeof candidate === 'object') {
      const nested = candidate as Record<string, unknown>;
      for (const key of ['hadiths', 'results', 'items', 'data']) {
        const value = nested[key];
        if (Array.isArray(value)) return value as UpstreamHadith[];
        if (value && typeof value === 'object' && key === 'data') queue.push(value);
      }
    }
  }
  return [];
}

async function getBooks(collectionKey: string): Promise<BookMeta[]> {
  const { books, bookPromises } = cacheState();
  const cacheKey = `books:${collectionKey}`;
  const cached = cacheGet(books, cacheKey);
  if (cached) return cached;
  const existingPromise = bookPromises.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    const response = await fetchKafelaJson<UpstreamBooksResponse>(
      `/collections/${encodeURIComponent(collectionKey)}/books`,
      `${PROVIDER_LABEL} books`,
    );
    const parsed: BookMeta[] = [];
    for (const raw of Array.isArray(response.data) ? response.data : []) {
      const bookNumber = raw.bookNumber != null ? String(raw.bookNumber).trim() : '';
      if (!bookNumber) continue;
      const englishEntry = findLanguageEntry(raw.book, 'en');
      const startNumber = parseNumeric(raw.hadithStartNumber);
      const endNumber = parseNumeric(raw.hadithEndNumber);
      const total = parseNumeric(raw.numberOfHadith);
      parsed.push({
        bookNumber,
        name: englishEntry?.name?.trim() || `Book ${bookNumber}`,
        startNumber,
        endNumber,
        total: total != null ? Math.round(total) : null,
      });
    }
    cacheSet(books, cacheKey, parsed);
    return parsed;
  })();

  bookPromises.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    if (bookPromises.get(cacheKey) === promise) bookPromises.delete(cacheKey);
  }
}

async function fetchBookPage(
  collectionKey: string,
  bookNumber: string,
  page: number,
): Promise<UpstreamHadithsResponse> {
  const { pages, pagePromises } = cacheState();
  const cacheKey = `${collectionKey}:${bookNumber}:${page}`;
  const cached = cacheGet(pages, cacheKey);
  if (cached) return cached;
  const existingPromise = pagePromises.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    const response = await fetchKafelaJson<UpstreamHadithsResponse>(
      `/collections/${encodeURIComponent(collectionKey)}/books/${encodeURIComponent(bookNumber)}/hadiths?page=${page}`,
      `${PROVIDER_LABEL} book page`,
    );
    cacheSet(pages, cacheKey, response);
    return response;
  })();

  pagePromises.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    if (pagePromises.get(cacheKey) === promise) pagePromises.delete(cacheKey);
  }
}

interface ResolvedBook {
  bookNumber: string;
  name: string;
  startNumber: number | null;
  endNumber: number | null;
}

async function resolveBookForReference(
  collectionKey: string,
  number: string,
): Promise<ResolvedBook | null> {
  const numeric = leadingNumeric(number);
  if (numeric == null) return null;
  const books = await getBooks(collectionKey);
  const ranged = books.filter(
    (book) => book.startNumber != null && book.endNumber != null,
  );
  if (ranged.length > 0) {
    const candidates = ranged.filter(
      (book) => numeric >= (book.startNumber as number) && numeric <= (book.endNumber as number),
    );
    if (candidates.length === 0) return null;
    const best = candidates.sort((a, b) => {
      const widthA = (a.endNumber as number) - (a.startNumber as number);
      const widthB = (b.endNumber as number) - (b.startNumber as number);
      return widthA - widthB || Number(a.bookNumber) - Number(b.bookNumber);
    })[0];
    return {
      bookNumber: best.bookNumber,
      name: best.name,
      startNumber: best.startNumber,
      endNumber: best.endNumber,
    };
  }

  // Kafela omits range metadata for Bukhari/Tirmidhi. Their book numbering
  // aligns with the standard section numbering, which the open Fawaz Ahmed
  // edition metadata provides as section_details ranges.
  const fawazBook = await resolveFawazBookNumber(collectionKey, number);
  if (!fawazBook) return null;
  const bookNumber = String(fawazBook.bookNumber);
  const meta = books.find((book) => book.bookNumber === bookNumber);
  return {
    bookNumber,
    name: meta?.name || fawazBook.sectionName || `Book ${bookNumber}`,
    startNumber: fawazBook.start,
    endNumber: fawazBook.end,
  };
}

function isUniqueSuffixFallback(candidateNumber: string, targetNumber: string): boolean {
  if (!/^\d+$/.test(targetNumber)) return false;
  return new RegExp(`^${targetNumber}[a-z]$`).test(candidateNumber);
}

async function findHadithInBook(
  collectionKey: string,
  book: ResolvedBook,
  targetNumber: string,
): Promise<{ raw: UpstreamHadith; page: number } | null> {
  const firstPage = await fetchBookPage(collectionKey, book.bookNumber, 1);
  const firstItems = Array.isArray(firstPage.data) ? firstPage.data : [];
  const limitRaw = parseNumeric(firstPage.limit);
  const limit = limitRaw && limitRaw > 0 ? Math.round(limitRaw) : 50;
  const totalRaw = parseNumeric(firstPage.total);
  const total = totalRaw && totalRaw > 0 ? Math.round(totalRaw) : firstItems.length;
  const totalPages = Math.min(MAX_BOOK_PAGES, Math.max(1, Math.ceil(total / limit)));

  let fallback: { raw: UpstreamHadith; page: number } | null = null;
  const inspect = (
    items: UpstreamHadith[],
    page: number,
  ): { raw: UpstreamHadith; page: number } | null => {
    for (const raw of items) {
      const parsed = parseStandardReference(raw);
      if (!parsed.number) continue;
      if (parsed.number === targetNumber) return { raw, page };
      if (!fallback && isUniqueSuffixFallback(parsed.number, targetNumber)) {
        fallback = { raw, page };
      }
    }
    return null;
  };

  const firstMatch = inspect(firstItems, 1);
  if (firstMatch) return firstMatch;
  if (totalPages <= 1) return fallback;

  const targetNumeric = leadingNumeric(targetNumber);
  let estimated = 1;
  if (
    book.startNumber != null &&
    book.endNumber != null &&
    book.endNumber > book.startNumber &&
    targetNumeric != null
  ) {
    const ratio = (targetNumeric - book.startNumber) / (book.endNumber - book.startNumber);
    estimated = Math.max(1, Math.min(totalPages, Math.floor(ratio * (totalPages - 1)) + 1));
  }

  const remaining: number[] = [];
  for (let page = 2; page <= totalPages; page += 1) remaining.push(page);
  remaining.sort((a, b) => Math.abs(a - estimated) - Math.abs(b - estimated) || a - b);

  for (let offset = 0; offset < remaining.length; offset += PAGE_FETCH_BATCH) {
    const batch = remaining.slice(offset, offset + PAGE_FETCH_BATCH);
    const settled = await Promise.allSettled(
      batch.map((page) => fetchBookPage(collectionKey, book.bookNumber, page)),
    );
    for (let i = 0; i < settled.length; i += 1) {
      const result = settled[i];
      const page = batch[i];
      if (result.status !== 'fulfilled') continue;
      const items = Array.isArray(result.value.data) ? result.value.data : [];
      const match = inspect(items, page);
      if (match) return match;
    }
  }

  return fallback;
}

interface ResolvedRef {
  record: NarrationRecord | null;
  note: string | null;
  failed: boolean;
  error?: unknown;
}

async function resolveKafelaRef(
  ref: ReferenceLookup,
  kind: 'reference' | 'enrichment',
): Promise<ResolvedRef> {
  const collectionKey = canonicalCollectionKey(ref.collectionKey);
  if (!collectionKey || !KAFELA_COLLECTION_KEYS.has(collectionKey)) {
    return {
      record: null,
      note: `Kafela API does not cover collection "${ref.collectionKey}".`,
      failed: false,
    };
  }
  const number = normalizeNumberKey(ref.hadithNumber);
  if (!number || !/^[0-9]+(?:\.[0-9]+)?[a-z]?$/.test(number)) {
    return {
      record: null,
      note: `Kafela lookup skipped unsupported hadith number "${ref.hadithNumber}" for ${collectionKey}.`,
      failed: false,
    };
  }

  try {
    const book = await resolveBookForReference(collectionKey, number);
    if (!book) {
      return {
        record: null,
        note: `Kafela could not locate a book containing ${collectionKey}:${number}.`,
        failed: false,
      };
    }
    const found = await findHadithInBook(collectionKey, book, number);
    if (!found) {
      return {
        record: null,
        note: `Kafela has no indexed hadith matching ${collectionKey}:${number} in "${book.name}".`,
        failed: false,
      };
    }
    const record = mapKafelaHadith(
      found.raw,
      collectionKey,
      {
        kind,
        providerLabel: kind === 'reference' ? 'reference lookup' : 'reference verification',
      },
      book.name,
    );
    if (!record) {
      return {
        record: null,
        note: `Kafela returned an unreadable record for ${collectionKey}:${number}.`,
        failed: false,
      };
    }
    return { record, note: null, failed: false };
  } catch (error) {
    const described = describeProviderError(error, `${PROVIDER_LABEL} reference lookup`);
    return {
      record: null,
      note: `Kafela reference lookup failed for ${collectionKey}:${number} — ${described.message}`,
      failed: true,
      error,
    };
  }
}

export async function lookupKafelaByRefs(
  refs: ReferenceLookup[],
  kind: 'reference' | 'enrichment' = 'enrichment',
  existingKeys: Set<string> = new Set(),
): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  const notes: string[] = [];
  const seen = new Set<string>();
  const targets: ReferenceLookup[] = [];

  for (const ref of refs) {
    const collectionKey = canonicalCollectionKey(ref.collectionKey);
    if (!collectionKey || !KAFELA_COLLECTION_KEYS.has(collectionKey)) continue;
    const number = normalizeNumberKey(ref.hadithNumber);
    if (!number) continue;
    const key = canonicalRefKey(collectionKey, number);
    if (!key || seen.has(key) || existingKeys.has(key)) continue;
    seen.add(key);
    targets.push({ ...ref, collectionKey, hadithNumber: number });
    if (targets.length >= MAX_LOOKUP_REFS) break;
  }

  if (targets.length === 0) {
    return {
      provider: 'kafela',
      label: PROVIDER_LABEL,
      status: 'no_results',
      message: 'No Kafela-compatible collection/number reference was available to look up.',
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      notes,
    };
  }

  const settled = await Promise.allSettled(
    targets.map((ref) => resolveKafelaRef(ref, kind)),
  );
  const records: NarrationRecord[] = [];
  let failures = 0;
  let firstError: unknown = null;
  settled.forEach((result, index) => {
    const ref = targets[index];
    if (result.status === 'fulfilled') {
      if (result.value.record) records.push(result.value.record);
      if (result.value.note) notes.push(result.value.note);
      if (result.value.failed) {
        failures += 1;
        if (!firstError) firstError = result.value.error;
      }
    } else {
      failures += 1;
      if (!firstError) firstError = result.reason;
      notes.push(
        `Kafela reference lookup failed for ${ref.collectionKey}:${ref.hadithNumber} — ${describeProviderError(result.reason, PROVIDER_LABEL).message}`,
      );
    }
  });

  let status: ProviderOutcome['status'] = records.length > 0 ? 'success' : 'no_results';
  let message =
    records.length > 0
      ? `Retrieved ${records.length} hadith record(s) by collection/number reference.`
      : `Kafela returned no record for the reference(s): ${targets
          .map((ref) => `${ref.collectionKey}:${ref.hadithNumber}`)
          .join(', ')}.`;
  if (records.length === 0 && failures === targets.length && firstError) {
    const described = describeProviderError(firstError, PROVIDER_LABEL);
    status = described.status;
    message = described.message;
  }

  return {
    provider: 'kafela',
    label: PROVIDER_LABEL,
    status,
    message,
    configured: true,
    docsUrl: DOCS_URL,
    records,
    rawResultCount: records.length,
    latencyMs: Date.now() - startedAt,
    notes: unique(notes),
  };
}

function isReferenceOnlyInput(input: ProviderSearchInput): boolean {
  if (!input.explicitReference) return false;
  const remaining = [...contentTokens(input.text)];
  for (const token of contentTokens(input.explicitReference.raw)) {
    const index = remaining.indexOf(token);
    if (index >= 0) remaining.splice(index, 1);
  }
  return remaining.length < 2;
}

export async function searchKafela(input: ProviderSearchInput): Promise<ProviderOutcome> {
  const startedAt = Date.now();

  if (input.explicitReference && isReferenceOnlyInput(input)) {
    const outcome = await lookupKafelaByRefs(
      [
        {
          collectionKey: input.explicitReference.collectionKey,
          hadithNumber: input.explicitReference.hadithNumber,
          referenceLabel: input.explicitReference.collectionName,
        },
      ],
      'reference',
    );
    return {
      ...outcome,
      latencyMs: Date.now() - startedAt,
      notes: unique([
        ...(outcome.notes || []),
        'Kafela API is a keyless public hadith API; lookup resolved the collection/book metadata before fetching the matching page.',
      ]),
    };
  }

  const query = truncateQuery(input.text, 300);
  try {
    const params = new URLSearchParams({ q: query });
    const response = await fetchKafelaJson<unknown>(
      `/search?${params.toString()}`,
      `${PROVIDER_LABEL} search`,
      Math.min(providerTimeoutMs(), 5000),
    );
    const rawItems = extractSearchItems(response);
    const records: NarrationRecord[] = [];
    rawItems.slice(0, MAX_SEARCH_RECORDS).forEach((raw, index) => {
      const record = mapKafelaHadith(
        raw,
        null,
        {
          kind: 'search',
          providerLabel: 'full-text search',
          rank: index + 1,
        },
      );
      if (record) records.push(record);
    });
    const notes: string[] = [
      'Kafela API is a keyless public hadith API serving collection, book, and hadith records.',
    ];
    if (rawItems.length === 0) {
      notes.push('Kafela search returned an empty result set.');
    }
    return {
      provider: 'kafela',
      label: PROVIDER_LABEL,
      status: records.length > 0 ? 'success' : 'no_results',
      message:
        records.length > 0
          ? `Returned ${records.length} raw search result(s) for ${input.language} query.`
          : 'No Kafela search results returned.',
      configured: true,
      docsUrl: DOCS_URL,
      records,
      rawResultCount: records.length,
      latencyMs: Date.now() - startedAt,
      notes: unique(notes),
    };
  } catch (error) {
    const described = describeProviderError(error, `${PROVIDER_LABEL} search`);
    return {
      provider: 'kafela',
      label: PROVIDER_LABEL,
      status: 'success',
      message:
        'Kafela full-text search is unavailable upstream; awaiting any collection/number reference for Kafela reference verification.',
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      pendingReferenceLookup: true,
      notes: unique([
        `Kafela full-text search is currently unavailable upstream (${described.message}); Kafela reference lookup remains enabled.`,
      ]),
    };
  }
}

export function finalizePendingKafela(outcome: ProviderOutcome): ProviderOutcome {
  if (!outcome.pendingReferenceLookup) return outcome;
  return {
    ...outcome,
    pendingReferenceLookup: false,
    status: 'no_results',
    message:
      'Kafela full-text search was unavailable upstream and no collection/number reference was identified for Kafela reference verification.',
  };
}
