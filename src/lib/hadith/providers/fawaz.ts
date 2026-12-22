import type {
  GradeReport,
  NarrationRecord,
  ProviderMatchMeta,
  ProviderOutcome,
  ProviderSearchInput,
  QueryLanguage,
  ReferenceLookup,
} from '../types';
import {
  canonicalCollectionKey,
  canonicalRefKey,
  contentTokens,
  normalizeText,
} from '../normalize-text';
import {
  ProviderRequestError,
  describeProviderError,
  fetchJson,
  providerTimeoutMs,
  truncateQuery,
} from './http';
import {
  arabicNumberToStandard,
  normalizeStandardMuslimRef,
  primeMuslimNumberMaps,
  standardMuslimToSource,
} from './muslim-numbering';

const PROVIDER_LABEL = 'Fawaz Ahmed Hadith API';
const DOCS_URL = 'https://github.com/fawazahmed0/hadith-api';
const DEFAULT_BASE_URL = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';
const MAX_SEARCH_RECORDS = 15;
const MAX_ENRICHMENT_REFS = 4;
const MIN_COVERAGE = 0.34;

interface FawazCollectionConfig {
  slug: string;
  collectionKey: string;
  collectionName: string;
}

const FAWAZ_COLLECTIONS: FawazCollectionConfig[] = [
  { slug: 'bukhari', collectionKey: 'bukhari', collectionName: 'Sahih al-Bukhari' },
  { slug: 'muslim', collectionKey: 'muslim', collectionName: 'Sahih Muslim' },
  { slug: 'abudawud', collectionKey: 'abudawud', collectionName: 'Sunan Abu Dawud' },
  { slug: 'tirmidhi', collectionKey: 'tirmidhi', collectionName: "Jami' at-Tirmidhi" },
  { slug: 'nasai', collectionKey: 'nasai', collectionName: "Sunan an-Nasa'i" },
  { slug: 'ibnmajah', collectionKey: 'ibnmajah', collectionName: 'Sunan Ibn Majah' },
  { slug: 'malik', collectionKey: 'malik', collectionName: 'Muwatta Malik' },
  { slug: 'nawawi', collectionKey: 'nawawi40', collectionName: 'Forty Hadith of an-Nawawi' },
  { slug: 'qudsi', collectionKey: 'qudsi40', collectionName: 'Forty Hadith Qudsi' },
  { slug: 'dehlawi', collectionKey: 'dehlawi', collectionName: 'Forty Hadith of Shah Waliullah Dehlawi' },
];

const COLLECTION_BY_KEY = new Map<string, FawazCollectionConfig>();
for (const config of FAWAZ_COLLECTIONS) {
  COLLECTION_BY_KEY.set(config.collectionKey, config);
}
COLLECTION_BY_KEY.set('nawawi', COLLECTION_BY_KEY.get('nawawi40') as FawazCollectionConfig);
COLLECTION_BY_KEY.set('qudsi', COLLECTION_BY_KEY.get('qudsi40') as FawazCollectionConfig);

interface FawazGrade {
  name?: string | null;
  grade?: string | null;
}

interface FawazReference {
  book?: string | number | null;
  hadith?: string | number | null;
}

interface FawazRawHadith {
  hadithnumber?: string | number | null;
  arabicnumber?: string | number | null;
  text?: string | null;
  grades?: FawazGrade[] | null;
  reference?: FawazReference | null;
}

interface FawazSectionRange {
  hadithnumber_first?: number | string | null;
  hadithnumber_last?: number | string | null;
}

interface FawazMetadata {
  name?: string | null;
  sections?: Record<string, string> | null;
  section?: Record<string, string> | null;
  section_detail?: Record<string, FawazSectionRange> | null;
  section_details?: Record<string, FawazSectionRange> | null;
}

interface FawazEdition {
  metadata?: FawazMetadata | null;
  hadiths?: FawazRawHadith[] | null;
}

interface FawazIndexRecord {
  record: NarrationRecord;
  arabicNorm: string;
  englishNorm: string;
  textLength: number;
}

interface FawazIndex {
  records: FawazIndexRecord[];
  byRef: Map<string, FawazIndexRecord>;
  warnings: string[];
}

interface FawazGlobalState {
  editions?: Map<string, Promise<FawazEdition>>;
  index?: FawazIndex | null;
  indexPromise?: Promise<FawazIndex> | null;
}

const globalForFawaz = globalThis as unknown as {
  __mizanFawazState?: FawazGlobalState;
};

function state(): FawazGlobalState {
  if (!globalForFawaz.__mizanFawazState) {
    globalForFawaz.__mizanFawazState = {
      editions: new Map(),
      index: null,
      indexPromise: null,
    };
  }
  if (!globalForFawaz.__mizanFawazState.editions) {
    globalForFawaz.__mizanFawazState.editions = new Map();
  }
  return globalForFawaz.__mizanFawazState;
}

function baseUrl(): string {
  return (process.env.FAWAZ_HADITH_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function configForCollection(value: string | null | undefined): FawazCollectionConfig | null {
  if (!value) return null;
  const canonical = canonicalCollectionKey(value) || value;
  return COLLECTION_BY_KEY.get(canonical) || COLLECTION_BY_KEY.get(value) || null;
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

function mapGrades(
  rawGrades: FawazGrade[] | null | undefined,
  sourceName: string,
): GradeReport[] {
  if (!Array.isArray(rawGrades)) return [];
  const grades: GradeReport[] = [];
  for (const raw of rawGrades) {
    const grade = raw?.grade?.trim();
    if (!grade) continue;
    grades.push({
      grade,
      gradedBy: raw?.name?.trim() || null,
      provider: 'fawaz',
      sourceName,
    });
  }
  return dedupeGrades(grades);
}

function extractNarrator(english: string | null): string | null {
  if (!english) return null;
  const match = english.match(/^Narrated\s+([^:]{2,90}):/i);
  return match ? match[1].trim() : null;
}

function resolveBookName(
  sections: Record<string, string> | null | undefined,
  reference: FawazReference | null | undefined,
  fallbackSections?: Record<string, string> | null,
): string | null {
  const bookKey = reference?.book != null ? String(reference.book) : null;
  if (!bookKey) return null;
  const fromSections = sections?.[bookKey] || fallbackSections?.[bookKey];
  if (fromSections?.trim()) return fromSections.trim();
  return null;
}

function toFallbackNumber(raw: FawazRawHadith | null | undefined, fallback: string): string {
  const value = raw?.hadithnumber;
  if (value != null && String(value).trim()) return String(value).trim();
  return fallback;
}

function buildRecord(args: {
  config: FawazCollectionConfig;
  number: string;
  sourceNumber?: string;
  english: string | null;
  arabic: string | null;
  grades: GradeReport[];
  book: string | null;
  chapter: string | null;
  match: ProviderMatchMeta;
  languageForUrl: 'eng' | 'ara';
}): NarrationRecord {
  const { config, number, english, arabic, match } = args;
  const sourceNumber = args.sourceNumber || number;
  const grades = dedupeGrades(args.grades);
  const gradeSummary =
    grades.length > 0
      ? grades
          .map((grade) => `${grade.grade}${grade.gradedBy ? ` — ${grade.gradedBy}` : ''}`)
          .join('; ')
      : null;
  const reference = `${config.collectionName} ${number}`;
  const availability: NarrationRecord['textAvailability'] =
    english && arabic ? 'full' : english || arabic ? 'partial' : 'reference_only';

  return {
    id: `fawaz:${config.collectionKey}:${number}`,
    provider: 'fawaz',
    providerRecordId: `${config.collectionKey}:${number}`,
    providerUrl: `${baseUrl()}/editions/${args.languageForUrl}-${config.slug}/${encodeURIComponent(sourceNumber)}.min.json`,
    collection: config.collectionName,
    collectionKey: config.collectionKey,
    book: args.book,
    chapter: args.chapter,
    hadithNumber: number,
    reference,
    arabic,
    matnArabic: null,
    english,
    narrator: extractNarrator(english),
    grades,
    gradeSummary,
    explanation: null,
    attribution: ['Fawaz Ahmed Hadith API (fawazahmed0/hadith-api via jsDelivr)'],
    licenseNotes: ['Fawaz Ahmed Hadith API dataset is released into the public domain (Unlicense).'],
    textAvailability: availability,
    match,
    related: [],
    matchedExcerpt: null,
  };
}

function editionCache(): Map<string, Promise<FawazEdition>> {
  return state().editions as Map<string, Promise<FawazEdition>>;
}

function fawazFileTimeoutMs(): number {
  return Math.min(providerTimeoutMs(), 15000);
}

async function fetchEditionFile(pathBase: string, label: string): Promise<FawazEdition> {
  try {
    return await fetchJson<FawazEdition>(`${pathBase}.min.json`, {
      providerLabel: label,
      timeoutMs: fawazFileTimeoutMs(),
    });
  } catch (error) {
    if (error instanceof ProviderRequestError && error.kind === 'timeout') throw error;
    try {
      return await fetchJson<FawazEdition>(`${pathBase}.json`, {
        providerLabel: label,
        timeoutMs: fawazFileTimeoutMs(),
      });
    } catch (fallbackError) {
      if (fallbackError instanceof ProviderRequestError && fallbackError.kind === 'timeout') {
        throw fallbackError;
      }
      throw error;
    }
  }
}

function loadEdition(lang: 'eng' | 'ara', slug: string): Promise<FawazEdition> {
  const cache = editionCache();
  const key = `${lang}-${slug}`;
  const existing = cache.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const pathBase = `${baseUrl()}/editions/${lang}-${slug}`;
    return fetchEditionFile(pathBase, `${PROVIDER_LABEL} (${lang}-${slug})`);
  })();
  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });
  return promise;
}

function buildIndexFromEditions(
  editionsByConfig: Array<{
    config: FawazCollectionConfig;
    eng: FawazEdition | null;
    ara: FawazEdition | null;
  }>,
): FawazIndex {
  const records: FawazIndexRecord[] = [];
  const byRef = new Map<string, FawazIndexRecord>();
  const warnings: string[] = [];

  // Sahih Muslim is numbered sequentially by Fawaz; prime the standard
  // (8.01 -> 8a) mapping from the already-downloaded edition.
  const muslimEdition = editionsByConfig.find((entry) => entry.config.collectionKey === 'muslim');
  if (muslimEdition?.eng) primeMuslimNumberMaps(muslimEdition.eng.hadiths);
  else if (muslimEdition?.ara) primeMuslimNumberMaps(muslimEdition.ara.hadiths);

  for (const { config, eng, ara } of editionsByConfig) {
    if (!eng && !ara) continue;
    if (!eng) warnings.push(`Fawaz Ahmed ${config.collectionName} has no English edition loaded.`);
    if (!ara) warnings.push(`Fawaz Ahmed ${config.collectionName} has no Arabic edition loaded.`);

    const engByNumber = new Map<string, FawazRawHadith>();
    const araByNumber = new Map<string, FawazRawHadith>();
    for (const raw of eng?.hadiths || []) {
      const number = String(raw?.hadithnumber ?? '').trim();
      if (number && !engByNumber.has(number)) engByNumber.set(number, raw);
    }
    for (const raw of ara?.hadiths || []) {
      const number = String(raw?.hadithnumber ?? '').trim();
      if (number && !araByNumber.has(number)) araByNumber.set(number, raw);
    }

    const numbers = Array.from(new Set([...engByNumber.keys(), ...araByNumber.keys()]));
    const engSections = eng?.metadata?.sections || null;
    const araSections = ara?.metadata?.sections || null;

    for (const sourceNumber of numbers) {
      const enRaw = engByNumber.get(sourceNumber);
      const arRaw = araByNumber.get(sourceNumber);
      const english = enRaw?.text?.trim() || null;
      const arabic = arRaw?.text?.trim() || null;
      if (!english && !arabic) continue;

      let number = sourceNumber;
      if (config.collectionKey === 'muslim') {
        // Drop unnumbered Fawaz additions (no arabicnumber, reference book 0)
        // so Muslim references stay canonical and do not collide.
        const standard = arabicNumberToStandard(enRaw?.arabicnumber ?? arRaw?.arabicnumber);
        if (!standard) continue;
        number = standard;
      }

      const enGrades = mapGrades(enRaw?.grades, config.collectionName);
      const arGrades = mapGrades(arRaw?.grades, config.collectionName);
      const grades = enGrades.length > 0 ? enGrades : arGrades;
      const reference = enRaw?.reference || arRaw?.reference || null;
      const book = resolveBookName(engSections, reference, araSections);

      const record = buildRecord({
        config,
        number,
        sourceNumber,
        english,
        arabic,
        grades,
        book,
        chapter: null,
        match: { kind: 'search', providerLabel: 'local CDN edition index' },
        languageForUrl: english ? 'eng' : 'ara',
      });

      const indexRecord: FawazIndexRecord = {
        record,
        arabicNorm: arabic ? normalizeText(arabic) : '',
        englishNorm: english ? normalizeText(english) : '',
        textLength: (english?.length || 0) + (arabic?.length || 0),
      };
      records.push(indexRecord);
      const refKey = canonicalRefKey(config.collectionKey, number);
      if (refKey) byRef.set(refKey, indexRecord);
    }
  }

  return { records, byRef, warnings };
}

async function loadFawazIndex(): Promise<FawazIndex> {
  const current = state();
  if (current.index) return current.index;
  if (current.indexPromise) return current.indexPromise;

  const promise = (async () => {
    const settled = await Promise.allSettled(
      FAWAZ_COLLECTIONS.map(async (config) => {
        const [engResult, araResult] = await Promise.allSettled([
          loadEdition('eng', config.slug),
          loadEdition('ara', config.slug),
        ]);
        const eng = engResult.status === 'fulfilled' ? engResult.value : null;
        const ara = araResult.status === 'fulfilled' ? araResult.value : null;
        if (!eng && !ara) {
          const reason = engResult.status === 'rejected' ? engResult.reason : null;
          throw reason instanceof Error
            ? reason
            : new Error(`Fawaz Ahmed editions could not be loaded for ${config.collectionName}.`);
        }
        return { config, eng, ara };
      }),
    );

    const loaded: Array<{
      config: FawazCollectionConfig;
      eng: FawazEdition | null;
      ara: FawazEdition | null;
    }> = [];
    let firstError: unknown = null;
    for (const result of settled) {
      if (result.status === 'fulfilled') loaded.push(result.value);
      else if (!firstError) firstError = result.reason;
    }
    if (loaded.length === 0) {
      throw firstError instanceof Error
        ? firstError
        : new Error('No Fawaz Ahmed editions could be loaded.');
    }

    return buildIndexFromEditions(loaded);
  })();

  current.indexPromise = promise;
  try {
    const index = await promise;
    current.index = index;
    return index;
  } catch (error) {
    current.indexPromise = null;
    throw error;
  }
}

function scoreCandidate(
  record: FawazIndexRecord,
  queryNorm: string,
  queryTokens: string[],
  language: QueryLanguage,
): { exact: boolean; score: number } | null {
  const useArabic = language === 'arabic' || language === 'mixed' || language === 'unknown';
  const useEnglish = language === 'english' || language === 'mixed' || language === 'unknown';
  let exact = false;
  let bestCoverage = 0;

  const fields: string[] = [];
  if (useEnglish && record.englishNorm) fields.push(record.englishNorm);
  if (useArabic && record.arabicNorm) fields.push(record.arabicNorm);

  for (const field of fields) {
    const fieldExact =
      (queryNorm.length >= 8 && field.includes(queryNorm)) ||
      (field.length >= 20 && queryNorm.includes(field));
    if (fieldExact) exact = true;
    if (queryTokens.length > 0) {
      let hits = 0;
      for (const token of queryTokens) {
        if (field.includes(token)) hits += 1;
      }
      const coverage = hits / queryTokens.length;
      if (coverage > bestCoverage) bestCoverage = coverage;
    }
  }

  if (!exact && bestCoverage < MIN_COVERAGE) return null;
  return { exact, score: exact ? 1 : bestCoverage };
}

function searchIndex(index: FawazIndex, queryText: string, language: QueryLanguage): Array<{
  record: NarrationRecord;
  score: number;
}> {
  const queryNorm = normalizeText(queryText);
  if (!queryNorm) return [];
  let queryTokens = Array.from(new Set(contentTokens(queryText)));
  if (queryTokens.length === 0) {
    queryTokens = Array.from(
      new Set(queryNorm.split(' ').filter((token) => token.length >= 2)),
    );
  }

  const hits: Array<{ record: NarrationRecord; score: number; length: number }> = [];
  for (const entry of index.records) {
    const scored = scoreCandidate(entry, queryNorm, queryTokens, language);
    if (!scored) continue;
    hits.push({ record: entry.record, score: scored.score, length: entry.textLength });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.length !== b.length) return a.length - b.length;
    return (a.record.hadithNumber || '').localeCompare(b.record.hadithNumber || '', undefined, {
      numeric: true,
    });
  });

  return hits.slice(0, MAX_SEARCH_RECORDS).map((hit) => ({
    record: hit.record,
    score: hit.score,
  }));
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof ProviderRequestError && error.status === 404;
}

async function lookupFawazRecordByRef(
  ref: ReferenceLookup,
  match: ProviderMatchMeta,
): Promise<{ record: NarrationRecord | null; note: string | null }> {
  const config = configForCollection(ref.collectionKey);
  if (!config) {
    return {
      record: null,
      note: `Fawaz Ahmed has no indexed edition for collection "${ref.collectionKey}".`,
    };
  }
  const isMuslim = config.collectionKey === 'muslim';
  const number = isMuslim
    ? normalizeStandardMuslimRef(ref.hadithNumber)
    : String(ref.hadithNumber || '').trim();
  if (!number || !/^[0-9][0-9a-zA-Z.-]*$/.test(number)) {
    return {
      record: null,
      note: `Invalid Fawaz Ahmed reference number "${ref.hadithNumber}" for ${config.collectionName}.`,
    };
  }

  const current = state();
  const refKey = canonicalRefKey(config.collectionKey, number);
  if (current.index && refKey) {
    const indexed = current.index.byRef.get(refKey);
    if (indexed) {
      return {
        record: {
          ...indexed.record,
          grades: indexed.record.grades.map((grade) => ({ ...grade })),
          match,
        },
        note: null,
      };
    }
  }

  let sourceNumber = number;
  if (isMuslim) {
    const mapped = await standardMuslimToSource(number);
    if (!mapped) {
      return {
        record: null,
        note: `Fawaz Ahmed dataset has no numbered Sahih Muslim record for "${number}".`,
      };
    }
    sourceNumber = mapped;
  }

  const [engResult, araResult] = await Promise.allSettled([
    fetchEditionFile(
      `${baseUrl()}/editions/eng-${config.slug}/${encodeURIComponent(sourceNumber)}`,
      `${PROVIDER_LABEL} (eng-${config.slug} ${sourceNumber})`,
    ),
    fetchEditionFile(
      `${baseUrl()}/editions/ara-${config.slug}/${encodeURIComponent(sourceNumber)}`,
      `${PROVIDER_LABEL} (ara-${config.slug} ${sourceNumber})`,
    ),
  ]);

  const eng = engResult.status === 'fulfilled' ? engResult.value : null;
  const ara = araResult.status === 'fulfilled' ? araResult.value : null;
  if (!eng && !ara) {
    const errors = [engResult, araResult]
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) => result.reason);
    const nonNotFound = errors.find((error) => !isNotFoundError(error));
    if (nonNotFound) {
      const described = describeProviderError(nonNotFound, PROVIDER_LABEL);
      return {
        record: null,
        note: `Fawaz Ahmed lookup failed for ${config.collectionKey}:${number} — ${described.message}`,
      };
    }
    return {
      record: null,
      note: `Fawaz Ahmed dataset has no record for ${config.collectionKey}:${number}.`,
    };
  }

  const engRaw = Array.isArray(eng?.hadiths) ? eng?.hadiths[0] : undefined;
  const araRaw = Array.isArray(ara?.hadiths) ? ara?.hadiths[0] : undefined;
  const english = engRaw?.text?.trim() || null;
  const arabic = araRaw?.text?.trim() || null;
  if (!english && !arabic) {
    return {
      record: null,
      note: `Fawaz Ahmed dataset has no text for ${config.collectionKey}:${number}.`,
    };
  }

  const enGrades = mapGrades(engRaw?.grades, config.collectionName);
  const arGrades = mapGrades(araRaw?.grades, config.collectionName);
  const grades = enGrades.length > 0 ? enGrades : arGrades;
  const reference = engRaw?.reference || araRaw?.reference || null;
  const engMetadata = eng?.metadata || null;
  const araMetadata = ara?.metadata || null;
  const book = resolveBookName(
    engMetadata?.section || engMetadata?.sections,
    reference,
    araMetadata?.section || araMetadata?.sections,
  );
  const derivedMuslimNumber = isMuslim
    ? arabicNumberToStandard(engRaw?.arabicnumber ?? araRaw?.arabicnumber)
    : null;
  const canonicalNumber = isMuslim
    ? derivedMuslimNumber || number
    : toFallbackNumber(engRaw || araRaw, number);

  return {
    record: buildRecord({
      config,
      number: canonicalNumber,
      sourceNumber,
      english,
      arabic,
      grades,
      book,
      chapter: null,
      match,
      languageForUrl: english ? 'eng' : 'ara',
    }),
    note: null,
  };
}

async function lookupManyFawazRefs(
  refs: ReferenceLookup[],
  existingKeys: Set<string>,
  kind: 'reference' | 'enrichment',
): Promise<{ records: NarrationRecord[]; notes: string[] }> {
  const notes: string[] = [];
  const seen = new Set<string>();
  const targets: ReferenceLookup[] = [];

  for (const ref of refs) {
    const config = configForCollection(ref.collectionKey);
    if (!config) continue;
    const number =
      config.collectionKey === 'muslim'
        ? normalizeStandardMuslimRef(ref.hadithNumber) || ref.hadithNumber
        : ref.hadithNumber;
    const key = canonicalRefKey(config.collectionKey, number);
    if (!key || seen.has(key) || existingKeys.has(key)) continue;
    seen.add(key);
    targets.push({ ...ref, collectionKey: config.collectionKey, hadithNumber: number });
    if (targets.length >= MAX_ENRICHMENT_REFS) break;
  }

  if (targets.length === 0) return { records: [], notes };

  const settled = await Promise.allSettled(
    targets.map((ref) =>
      lookupFawazRecordByRef(ref, {
        kind,
        providerLabel: kind === 'reference' ? 'reference lookup' : 'reference verification',
      }),
    ),
  );

  const records: NarrationRecord[] = [];
  settled.forEach((result) => {
    if (result.status === 'fulfilled') {
      if (result.value.record) records.push(result.value.record);
      else if (result.value.note) notes.push(result.value.note);
    } else {
      notes.push(
        `Fawaz Ahmed lookup failed — ${describeProviderError(result.reason, PROVIDER_LABEL).message}`,
      );
    }
  });

  return { records, notes };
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

export async function searchFawaz(input: ProviderSearchInput): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  const notes: string[] = [];

  if (input.explicitReference && isReferenceOnlyInput(input)) {
    const ref: ReferenceLookup = {
      collectionKey: input.explicitReference.collectionKey,
      hadithNumber: input.explicitReference.hadithNumber,
      referenceLabel: input.explicitReference.collectionName,
    };
    const result = await lookupManyFawazRefs([ref], new Set(), 'reference');
    const records = result.records;
    return {
      provider: 'fawaz',
      label: PROVIDER_LABEL,
      status: records.length > 0 ? 'success' : 'no_results',
      message:
        records.length > 0
          ? `Retrieved ${records.length} hadith record(s) by collection/number reference.`
          : `No Fawaz Ahmed record matched ${ref.collectionKey}:${ref.hadithNumber}.`,
      configured: true,
      docsUrl: DOCS_URL,
      records,
      rawResultCount: records.length,
      latencyMs: Date.now() - startedAt,
      notes: unique([
        ...notes,
        ...result.notes,
        'Fawaz Ahmed Hadith API is a static public-domain CDN dataset; lookup used the edition JSON directly.',
      ]),
    };
  }

  try {
    const index = await loadFawazIndex();
    const query = truncateQuery(input.text, 500);
    if (query.length < input.text.trim().length) {
      notes.push('The query was truncated to 500 characters for the local Fawaz Ahmed index search.');
    }
    const candidates = searchIndex(index, query, input.language);
    const records: NarrationRecord[] = candidates.map((candidate, rank) => ({
      ...candidate.record,
      match: {
        kind: 'search' as const,
        providerLabel: 'local CDN edition index search',
        providerScore: candidate.score,
        rank: rank + 1,
      },
    }));

    if (input.explicitReference) {
      const refRecord = await lookupManyFawazRefs(
        [
          {
            collectionKey: input.explicitReference.collectionKey,
            hadithNumber: input.explicitReference.hadithNumber,
            referenceLabel: input.explicitReference.collectionName,
          },
        ],
        new Set(records.map((record) => canonicalRefKey(record.collectionKey, record.hadithNumber) || '')),
        'reference',
      );
      records.unshift(...refRecord.records);
      notes.push(...refRecord.notes);
    }

    notes.push(
      'Fawaz Ahmed Hadith API is a static CDN dataset with no search endpoint; Mizan builds an in-memory index over its Arabic and English editions on the server.',
    );
    if (index.warnings.length > 0) notes.push(...index.warnings);

    return {
      provider: 'fawaz',
      label: PROVIDER_LABEL,
      status: records.length > 0 ? 'success' : 'no_results',
      message:
        records.length > 0
          ? `Local Fawaz Ahmed edition index returned ${records.length} candidate narration(s).`
          : 'No Fawaz Ahmed edition text met the candidate retrieval threshold.',
      configured: true,
      docsUrl: DOCS_URL,
      records,
      rawResultCount: records.length,
      latencyMs: Date.now() - startedAt,
      notes: unique(notes),
    };
  } catch (error) {
    const described = describeProviderError(error, PROVIDER_LABEL);
    return {
      provider: 'fawaz',
      label: PROVIDER_LABEL,
      status: described.status,
      message: described.message,
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      notes: unique([...notes, ...described.notes]),
    };
  }
}

export async function enrichFawazByReferences(
  refs: ReferenceLookup[],
  existingKeys: Set<string>,
): Promise<{ records: NarrationRecord[]; notes: string[] }> {
  return lookupManyFawazRefs(refs, existingKeys, 'enrichment');
}

export async function resolveFawazBookNumber(
  collectionKey: string,
  hadithNumber: string,
): Promise<{ bookNumber: number; sectionName: string | null; start: number; end: number } | null> {
  const config = configForCollection(collectionKey);
  if (!config) return null;
  const numeric = Number.parseFloat(String(hadithNumber).replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(numeric)) return null;

  const edition =
    (await loadEdition('eng', config.slug).catch(() => null)) ||
    (await loadEdition('ara', config.slug).catch(() => null));
  if (!edition) return null;

  const sectionDetails = edition.metadata?.section_details || edition.metadata?.section_detail || {};
  let best: { bookNumber: number; start: number; end: number; sectionName: string | null } | null = null;
  for (const [key, range] of Object.entries(sectionDetails)) {
    if (key === '0') continue;
    const start = Number(range?.hadithnumber_first);
    const end = Number(range?.hadithnumber_last);
    const bookNumber = Number.parseInt(key, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(bookNumber)) continue;
    if (numeric < start || numeric > end) continue;
    const width = end - start;
    if (
      !best ||
      width < best.end - best.start ||
      (width === best.end - best.start && bookNumber === best.bookNumber)
    ) {
      const sectionName =
        edition.metadata?.sections?.[key]?.trim() || null;
      best = { bookNumber, start, end, sectionName };
    }
  }
  return best;
}
