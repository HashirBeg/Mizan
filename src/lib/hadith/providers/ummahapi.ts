import type {
  GradeReport,
  NarrationRecord,
  ProviderMatchMeta,
  ProviderOutcome,
  ProviderOutcomeStatus,
  ProviderSearchInput,
  ReferenceLookup,
} from '../types';
import {
  canonicalCollectionKey,
  canonicalRefKey,
  collectionDisplayName,
  contentTokens,
} from '../normalize-text';
import {
  ProviderRequestError,
  describeProviderError,
  fetchJson,
  providerTimeoutMs,
  truncateQuery,
} from './http';
import {
  loadMuslimNumberMaps,
  normalizeStandardMuslimRef,
  type MuslimNumberMaps,
} from './muslim-numbering';

const PROVIDER_LABEL = 'UmmahAPI';
const DOCS_URL = 'https://ummahapi.com/api/docs';
const DEFAULT_BASE_URL = 'https://ummahapi.com';
const MAX_SEARCH_RECORDS = 15;
const MAX_LOOKUP_REFS = 4;

interface UmmahCollectionConfig {
  slug: string;
  collectionKey: string;
  collectionName: string;
}

const UMMAH_COLLECTIONS: UmmahCollectionConfig[] = [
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

const BY_SLUG = new Map<string, UmmahCollectionConfig>();
const BY_KEY = new Map<string, UmmahCollectionConfig>();
for (const config of UMMAH_COLLECTIONS) {
  BY_SLUG.set(config.slug, config);
  BY_KEY.set(config.collectionKey, config);
}
BY_KEY.set('nawawi', BY_KEY.get('nawawi40') as UmmahCollectionConfig);
BY_KEY.set('qudsi', BY_KEY.get('qudsi40') as UmmahCollectionConfig);

interface UmmahHadith {
  id?: string | number | null;
  collection?: string | null;
  collection_name?: string | null;
  hadithnumber?: string | number | null;
  arabic?: string | null;
  english?: string | null;
  grade?: string | null;
}

interface UmmahSearchResponse {
  success?: boolean;
  service?: string;
  data?: {
    query?: string | null;
    collection?: string | null;
    limit?: number | null;
    total_found?: number | null;
    hadiths?: UmmahHadith[] | null;
  } | null;
  error?: string | null;
  message?: string | null;
}

interface UmmahDetailResponse {
  success?: boolean;
  service?: string;
  data?: UmmahHadith | null;
  error?: string | null;
  message?: string | null;
}

function baseUrl(): string {
  return (process.env.UMMAHAPI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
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

function extractNarrator(english: string | null): string | null {
  if (!english) return null;
  const match = english.match(/^((?:It was )?[Nn]arrated\s+[^:]{2,90}):/i);
  return match ? match[1].trim() : null;
}

function slugForCollectionKey(value: string | null | undefined): UmmahCollectionConfig | null {
  if (!value) return null;
  const canonical = canonicalCollectionKey(value) || value;
  return BY_KEY.get(canonical) || BY_KEY.get(value) || BY_SLUG.get(value) || null;
}

function resolveItemCollection(item: UmmahHadith): {
  config: UmmahCollectionConfig | null;
  slug: string;
  collectionKey: string;
  collectionName: string;
} {
  const rawSlug = (item.collection || '').trim().toLowerCase();
  const config = BY_SLUG.get(rawSlug) || slugForCollectionKey(item.collection);
  const slug = config?.slug || rawSlug || 'unknown';
  const collectionKey =
    config?.collectionKey || canonicalCollectionKey(item.collection) || rawSlug || 'unknown';
  const collectionName =
    item.collection_name?.trim() ||
    config?.collectionName ||
    collectionDisplayName(collectionKey) ||
    collectionKey;
  return { config, slug, collectionKey, collectionName };
}

function mapUmmahItem(
  item: UmmahHadith,
  match: ProviderMatchMeta,
  options?: { standardMuslimNumber?: string | null },
): NarrationRecord | null {
  const rawNumber = item.hadithnumber;
  const sourceNumber = rawNumber != null ? String(rawNumber).trim() : '';
  if (!sourceNumber) return null;

  const resolved = resolveItemCollection(item);
  const isMuslim = resolved.collectionKey === 'muslim';
  const number = isMuslim ? options?.standardMuslimNumber || null : sourceNumber;
  if (!number) return null;
  const arabic = item.arabic?.trim() || null;
  const english = item.english?.trim() || null;
  const gradeText = item.grade?.trim() || null;
  const grades: GradeReport[] = gradeText
    ? [
        {
          grade: gradeText,
          gradedBy: null,
          provider: 'ummahapi',
          sourceName: resolved.collectionName,
        },
      ]
    : [];

  const providerRecordId =
    item.id != null && String(item.id).trim()
      ? String(item.id).trim()
      : `${resolved.collectionKey}:${sourceNumber}`;

  return {
    id: `ummahapi:${providerRecordId}`,
    provider: 'ummahapi',
    providerRecordId,
    providerUrl: `${baseUrl()}/api/hadith/${encodeURIComponent(resolved.slug)}/${encodeURIComponent(sourceNumber)}`,
    collection: resolved.collectionName,
    collectionKey: resolved.collectionKey,
    book: null,
    chapter: null,
    hadithNumber: number,
    reference: `${resolved.collectionName} ${number}`,
    arabic,
    matnArabic: null,
    english,
    narrator: extractNarrator(english),
    grades,
    gradeSummary: gradeText,
    explanation: null,
    attribution: unique([
      'UmmahAPI (ummahapi.com)',
      resolved.collectionName ? `${resolved.collectionName} edition` : null,
    ]),
    licenseNotes: [
      'UmmahAPI serves keyless API access to the open fawazahmed0/hadith-api dataset; reported grades are per-record data, not Mizan rulings.',
    ],
    textAvailability: arabic && english ? 'full' : arabic || english ? 'partial' : 'reference_only',
    match,
    related: [],
    matchedExcerpt: null,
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

interface LookupAggregate {
  records: NarrationRecord[];
  notes: string[];
  failures: number;
  firstFailure: unknown;
}

async function lookupUmmahByRefs(
  refs: ReferenceLookup[],
  existingKeys: Set<string>,
  kind: 'reference' | 'enrichment',
): Promise<LookupAggregate> {
  const notes: string[] = [];
  const seen = new Set<string>();
  const targets: Array<{
    ref: ReferenceLookup;
    config: UmmahCollectionConfig;
    requestNumber: string;
    standardMuslimNumber: string | null;
  }> = [];
  let maps: MuslimNumberMaps | null | undefined;
  const resolveMaps = async (): Promise<MuslimNumberMaps | null> => {
    if (maps === undefined) maps = await loadMuslimNumberMaps();
    return maps;
  };

  for (const ref of refs) {
    const config = slugForCollectionKey(ref.collectionKey);
    if (!config) {
      const note = `UmmahAPI does not cover collection "${ref.collectionKey}".`;
      if (!notes.includes(note)) notes.push(note);
      continue;
    }
    const rawNumber = String(ref.hadithNumber || '').trim();
    const isMuslim = config.collectionKey === 'muslim';
    const standardNumber = isMuslim ? normalizeStandardMuslimRef(rawNumber) : rawNumber;
    if (!standardNumber) {
      const note = `UmmahAPI reference lookup skipped invalid hadith number "${ref.hadithNumber}" for ${config.collectionName}.`;
      if (!notes.includes(note)) notes.push(note);
      continue;
    }
    if (isMuslim) {
      if (!/^[0-9]+(?:\.[0-9]+)?[a-z]?$/.test(standardNumber)) {
        const note = `UmmahAPI reference lookup skipped invalid Sahih Muslim number "${ref.hadithNumber}".`;
        if (!notes.includes(note)) notes.push(note);
        continue;
      }
    } else if (!/^[0-9]+(?:\.[0-9]+)?$/.test(standardNumber)) {
      const note = `UmmahAPI only accepts numeric hadith numbers (decimals allowed); reference "${ref.hadithNumber}" for ${config.collectionName} was skipped.`;
      if (!notes.includes(note)) notes.push(note);
      continue;
    }
    const key = canonicalRefKey(config.collectionKey, standardNumber);
    if (!key || seen.has(key) || existingKeys.has(key)) continue;

    let requestNumber = standardNumber;
    if (isMuslim) {
      const loaded = await resolveMaps();
      const source = loaded?.standardToSource.get(standardNumber) ?? null;
      if (!source) {
        const note = `UmmahAPI has no Sahih Muslim record for standard reference "${standardNumber}"${loaded ? '' : ' (numbering metadata unavailable)'}.`;
        if (!notes.includes(note)) notes.push(note);
        continue;
      }
      requestNumber = source;
    }

    seen.add(key);
    targets.push({
      ref: { ...ref, collectionKey: config.collectionKey, hadithNumber: standardNumber },
      config,
      requestNumber,
      standardMuslimNumber: isMuslim ? standardNumber : null,
    });
    if (targets.length >= MAX_LOOKUP_REFS) break;
  }

  if (targets.length === 0) {
    return { records: [], notes, failures: 0, firstFailure: null };
  }

  const settled = await Promise.allSettled(
    targets.map(async (target) => {
      const url = `${baseUrl()}/api/hadith/${encodeURIComponent(target.config.slug)}/${encodeURIComponent(target.requestNumber)}`;
      const response = await fetchJson<UmmahDetailResponse>(url, {
        providerLabel: `${PROVIDER_LABEL} reference lookup`,
        timeoutMs: Math.min(providerTimeoutMs(), 8000),
      });
      if (response.success === false || !response.data) {
        throw new ProviderRequestError(
          response.message || response.error || 'UmmahAPI returned no hadith data for the reference.',
          'http',
          { status: 404 },
        );
      }
      const record = mapUmmahItem(
        response.data,
        {
          kind,
          providerLabel: kind === 'reference' ? 'reference lookup' : 'reference verification',
        },
        { standardMuslimNumber: target.standardMuslimNumber },
      );
      if (!record) {
        throw new ProviderRequestError(
          'UmmahAPI returned a record without a hadith number.',
          'parse',
          { status: 404 },
        );
      }
      return record;
    }),
  );

  const records: NarrationRecord[] = [];
  let failures = 0;
  let firstFailure: unknown = null;
  settled.forEach((result, index) => {
    const target = targets[index];
    if (result.status === 'fulfilled') {
      records.push(result.value);
      return;
    }
    const error = result.reason;
    if (error instanceof ProviderRequestError && (error.status === 404 || error.status === 400)) {
      notes.push(
        error.status === 404
          ? `UmmahAPI has no record for ${target.config.collectionKey}:${target.ref.hadithNumber}.`
          : `UmmahAPI rejected or lacks the reference ${target.config.collectionKey}:${target.ref.hadithNumber}.`,
      );
      return;
    }
    failures += 1;
    if (!firstFailure) firstFailure = error;
    const described = describeProviderError(error, `${PROVIDER_LABEL} reference lookup`);
    notes.push(
      `UmmahAPI reference lookup failed for ${target.config.collectionKey}:${target.ref.hadithNumber} — ${described.message}`,
    );
  });

  return { records, notes, failures, firstFailure };
}

function outcomeFromLookup(
  aggregate: LookupAggregate,
  kind: 'reference' | 'enrichment',
  startedAt: number,
): ProviderOutcome {
  const { records, notes, failures, firstFailure } = aggregate;
  let status: ProviderOutcomeStatus = records.length > 0 ? 'success' : 'no_results';
  let message =
    records.length > 0
      ? `Retrieved ${records.length} hadith record(s) by collection/number reference.`
      : 'No UmmahAPI record matched the requested collection/number reference(s).';

  if (records.length === 0 && failures > 0 && firstFailure) {
    const described = describeProviderError(firstFailure, PROVIDER_LABEL);
    status = described.status;
    message = described.message;
  }

  return {
    provider: 'ummahapi',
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

export async function searchUmmahapi(input: ProviderSearchInput): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  const notes: string[] = [];

  if (input.explicitReference && isReferenceOnlyInput(input)) {
    const aggregate = await lookupUmmahByRefs(
      [
        {
          collectionKey: input.explicitReference.collectionKey,
          hadithNumber: input.explicitReference.hadithNumber,
          referenceLabel: input.explicitReference.collectionName,
        },
      ],
      new Set(),
      'reference',
    );
    const outcome = outcomeFromLookup(aggregate, 'reference', startedAt);
    return {
      ...outcome,
      notes: unique([
        ...(outcome.notes || []),
        'UmmahAPI is keyless; this lookup used its per-collection hadith endpoint.',
      ]),
    };
  }

  if (input.language === 'arabic') {
    return {
      provider: 'ummahapi',
      label: PROVIDER_LABEL,
      status: 'no_results',
      message:
        'UmmahAPI full-text search covers English translations only; the Arabic query was left to the Arabic-capable providers, while UmmahAPI can still verify collection/number references.',
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      notes: [
        'UmmahAPI search is English-only (Arabic query text returns no results); reference lookups remain available.',
      ],
    };
  }

  notes.push(
    'UmmahAPI is a keyless API with English full-text search (up to 100 results per page); reported grades are per-record dataset gradings.',
  );

  try {
    const query = truncateQuery(input.text, 500);
    if (query.length < input.text.trim().length) {
      notes.push('The query was truncated to 500 characters for UmmahAPI search.');
    }
    const params = new URLSearchParams({
      q: query,
      limit: String(MAX_SEARCH_RECORDS),
    });
    const response = await fetchJson<UmmahSearchResponse>(
      `${baseUrl()}/api/hadith/search?${params.toString()}`,
      {
        providerLabel: `${PROVIDER_LABEL} search`,
        timeoutMs: Math.min(providerTimeoutMs(), 15000),
      },
    );
    if (response.success === false) {
      throw new ProviderRequestError(
        `UmmahAPI search failed: ${response.message || response.error || 'unknown provider error'}`,
        'http',
        { status: 502 },
      );
    }
    const items = Array.isArray(response.data?.hadiths) ? response.data.hadiths : [];
    const hasMuslimItems = items.some(
      (item) => resolveItemCollection(item).collectionKey === 'muslim',
    );
    const muslimMaps = hasMuslimItems ? await loadMuslimNumberMaps() : null;
    if (hasMuslimItems && !muslimMaps) {
      notes.push(
        'Sahih Muslim numbering metadata could not be loaded; unnumbered UmmahAPI Muslim results were omitted.',
      );
    }
    const records: NarrationRecord[] = [];
    items.forEach((item, index) => {
      let standardMuslimNumber: string | null = null;
      if (resolveItemCollection(item).collectionKey === 'muslim') {
        const sourceNumber = item.hadithnumber != null ? String(item.hadithnumber).trim() : '';
        standardMuslimNumber = muslimMaps?.sourceToStandard.get(sourceNumber) ?? null;
      }
      const record = mapUmmahItem(
        item,
        {
          kind: 'search',
          providerLabel: 'English full-text search',
          rank: index + 1,
        },
        { standardMuslimNumber },
      );
      if (record) records.push(record);
    });

    return {
      provider: 'ummahapi',
      label: PROVIDER_LABEL,
      status: records.length > 0 ? 'success' : 'no_results',
      message:
        records.length > 0
          ? `Returned ${records.length} raw search result(s) for ${input.language} query.`
          : 'No UmmahAPI search results returned.',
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
      provider: 'ummahapi',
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

export async function enrichUmmahapiByReferences(
  refs: ReferenceLookup[],
  existingKeys: Set<string>,
): Promise<{ records: NarrationRecord[]; notes: string[] }> {
  const aggregate = await lookupUmmahByRefs(refs, existingKeys, 'enrichment');
  return { records: aggregate.records, notes: aggregate.notes };
}
