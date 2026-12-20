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
} from '../normalize-text';
import { describeProviderError, fetchJson } from './http';

const PROVIDER_LABEL = 'Sunnah.com';
const DOCS_URL = 'https://sunnah.com/developers';
const DEFAULT_BASE_URL = 'https://api.sunnah.com/v1';

interface SunnahGrade {
  graded_by?: string | null;
  gradedBy?: string | null;
  grade?: string | null;
}

interface SunnahHadithText {
  lang?: string | null;
  chapterNumber?: string | null;
  chapterTitle?: string | null;
  urn?: number | null;
  body?: string | null;
  grades?: SunnahGrade[] | null;
}

interface SunnahItem {
  collection?: string | null;
  bookNumber?: string | null;
  chapterId?: string | null;
  hadithNumber?: string | null;
  hadith?: SunnahHadithText[] | null;
}

interface SunnahRefsResponse {
  count?: number;
  missing?: string[];
  data?: SunnahItem[];
  error?: {
    code?: number;
    details?: string;
  };
}

function baseUrl(): string {
  return (process.env.SUNNAH_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function apiKey(): string | null {
  const key = process.env.SUNNAH_API_KEY?.trim();
  return key ? key : null;
}

function authHeaders(): Record<string, string> {
  const key = apiKey();
  if (!key) return {};
  // The published OpenAPI spec lists X-API-Key, while the current server
  // implementation (sunnah-com/api main.py) validates x-aws-secret. Send both
  // with the same server-side key so either deployment variant works.
  return { 'x-aws-secret': key, 'X-API-Key': key };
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

function extractNarrator(english: string | null): string | null {
  if (!english) return null;
  const match = english.match(/^Narrated\s+([^:]{2,90}):/i);
  return match ? match[1].trim() : null;
}

function parseSunnahItem(item: SunnahItem, match: ProviderMatchMeta): NarrationRecord | null {
  const collectionKey = canonicalCollectionKey(item.collection);
  const collection = collectionDisplayName(collectionKey) || item.collection?.trim() || null;
  const hadithNumber = item.hadithNumber != null ? String(item.hadithNumber).trim() : null;
  if (!hadithNumber && !item.collection) return null;

  const entries = Array.isArray(item.hadith) ? item.hadith : [];
  const englishEntry = entries.find((entry) => (entry.lang || '').toLowerCase() === 'en');
  const arabicEntry = entries.find((entry) => (entry.lang || '').toLowerCase() === 'ar');

  const english = englishEntry?.body?.trim() || null;
  const arabic = arabicEntry?.body?.trim() || null;
  const chapter = englishEntry?.chapterTitle?.trim() || arabicEntry?.chapterTitle?.trim() || null;
  const book = item.bookNumber ? `Book ${item.bookNumber}` : null;

  const grades: GradeReport[] = [];
  for (const entry of [englishEntry, arabicEntry]) {
    if (!entry || !Array.isArray(entry.grades)) continue;
    for (const gradeItem of entry.grades) {
      const grade = gradeItem?.grade?.trim();
      if (!grade) continue;
      grades.push({
        grade,
        gradedBy: gradeItem.graded_by?.trim() || gradeItem.gradedBy?.trim() || null,
        provider: 'sunnah',
        sourceName: 'Sunnah.com',
      });
    }
  }
  const dedupedGrades = dedupeGrades(grades);
  const gradeSummary =
    dedupedGrades.length > 0
      ? dedupedGrades
          .map((grade) => `${grade.grade}${grade.gradedBy ? ` — ${grade.gradedBy}` : ''}`)
          .join('; ')
      : null;

  const reference =
    collection && hadithNumber
      ? `${collection} ${hadithNumber}`
      : [item.collection, hadithNumber].filter(Boolean).join(' ') || null;

  const url =
    collectionKey && hadithNumber
      ? `https://sunnah.com/${collectionKey}:${encodeURIComponent(hadithNumber)}`
      : null;

  const hasArabic = Boolean(arabic);
  const hasEnglish = Boolean(english);

  return {
    id: `sunnah:${collectionKey || item.collection || 'collection'}:${hadithNumber || 'unknown'}`,
    provider: 'sunnah',
    providerRecordId: `${collectionKey || item.collection || 'collection'}:${hadithNumber || 'unknown'}`,
    providerUrl: url,
    collection,
    collectionKey: collectionKey || null,
    book,
    chapter,
    hadithNumber,
    reference,
    arabic,
    matnArabic: null,
    english,
    narrator: extractNarrator(english),
    grades: dedupedGrades,
    gradeSummary,
    explanation: null,
    attribution: ['Sunnah.com (sunnah.com API)'],
    licenseNotes: ['Sunnah.com terms: no mass reproduction.'],
    textAvailability: hasArabic && hasEnglish ? 'full' : hasArabic || hasEnglish ? 'partial' : 'reference_only',
    match,
    related: [],
    matchedExcerpt: null,
  };
}

function unavailableOutcome(message: string, notes: string[] = []): ProviderOutcome {
  return {
    provider: 'sunnah',
    label: PROVIDER_LABEL,
    status: 'unavailable',
    message,
    configured: false,
    docsUrl: DOCS_URL,
    records: [],
    rawResultCount: 0,
    notes,
  };
}

function describeSunnahError(error: unknown): {
  status: ProviderOutcomeStatus;
  message: string;
} {
  const described = describeProviderError(error, PROVIDER_LABEL);
  let message = described.message;
  if (error instanceof Error && /HTTP 401|HTTP 403/.test(message)) {
    message = `${message} Check SUNNAH_API_KEY (request API access at https://sunnah.com/developers).`;
  }
  return { status: described.status, message };
}

export async function searchSunnahStage1(input: ProviderSearchInput): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  if (!apiKey()) {
    return unavailableOutcome(
      'Awaiting configuration — SUNNAH_API_KEY is not set. The Sunnah.com API requires an API key; request access at https://sunnah.com/developers.',
      ['Sunnah.com API provides dataset retrieval by collection/book/chapter/number/reference; it does not expose a text-search endpoint.'],
    );
  }

  if (input.explicitReference) {
    const ref: ReferenceLookup = {
      collectionKey: input.explicitReference.collectionKey,
      hadithNumber: input.explicitReference.hadithNumber,
      referenceLabel: input.explicitReference.collectionName,
    };
    const outcome = await lookupSunnahByRefs([ref], 'reference');
    outcome.latencyMs = Date.now() - startedAt;
    return outcome;
  }

  return {
    provider: 'sunnah',
    label: PROVIDER_LABEL,
    status: 'success',
    message: 'Awaiting collection/number references from the concurrent providers.',
    configured: true,
    docsUrl: DOCS_URL,
    records: [],
    rawResultCount: 0,
    latencyMs: Date.now() - startedAt,
    notes: [
      'Sunnah.com API provides dataset retrieval by collection/book/chapter/number/reference; it has no text-search endpoint, so references identified by the other providers are verified here.',
    ],
    pendingReferenceLookup: true,
  };
}

export async function lookupSunnahByRefs(
  refs: ReferenceLookup[],
  kind: 'reference' | 'enrichment' = 'enrichment',
): Promise<ProviderOutcome> {
  const startedAt = Date.now();
  if (!apiKey()) {
    return unavailableOutcome(
      'Awaiting configuration — SUNNAH_API_KEY is not set. The Sunnah.com API requires an API key; request access at https://sunnah.com/developers.',
      ['Sunnah.com API provides dataset retrieval by collection/book/chapter/number/reference; it does not expose a text-search endpoint.'],
    );
  }

  const seen = new Set<string>();
  const lookupRefs: ReferenceLookup[] = [];
  for (const ref of refs) {
    const collectionKey = canonicalCollectionKey(ref.collectionKey);
    const number = String(ref.hadithNumber || '').trim();
    if (!collectionKey || !collectionDisplayName(collectionKey)) continue;
    if (!/^[0-9a-zA-Z][0-9a-zA-Z,\s-]*$/.test(number)) continue;
    const key = canonicalRefKey(collectionKey, number);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    lookupRefs.push({ ...ref, collectionKey, hadithNumber: number });
    if (lookupRefs.length >= 5) break;
  }

  if (lookupRefs.length === 0) {
    return {
      provider: 'sunnah',
      label: PROVIDER_LABEL,
      status: 'no_results',
      message: 'No Sunnah.com-compatible collection/number reference was identified.',
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      notes: [],
    };
  }

  const refParam = lookupRefs
    .map((ref) => `${ref.collectionKey}:${ref.hadithNumber.replace(/\s+/g, '')}`)
    .join(',');

  try {
    const response = await fetchJson<SunnahRefsResponse>(
      `${baseUrl()}/hadiths/refs?${new URLSearchParams({ refs: refParam }).toString()}`,
      {
        providerLabel: PROVIDER_LABEL,
        headers: authHeaders(),
      },
    );
    const items = Array.isArray(response.data) ? response.data : [];
    const records = items
      .map((item) =>
        parseSunnahItem(item, {
          kind,
          providerLabel: kind === 'reference' ? 'reference lookup' : 'reference verification',
        }),
      )
      .filter((record): record is NarrationRecord => Boolean(record));

    const notes: string[] = [];
    if (Array.isArray(response.missing) && response.missing.length > 0) {
      notes.push(`Sunnah.com had no record for: ${response.missing.join(', ')}.`);
    }

    return {
      provider: 'sunnah',
      label: PROVIDER_LABEL,
      status: records.length > 0 ? 'success' : 'no_results',
      message:
        records.length > 0
          ? `Retrieved ${records.length} hadith record(s) by collection/number reference.`
          : `No dataset record matched the reference(s): ${refParam}.`,
      configured: true,
      docsUrl: DOCS_URL,
      records,
      rawResultCount: records.length,
      latencyMs: Date.now() - startedAt,
      notes,
    };
  } catch (error) {
    const described = describeSunnahError(error);
    return {
      provider: 'sunnah',
      label: PROVIDER_LABEL,
      status: described.status,
      message: described.message,
      configured: true,
      docsUrl: DOCS_URL,
      records: [],
      rawResultCount: 0,
      latencyMs: Date.now() - startedAt,
      notes: [],
    };
  }
}

export function finalizePendingSunnah(outcome: ProviderOutcome): ProviderOutcome {
  if (!outcome.pendingReferenceLookup) return outcome;
  return {
    ...outcome,
    pendingReferenceLookup: false,
    status: 'no_results',
    message:
      'Sunnah.com API supports retrieval by collection/book/chapter/number/reference only; no collection/number reference was identified from the query or the other providers to look up.',
  };
}
