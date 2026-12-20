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
  extractCollectionFromReference,
  extractNumberFromReference,
} from '../normalize-text';
import {
  describeProviderError,
  fetchJson,
  ProviderRequestError,
} from './http';

const PROVIDER_LABEL = 'Madeenan';
const DOCS_URL = 'https://madeenan.com/hadith-api';
const DEFAULT_BASE_URL = 'https://api.madeenan.com';

const REPORT_SLUGS = new Set(['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah']);

interface MadeenanGradeItem {
  name?: string | null;
  grade?: string | null;
}

interface MadeenanMetadata {
  grade?: string | null;
  grades?: MadeenanGradeItem[] | null;
  matn_ar?: string | null;
  matn_en?: string | null;
  isnad_ar?: string | null;
  isnad_en?: string | null;
  book_name?: string | null;
  source_book?: string | null;
  chapter_name?: string | null;
  grade_bucket?: string | null;
  grade_source?: string | null;
  collection_name?: string | null;
  collection_slug?: string | null;
  hadith_number?: string | number | null;
  hadith_number_int?: number | null;
  book_number?: string | number | null;
  narrator?: string | null;
}

interface MadeenanItem {
  id?: string | null;
  type?: string | null;
  ref?: string | null;
  reference?: string | null;
  title?: string | null;
  arabic?: string | null;
  translation?: string | null;
  transliteration?: string | null;
  excerpt?: string | null;
  grade?: string | null;
  score?: number | null;
  collection_slug?: string | null;
  narrator?: string | null;
  edition?: { collection?: string | null } | null;
  metadata?: MadeenanMetadata | null;
}

interface MadeenanSearchResponse {
  results?: {
    hadith?: MadeenanItem[];
  };
  request_id?: string;
}

interface MadeenanQuoteMatch {
  match_type?: string | null;
  confidence?: number | null;
  matched_excerpt?: string | null;
  source?: MadeenanItem | null;
  related_sources?: Array<{
    relation_type?: string | null;
    source?: MadeenanItem | null;
  }> | null;
}

interface MadeenanQuoteResponse {
  matches?: MadeenanQuoteMatch[] | null;
  no_match?: boolean | null;
}

function baseUrl(): string {
  return (process.env.MADEENAN_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function apiKey(): string | null {
  const key = process.env.MADEENAN_API_KEY?.trim();
  return key ? key : null;
}

function authHeaders(): Record<string, string> {
  const key = apiKey();
  return key ? { 'X-Madeenan-API-Key': key } : {};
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

function parseMadeenanItem(item: MadeenanItem, match: ProviderMatchMeta): NarrationRecord {
  const meta = item.metadata || {};
  const rawRef = item.ref || item.reference || item.title || null;
  const rawCollection = meta.collection_slug || item.collection_slug || item.edition?.collection || null;
  const collectionKey =
    (rawCollection ? canonicalCollectionKey(rawCollection) : null) ||
    extractCollectionFromReference(rawRef);
  const collection =
    collectionDisplayName(collectionKey) ||
    meta.collection_name?.trim() ||
    item.edition?.collection?.trim() ||
    null;

  const rawNumber =
    meta.hadith_number != null && String(meta.hadith_number).trim()
      ? String(meta.hadith_number).trim()
      : meta.hadith_number_int != null
        ? String(meta.hadith_number_int)
        : extractNumberFromReference(rawRef);
  const hadithNumber = rawNumber ? rawNumber.replace(/^0+(?=\d)/, '') : null;
  const reference =
    item.reference?.trim() ||
    item.ref?.trim() ||
    (collection && hadithNumber ? `${collection} ${hadithNumber}` : null);

  const bookName = meta.book_name?.trim() || null;
  const chapterName = meta.chapter_name?.trim() || null;
  const chapter = chapterName && chapterName !== bookName ? chapterName : null;

  const arabic = item.arabic?.trim() || meta.matn_ar?.trim() || null;
  const matnArabic = meta.matn_ar?.trim() || null;
  const english = item.translation?.trim() || meta.matn_en?.trim() || null;

  const grades: GradeReport[] = [];
  if (Array.isArray(meta.grades)) {
    for (const gradeItem of meta.grades) {
      if (!gradeItem?.grade) continue;
      grades.push({
        grade: gradeItem.grade,
        gradedBy: gradeItem.name || null,
        provider: 'madeenan',
        sourceName: meta.collection_name || collection,
      });
    }
  }
  const gradeSummary = item.grade?.trim() || meta.grade?.trim() || null;
  if (grades.length === 0 && gradeSummary) {
    grades.push({
      grade: gradeSummary,
      gradedBy: meta.grade_source?.trim() || null,
      provider: 'madeenan',
      sourceName: meta.collection_name || collection,
    });
  }

  const related: RelatedNarration[] = [];
  const hasArabic = Boolean(arabic || matnArabic);
  const textAvailability: NarrationRecord['textAvailability'] =
    hasArabic && english ? 'full' : hasArabic || english ? 'partial' : 'reference_only';

  const canLinkReport =
    collectionKey && REPORT_SLUGS.has(collectionKey) && hadithNumber && /^[0-9]+[a-zA-Z]?$/.test(hadithNumber);
  const providerUrl = canLinkReport
    ? `${baseUrl()}/v1/hadith/${collectionKey}/${encodeURIComponent(hadithNumber as string)}`
    : null;

  return {
    id: `madeenan:${item.id || `${collectionKey || 'record'}:${hadithNumber || reference || Math.random().toString(36).slice(2)}`}`,
    provider: 'madeenan',
    providerRecordId: item.id || `${collectionKey || 'record'}-${hadithNumber || reference || 'unknown'}`,
    providerUrl,
    collection,
    collectionKey: collectionKey || null,
    book: bookName,
    chapter,
    hadithNumber,
    reference,
    arabic,
    matnArabic,
    english,
    narrator: item.narrator?.trim() || meta.narrator?.trim() || null,
    grades: dedupeGrades(grades),
    gradeSummary,
    explanation: null,
    attribution: unique([
      'Madeenan Hadith API',
      collection ? `Source edition: ${collection}` : null,
    ]),
    licenseNotes: [],
    textAvailability,
    match,
    related,
    matchedExcerpt: null,
  };
}

function parseRelatedSources(match: MadeenanQuoteMatch): RelatedNarration[] {
  if (!Array.isArray(match.related_sources)) return [];
  const related: RelatedNarration[] = [];
  for (const relatedSource of match.related_sources.slice(0, 4)) {
    const source = relatedSource.source;
    if (!source) continue;
    const sourceMeta = source.metadata || {};
    const rawRef = source.ref || source.reference || null;
    const collectionKey =
      (sourceMeta.collection_slug ? canonicalCollectionKey(sourceMeta.collection_slug) : null) ||
      extractCollectionFromReference(rawRef);
    const collection = collectionDisplayName(collectionKey) || sourceMeta.collection_name?.trim() || null;
    const hadithNumber =
      sourceMeta.hadith_number != null
        ? String(sourceMeta.hadith_number)
        : extractNumberFromReference(rawRef);
    const reference = rawRef || (collection && hadithNumber ? `${collection} ${hadithNumber}` : null);
    if (!reference) continue;
    related.push({
      reference,
      grade: source.grade?.trim() || sourceMeta.grade?.trim() || null,
      relation: relatedSource.relation_type || 'related narration',
    });
  }
  return related;
}

export async function searchMadeenan(input: ProviderSearchInput): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  const text = input.text.trim();
  const notes: string[] = [];
  const headers = authHeaders();
  if (!apiKey()) {
    notes.push(
      "MADEENAN_API_KEY is not set; requests use Madeenan's anonymous free tier, which is limited per the provider's current plan (documented as 10 searches/day). Set a key to raise limits.",
    );
  }
  notes.push("Gradings are reported by Madeenan from the source edition; they are not Madeenan's own ruling.");

  const searchUrl = `${baseUrl()}/v1/search?${new URLSearchParams({
    q: text,
    indexes: 'hadith',
    limit_per_source: '8',
  }).toString()}`;

  const searchTask = fetchJson<MadeenanSearchResponse>(searchUrl, {
    providerLabel: `${PROVIDER_LABEL} search`,
    headers,
  });

  const quoteEligible = text.length >= 8 && text.length <= 2000;
  if (!quoteEligible) {
    notes.push('Madeenan quote-search accepts 8–2000 characters; it was skipped for this query.');
  }
  const quoteTask: Promise<MadeenanQuoteResponse | null> = quoteEligible
    ? fetchJson<MadeenanQuoteResponse>(`${baseUrl()}/v1/quote-search`, {
        providerLabel: `${PROVIDER_LABEL} quote search`,
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, indexes: ['hadith'] }),
      })
    : Promise.resolve(null);

  const [searchSettled, quoteSettled] = await Promise.allSettled([searchTask, quoteTask]);

  const records: NarrationRecord[] = [];
  let rawSearchCount = 0;
  let rawQuoteCount = 0;
  let searchError: unknown = null;
  let quoteError: unknown = null;

  if (searchSettled.status === 'fulfilled') {
    const items = Array.isArray(searchSettled.value.results?.hadith)
      ? searchSettled.value.results.hadith
      : [];
    rawSearchCount = items.length;
    items.forEach((item, index) => {
      records.push(
        parseMadeenanItem(item, {
          kind: 'search',
          providerScore: typeof item.score === 'number' ? item.score : null,
          providerLabel: 'search relevance',
          rank: index + 1,
        }),
      );
    });
  } else {
    searchError = searchSettled.reason;
  }

  if (quoteSettled.status === 'fulfilled') {
    if (quoteSettled.value) {
      const matches = Array.isArray(quoteSettled.value.matches) ? quoteSettled.value.matches : [];
      rawQuoteCount = matches.length;
      matches.slice(0, 6).forEach((quoteMatch) => {
        const source = quoteMatch.source;
        if (!source) return;
        const record = parseMadeenanItem(source, {
          kind: 'quote',
          providerScore:
            typeof quoteMatch.confidence === 'number' ? quoteMatch.confidence : null,
          providerLabel: quoteMatch.match_type || 'wording match',
        });
        record.related = parseRelatedSources(quoteMatch);
        record.matchedExcerpt = quoteMatch.matched_excerpt?.trim() || null;
        records.push(record);
      });
    }
  } else {
    quoteError = quoteSettled.reason;
  }

  const rawResultCount = rawSearchCount + rawQuoteCount;

  const errors: unknown[] = [];
  if (searchSettled.status === 'rejected') errors.push(searchError);
  if (quoteSettled.status === 'rejected') errors.push(quoteError);

  if (records.length === 0 && errors.length > 0) {
    const prioritized =
      errors.find(
        (error) =>
          error instanceof ProviderRequestError &&
          (error.kind === 'auth' || error.kind === 'rate_limit' || error.kind === 'timeout'),
      ) || errors[0];
    const described = describeProviderError(prioritized, PROVIDER_LABEL);
    return {
      provider: 'madeenan',
      label: PROVIDER_LABEL,
      status: described.status,
      message: described.message,
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount,
      latencyMs: Date.now() - startedAt,
      notes: [...notes, ...described.notes],
    };
  }

  if (searchSettled.status === 'rejected') {
    notes.push(`${describeProviderError(searchError, 'Madeenan search').message}`);
  }
  if (quoteSettled.status === 'rejected') {
    notes.push(`${describeProviderError(quoteError, 'Madeenan quote search').message}`);
  }

  return {
    provider: 'madeenan',
    label: PROVIDER_LABEL,
    status: records.length > 0 ? 'success' : 'no_results',
    message:
      records.length > 0
        ? `Returned ${rawSearchCount} search result(s) and ${rawQuoteCount} quote-search match(es).`
        : 'No search results or quote-search matches returned.',
    configured: true,
    docsUrl: DOCS_URL,
    records,
    rawResultCount,
    latencyMs: Date.now() - startedAt,
    notes,
  };
}

export async function enrichMadeenanByReferences(
  refs: ReferenceLookup[],
  existingKeys: Set<string>,
): Promise<{ records: NarrationRecord[]; notes: string[] }> {
  const notes: string[] = [];
  const seen = new Set<string>();
  const targets: ReferenceLookup[] = [];

  for (const ref of refs) {
    const key = canonicalRefKey(ref.collectionKey, ref.hadithNumber);
    if (!key || seen.has(key) || existingKeys.has(key)) continue;
    if (!REPORT_SLUGS.has(ref.collectionKey)) continue;
    if (!/^[0-9]+[a-zA-Z]?$/.test(ref.hadithNumber)) continue;
    seen.add(key);
    targets.push(ref);
    if (targets.length >= 3) break;
  }

  if (targets.length === 0) return { records: [], notes };
  const headers = authHeaders();

  const results = await Promise.allSettled(
    targets.map(async (ref) => {
      const url = `${baseUrl()}/v1/hadith/${ref.collectionKey}/${encodeURIComponent(ref.hadithNumber)}`;
      const response = await fetchJson<MadeenanItem>(url, {
        providerLabel: `${PROVIDER_LABEL} report lookup`,
        headers,
      });
      return parseMadeenanItem(response, {
        kind: 'enrichment',
        providerLabel: 'reference lookup',
      });
    }),
  );

  const records: NarrationRecord[] = [];
  results.forEach((result, index) => {
    const ref = targets[index];
    if (result.status === 'fulfilled') {
      records.push(result.value);
    } else {
      const error = result.reason;
      const isNotFound =
        error instanceof ProviderRequestError && error.status === 404;
      if (isNotFound) {
        notes.push(`Madeenan has no report for ${ref.collectionKey}:${ref.hadithNumber}.`);
      } else {
        notes.push(
          `Madeenan report lookup failed for ${ref.collectionKey}:${ref.hadithNumber} — ${describeProviderError(error, PROVIDER_LABEL).message}`,
        );
      }
    }
  });

  return { records, notes };
}
