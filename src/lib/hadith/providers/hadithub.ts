import type {
  GradeReport,
  NarrationRecord,
  ProviderMatchMeta,
  ProviderOutcome,
  ProviderSearchInput,
  ReferenceLookup,
  RelatedNarration,
} from '../types';
import {
  canonicalCollectionKey,
  canonicalRefKey,
  collectionDisplayName,
  languageLabel,
} from '../normalize-text';
import {
  describeProviderError,
  fetchJson,
  truncateQuery,
} from './http';

const PROVIDER_LABEL = 'HaditHub';
const DOCS_URL = 'https://hadithub.com/developers';
const DEFAULT_BASE_URL = 'https://hadithub.com/api/v1';

const ENRICHABLE_COLLECTIONS = new Set([
  'bukhari',
  'muslim',
  'abudawud',
  'tirmidhi',
  'nasai',
  'ibnmajah',
  'malik',
  'ahmad',
]);

interface HadithubSource {
  key?: string | null;
  name?: string | null;
  ref?: string | null;
  url?: string | null;
  access?: string | null;
  license?: string | null;
  attribution?: string | null;
}

interface HadithubBook {
  key?: string | null;
  name?: string | null;
  ref?: string | null;
  chapter?: string | null;
}

interface HadithubGrade {
  text?: string | null;
  level?: string | null;
  level_ar?: string | null;
  attribution_type?: string | null;
  graded_by?: string | null;
}

interface HadithubGradeItem {
  scholar?: string | null;
  grade?: string | null;
  level?: string | null;
  is_main?: boolean;
}

interface HadithubTranslation {
  locale?: string;
  origin?: string;
  provider?: string;
  reviewed?: boolean;
  available?: boolean;
  title?: string | null;
  text?: string | null;
  intro?: string | null;
  attribution?: string | null;
  grade?: string | null;
  explanation?: string | null;
  has_explanation?: boolean;
}

interface HadithubSimilarVersion {
  id?: number;
  slug?: string | null;
  url?: string | null;
  source?: HadithubSource;
  text_ar?: string | null;
  book?: HadithubBook;
  grade?: HadithubGrade;
  narrator?: string | null;
  muhaddith?: string | null;
  graded_by?: string | null;
  translation?: HadithubTranslation | null;
}

interface HadithubItem {
  id: number;
  slug?: string | null;
  url?: string | null;
  source?: HadithubSource;
  content?: {
    available?: boolean;
    reason?: string | null;
  } | null;
  text_ar?: string | null;
  matn_ar?: string | null;
  narrator?: string | null;
  muhaddith?: string | null;
  book?: HadithubBook | null;
  grade?: HadithubGrade | null;
  grades?: HadithubGradeItem[] | null;
  translations?: HadithubTranslation[] | null;
  explanation?: HadithubTranslation | string | null;
  similar?: HadithubSimilarVersion[] | null;
}

interface HadithubSearchResponse {
  data?: HadithubItem[];
  meta?: {
    total?: number;
    attribution?: Array<{ source?: string; text?: string; license?: string }>;
  };
}

interface HadithubDetailResponse {
  data?: HadithubItem;
  meta?: {
    attribution?: Array<{ source?: string; text?: string; license?: string }>;
  };
}

interface HadithubSimilarResponse {
  data?: HadithubSimilarVersion[];
}

function baseUrl(): string {
  return (process.env.HADITHUB_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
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
    if (!item.grade) continue;
    const key = `${(item.gradedBy || '').toLowerCase()}|${item.grade.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function resolveCollectionAndNumber(item: HadithubItem): {
  collection: string | null;
  collectionKey: string | null;
  hadithNumber: string | null;
  reference: string | null;
  book: string | null;
  chapter: string | null;
} {
  const source = item.source || {};
  const book = item.book || {};
  const sourceKey = (source.key || '').toLowerCase();

  let collectionKey: string | null = null;
  let hadithNumber: string | null = book.ref ? String(book.ref).trim() : null;

  const colonRef = typeof source.ref === 'string' ? source.ref.match(/^([A-Za-z]+):(.+)$/) : null;
  if (colonRef) {
    const prefixKey = canonicalCollectionKey(colonRef[1]);
    if (prefixKey && collectionDisplayName(prefixKey)) {
      collectionKey = prefixKey;
      if (!hadithNumber) hadithNumber = colonRef[2].trim();
    }
  }
  if (!collectionKey && book.key) {
    const bookKey = canonicalCollectionKey(book.key);
    if (bookKey && collectionDisplayName(bookKey)) collectionKey = bookKey;
  }

  if (sourceKey === 'hadeethenc' && !collectionKey) {
    const hadithNumberFromSource = source.ref ? String(source.ref).trim() : null;
    return {
      collection: 'HadeethEnc',
      collectionKey: null,
      hadithNumber: hadithNumberFromSource,
      reference: hadithNumberFromSource ? `HadeethEnc ${hadithNumberFromSource}` : null,
      book: book.name || null,
      chapter: book.chapter || null,
    };
  }

  const display =
    collectionDisplayName(collectionKey) ||
    (sourceKey === 'sunnah' ? 'Sunnah.com' : null) ||
    book.name?.trim() ||
    source.name?.trim() ||
    null;
  const reference =
    display && hadithNumber
      ? `${display} ${hadithNumber}`
      : book.name && book.ref
        ? `${book.name} ${book.ref}`
        : source.ref
          ? `${source.name || 'HaditHub'} ${source.ref}`
          : null;

  return {
    collection: display,
    collectionKey,
    hadithNumber,
    reference,
    book: book.chapter?.trim() || null,
    chapter: book.chapter?.trim() || null,
  };
}

function parseExplanation(item: HadithubItem, english: string | null): string | null {
  const explanation = item.explanation;
  if (!explanation) return null;
  if (typeof explanation === 'string') return explanation.trim() || null;
  if (explanation.available === false) return null;
  const commentary = explanation.explanation?.trim();
  if (commentary) return commentary;
  const text = explanation.text?.trim();
  if (text && text !== english) return text;
  return null;
}

function parseRelatedVersions(versions: HadithubSimilarVersion[] | null | undefined): RelatedNarration[] {
  if (!Array.isArray(versions)) return [];
  const result: RelatedNarration[] = [];
  for (const version of versions.slice(0, 4)) {
    const source = version.source || {};
    const book = version.book || {};
    const colonRef = typeof source.ref === 'string' ? source.ref.match(/^([A-Za-z]+):(.+)$/) : null;
    let collectionKey = book.key ? canonicalCollectionKey(book.key) : null;
    let hadithNumber = book.ref ? String(book.ref).trim() : null;
    if (colonRef) {
      const prefixKey = canonicalCollectionKey(colonRef[1]);
      if (prefixKey && collectionDisplayName(prefixKey)) {
        collectionKey = collectionKey || prefixKey;
        hadithNumber = hadithNumber || colonRef[2].trim();
      }
    }
    const collection = collectionDisplayName(collectionKey || null) || book.name || source.name || null;
    const reference = collection && hadithNumber ? `${collection} ${hadithNumber}` : null;
    const english = version.translation?.text?.trim();
    if (!reference && !english) continue;
    result.push({
      reference,
      english: english ? (english.length > 220 ? `${english.slice(0, 217)}…` : english) : null,
      grade: version.grade?.text || null,
      gradedBy: version.grade?.graded_by || version.graded_by || null,
      url: version.url || null,
      relation: 'HaditHub similar version',
    });
  }
  return result;
}

function parseHadithubItem(
  item: HadithubItem,
  match: ProviderMatchMeta,
): NarrationRecord {
  const source = item.source || {};
  const resolved = resolveCollectionAndNumber(item);

  const englishTranslation = Array.isArray(item.translations)
    ? item.translations.find((translation) => translation.locale === 'en')
    : undefined;
  const english =
    englishTranslation && englishTranslation.available !== false
      ? englishTranslation.text?.trim() || null
      : null;

  const arabic = item.text_ar?.trim() || null;
  const matnArabic = item.matn_ar?.trim() || null;

  const grades: GradeReport[] = [];
  if (Array.isArray(item.grades)) {
    for (const gradeItem of item.grades) {
      if (!gradeItem?.grade) continue;
      grades.push({
        grade: gradeItem.grade,
        gradedBy: gradeItem.scholar || null,
        provider: 'hadithub',
        sourceName: source.name || 'HaditHub',
      });
    }
  }
  if (item.grade?.text) {
    grades.push({
      grade: item.grade.text,
      gradedBy: item.grade.graded_by || item.muhaddith || null,
      provider: 'hadithub',
      sourceName: source.name || 'HaditHub',
    });
  }

  const attribution = unique([
    source.attribution,
    source.name && source.key ? `${source.name} via HaditHub` : 'HaditHub API',
  ]);
  const licenseNotes: string[] = [];
  if (source.license) licenseNotes.push(source.license);
  if (source.access && source.access !== 'full') {
    licenseNotes.push('Reference only — the source does not permit full-text redistribution.');
  }
  if (item.content && item.content.available === false) {
    licenseNotes.push(
      item.content.reason
        ? `Full text not served: ${item.content.reason}`
        : 'Full text not served for this source; reference metadata only.',
    );
  }

  const hasArabic = Boolean(arabic || matnArabic);
  const textAvailability: NarrationRecord['textAvailability'] =
    item.content?.available === false || (!hasArabic && !english)
      ? 'reference_only'
      : hasArabic && english
        ? 'full'
        : 'partial';

  return {
    id: `hadithub:${item.id}`,
    provider: 'hadithub',
    providerRecordId: String(item.id),
    providerUrl: item.url || (item.slug ? `https://hadithub.com/hadith/${item.slug}` : null),
    collection: resolved.collection,
    collectionKey: resolved.collectionKey,
    book: resolved.book,
    chapter: resolved.chapter,
    hadithNumber: resolved.hadithNumber,
    reference: resolved.reference,
    arabic,
    matnArabic,
    english,
    narrator: item.narrator?.trim() || null,
    grades: dedupeGrades(grades),
    gradeSummary: item.grade?.text || null,
    explanation: parseExplanation(item, english),
    attribution,
    licenseNotes: unique(licenseNotes),
    textAvailability,
    match,
    related: parseRelatedVersions(item.similar),
    matchedExcerpt: null,
  };
}

export async function searchHadithub(input: ProviderSearchInput): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  const notes: string[] = [];

  try {
    const query = truncateQuery(input.text, 200);
    if (query.length < input.text.trim().length) {
      notes.push('HaditHub search accepts 2–200 characters; the query was truncated for this provider.');
    }
    const params = new URLSearchParams({
      q: query,
      per_page: '15',
      page: '1',
      lang: 'en',
      include: 'translations,explanation',
    });
    const response = await fetchJson<HadithubSearchResponse>(`${baseUrl()}/search?${params.toString()}`, {
      providerLabel: PROVIDER_LABEL,
    });
    const items = Array.isArray(response.data) ? response.data : [];
    const records = items.map((item, index) =>
      parseHadithubItem(item, {
        kind: 'search',
        providerLabel: 'full-text search',
        rank: index + 1,
      }),
    );

    notes.push('HaditHub is a public, keyless API (60 requests/minute, 10,000/day per IP).');

    return {
      provider: 'hadithub',
      label: PROVIDER_LABEL,
      status: records.length > 0 ? 'success' : 'no_results',
      message:
        records.length > 0
          ? `Returned ${records.length} raw search result(s) for ${languageLabel(input.language)} query.`
          : 'No raw search results returned.',
      configured: true,
      docsUrl: DOCS_URL,
      records,
      rawResultCount: records.length,
      latencyMs: Date.now() - startedAt,
      notes,
    };
  } catch (error) {
    const described = describeProviderError(error, PROVIDER_LABEL);
    return {
      provider: 'hadithub',
      label: PROVIDER_LABEL,
      status: described.status,
      message: described.message,
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      notes: described.notes,
    };
  }
}

export async function enrichHadithubByReferences(
  refs: ReferenceLookup[],
  existingKeys: Set<string>,
): Promise<{ records: NarrationRecord[]; notes: string[] }> {
  const notes: string[] = [];
  const seen = new Set<string>();
  const targets: ReferenceLookup[] = [];

  for (const ref of refs) {
    const key = canonicalRefKey(ref.collectionKey, ref.hadithNumber);
    if (!key || seen.has(key) || existingKeys.has(key)) continue;
    if (!ENRICHABLE_COLLECTIONS.has(ref.collectionKey)) continue;
    seen.add(key);
    targets.push(ref);
    if (targets.length >= 4) break;
  }

  if (targets.length === 0) return { records: [], notes };

  const results = await Promise.allSettled(
    targets.map(async (ref, index) => {
      const slug = `${ref.collectionKey}-${ref.hadithNumber.toLowerCase()}`;
      const detailUrl = `${baseUrl()}/hadiths/${encodeURIComponent(slug)}?lang=en&include=translations,explanation`;
      const response = await fetchJson<HadithubDetailResponse>(detailUrl, {
        providerLabel: PROVIDER_LABEL,
      });
      if (!response.data) return null;
      const record = parseHadithubItem(response.data, {
        kind: 'enrichment',
        providerLabel: 'reference lookup',
      });

      if (index === 0) {
        try {
          const similarResponse = await fetchJson<HadithubSimilarResponse>(
            `${baseUrl()}/hadiths/${encodeURIComponent(slug)}/similar?lang=en`,
            { providerLabel: PROVIDER_LABEL },
          );
          const related = parseRelatedVersions(similarResponse.data);
          if (related.length > 0) record.related = related;
        } catch {
          // Similar narrations are supplementary; ignore failures here.
        }
      }
      return record;
    }),
  );

  const records: NarrationRecord[] = [];
  results.forEach((result, index) => {
    const ref = targets[index];
    if (result.status === 'fulfilled') {
      if (result.value) {
        records.push(result.value);
      } else {
        notes.push(`HaditHub returned no record for ${ref.collectionKey}:${ref.hadithNumber}.`);
      }
    } else {
      const error = result.reason;
      const isNotFound =
        error &&
        typeof error === 'object' &&
        'status' in error &&
        (error as { status?: number | null }).status === 404;
      if (isNotFound) {
        notes.push(`HaditHub has no indexed record for ${ref.collectionKey}:${ref.hadithNumber}.`);
      } else {
        const described = describeProviderError(error, PROVIDER_LABEL);
        notes.push(`HaditHub enrichment failed for ${ref.collectionKey}:${ref.hadithNumber} — ${described.message}`);
      }
    }
  });

  return { records, notes };
}
