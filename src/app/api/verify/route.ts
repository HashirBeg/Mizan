import {
  getCachedVerification,
  setCachedVerification,
} from '@/lib/hadith/cache';
import {
  canonicalRefKey,
  detectLanguage,
  extractExplicitReference,
  languageLabel,
  normalizeText,
} from '@/lib/hadith/normalize-text';
import { evaluateRecordMatch } from '@/lib/hadith/match-narrations';
import { PROVIDER_LABELS, reconcileResults } from '@/lib/hadith/reconcile-results';
import {
  finalizePendingKafela,
  lookupKafelaByRefs,
  searchKafela,
} from '@/lib/hadith/providers/kafela';
import { enrichFawazByReferences, searchFawaz } from '@/lib/hadith/providers/fawaz';
import {
  enrichUmmahapiByReferences,
  searchUmmahapi,
} from '@/lib/hadith/providers/ummahapi';
import { describeProviderError } from '@/lib/hadith/providers/http';
import type {
  NarrationRecord,
  ProviderId,
  ProviderOutcome,
  ProviderOutcomeStatus,
  ProviderRecordSummary,
  ProviderSearchInput,
  ProviderStatusInfo,
  ProviderStatusLabel,
  ReconciledSource,
  ReferenceLookup,
  VerifyResponse,
} from '@/lib/hadith/types';

// Server-side provider fan-out can take a while on cold starts (Fawaz builds
// its edition index lazily), so give the route room on serverless platforms.
export const maxDuration = 60;

const MIN_QUERY_LENGTH = 3;
const MAX_QUERY_LENGTH = 2000;

const DISCLAIMER =
  'Mizan presents source references and reported scholarly gradings. It does not independently issue religious rulings or guarantee authenticity.';

const DEFAULT_DOCS: Record<ProviderId, string> = {
  kafela: 'https://api.kafela.net/docs',
  fawaz: 'https://github.com/fawazahmed0/hadith-api',
  ummahapi: 'https://ummahapi.com/api/docs',
};

const DEFAULT_ATTRIBUTION: Record<ProviderId, string[]> = {
  kafela: ['Kafela API (api.kafela.net)'],
  fawaz: ['Fawaz Ahmed Hadith API (fawazahmed0/hadith-api via jsDelivr)'],
  ummahapi: ['UmmahAPI (ummahapi.com)'],
};

function failedOutcome(provider: ProviderId, error: unknown): ProviderOutcome {
  const described = describeProviderError(error, PROVIDER_LABELS[provider]);
  return {
    provider,
    label: PROVIDER_LABELS[provider],
    status: described.status,
    message: described.message,
    configured: true,
    docsUrl: DEFAULT_DOCS[provider],
    records: [],
    rawResultCount: 0,
    notes: described.notes,
  };
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function statusLabelFor(status: ProviderOutcomeStatus): ProviderStatusLabel {
  if (status === 'success') return 'Successful';
  if (status === 'no_results') return 'No result';
  return 'Unavailable';
}

function sourceToSummary(source: ReconciledSource): ProviderRecordSummary {
  const gradeSummary =
    source.grades.length > 0
      ? source.grades
          .map((grade) => `${grade.grade}${grade.gradedBy ? ` — ${grade.gradedBy}` : ''}`)
          .join('; ')
      : null;
  return {
    providerRecordId: source.providerRecordId,
    reference: source.reference,
    collection: source.collection,
    hadithNumber: source.hadithNumber,
    url: source.url,
    matchKind: source.matchKind,
    providerLabel: source.providerLabelText,
    providerScore: source.providerScore,
    matchLevel: source.matchLevel,
    matchLabel: source.matchLabel,
    textSimilarity: Number(source.textSimilarity.toFixed(4)),
    gradeSummary,
    attribution: source.attribution,
  };
}

function buildProviderStatusInfo(
  outcome: ProviderOutcome,
  matchedNarrationCount: number,
  narrations: VerifyResponse['narrations'],
): ProviderStatusInfo {
  const isFailed =
    outcome.status === 'unavailable' ||
    outcome.status === 'error' ||
    outcome.status === 'timeout';

  const sourceMap = new Map<string, ReconciledSource>();
  for (const narration of narrations) {
    for (const source of narration.sources) {
      if (source.provider !== outcome.provider) continue;
      const key = `${source.provider}:${source.providerRecordId}`;
      if (!sourceMap.has(key)) sourceMap.set(key, source);
    }
  }
  const results = Array.from(sourceMap.values()).map(sourceToSummary);
  const rawCount = outcome.rawResultCount ?? outcome.records.length;

  let status: ProviderOutcomeStatus;
  let message: string;

  if (isFailed) {
    status = outcome.status;
    message = outcome.message;
  } else if (matchedNarrationCount > 0) {
    status = 'success';
    message = `Matched ${matchedNarrationCount} narration(s) from ${rawCount} raw result(s).`;
  } else {
    status = 'no_results';
    if (rawCount > 0) {
      message = `Returned ${rawCount} raw result(s), but none met the exact/near-exact text-match threshold.`;
    } else {
      message = outcome.message || 'No results returned.';
    }
  }

  return {
    provider: outcome.provider,
    label: outcome.label,
    status,
    statusLabel: statusLabelFor(status),
    message,
    configured: outcome.configured,
    docsUrl: outcome.docsUrl,
    resultCount: matchedNarrationCount,
    rawResultCount: rawCount,
    latencyMs: outcome.latencyMs,
    attribution: uniqueStrings(outcome.attribution && outcome.attribution.length > 0 ? outcome.attribution : DEFAULT_ATTRIBUTION[outcome.provider]),
    notes: uniqueStrings(outcome.notes || []),
    results,
  };
}

function refForRecord(record: NarrationRecord): ReferenceLookup | null {
  if (!record.collectionKey || !record.hadithNumber) return null;
  const key = canonicalRefKey(record.collectionKey, record.hadithNumber);
  if (!key) return null;
  return {
    collectionKey: record.collectionKey,
    hadithNumber: record.hadithNumber,
    referenceLabel: record.reference,
  };
}

export async function POST(request: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (
    !rawBody ||
    typeof rawBody !== 'object' ||
    !('text' in rawBody) ||
    typeof (rawBody as { text?: unknown }).text !== 'string'
  ) {
    return Response.json(
      { error: 'Request body must be JSON with a "text" string field.' },
      { status: 400 },
    );
  }

  const originalText = (rawBody as { text: string }).text.trim().replace(/\s+/g, ' ');
  if (originalText.length < MIN_QUERY_LENGTH) {
    return Response.json(
      { error: `Please enter at least ${MIN_QUERY_LENGTH} characters of hadith text to verify.` },
      { status: 400 },
    );
  }
  if (originalText.length > MAX_QUERY_LENGTH) {
    return Response.json(
      { error: `Please keep the submitted text under ${MAX_QUERY_LENGTH.toLocaleString('en-US')} characters.` },
      { status: 400 },
    );
  }

  const normalized = normalizeText(originalText);
  if (!normalized) {
    return Response.json(
      { error: 'No searchable letters or numbers were found in the submitted text.' },
      { status: 400 },
    );
  }

  const language = detectLanguage(originalText);
  const explicitReference = extractExplicitReference(originalText);
  const cacheKey = `${language}:${normalized}`;
  const cached = getCachedVerification(cacheKey);
  if (cached) {
    return Response.json({ ...cached, cached: true });
  }

  const input: ProviderSearchInput = {
    text: originalText,
    language,
    normalized,
    explicitReference,
  };

  try {
    // Stage 1: submit the query to all three providers concurrently.
    const providerOrder: ProviderId[] = ['kafela', 'fawaz', 'ummahapi'];
    const settled = await Promise.allSettled([
      searchKafela(input),
      searchFawaz(input),
      searchUmmahapi(input),
    ]);
    const outcomes: ProviderOutcome[] = settled.map((result, index) => {
      const provider = providerOrder[index];
      if (result.status === 'fulfilled') return result.value;
      return failedOutcome(provider, result.reason);
    });

    // Identify collection/number references from qualifying stage-1 matches
    // so the reference-only providers can cross-check the same narrations.
    const explicitKey = explicitReference
      ? canonicalRefKey(explicitReference.collectionKey, explicitReference.hadithNumber)
      : null;
    const existingByProvider: Record<ProviderId, Set<string>> = {
      kafela: new Set(),
      fawaz: new Set(),
      ummahapi: new Set(),
    };
    const candidateRefs: Array<{
      key: string;
      ref: ReferenceLookup;
      priority: number;
      score: number;
    }> = [];

    for (const outcome of outcomes) {
      if (outcome.pendingReferenceLookup) continue;
      for (const record of outcome.records) {
        const evaluation = evaluateRecordMatch(record, input.text, input.explicitReference);
        const ref = refForRecord(record);
        const refKey = ref ? canonicalRefKey(ref.collectionKey, ref.hadithNumber) : null;
        const qualifiesByReference = Boolean(explicitKey && refKey === explicitKey);
        if (!evaluation.matchLevel && !qualifiesByReference) continue;
        if (!ref || !refKey) continue;
        existingByProvider[outcome.provider].add(refKey);
        const kind = record.match?.kind;
        const priority =
          kind === 'quote' ? 0 : evaluation.matchLevel === 'exact' ? 1 : kind === 'reference' ? 2 : 3;
        candidateRefs.push({ key: refKey, ref, priority, score: evaluation.score });
      }
    }

    candidateRefs.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return b.score - a.score;
    });

    const lookupMap = new Map<string, ReferenceLookup>();
    if (explicitReference && explicitKey) {
      lookupMap.set(explicitKey, {
        collectionKey: explicitReference.collectionKey,
        hadithNumber: explicitReference.hadithNumber,
        referenceLabel: explicitReference.collectionName,
      });
    }
    for (const candidate of candidateRefs) {
      if (lookupMap.size >= 5) break;
      if (!lookupMap.has(candidate.key)) lookupMap.set(candidate.key, candidate.ref);
    }
    const lookupRefs = Array.from(lookupMap.values());

    // Stage 2: independent, concurrent reference cross-checks.
    const enrichmentTasks: Array<
      Promise<
        | { provider: ProviderId; records: NarrationRecord[]; notes: string[] }
        | { provider: ProviderId; outcome: ProviderOutcome }
      >
    > = [];

    if (lookupRefs.length > 0) {
      for (const outcome of outcomes) {
        if (
          outcome.provider === 'kafela' &&
          (outcome.pendingReferenceLookup ||
            outcome.status === 'success' ||
            outcome.status === 'no_results')
        ) {
          if (outcome.pendingReferenceLookup) {
            enrichmentTasks.push(
              lookupKafelaByRefs(lookupRefs, 'enrichment').then((referenceOutcome) => ({
                provider: 'kafela',
                outcome: referenceOutcome,
              })),
            );
          } else {
            enrichmentTasks.push(
              lookupKafelaByRefs(
                lookupRefs,
                'enrichment',
                existingByProvider.kafela,
              ).then((referenceOutcome) => ({
                provider: 'kafela',
                records: referenceOutcome.records,
                notes: referenceOutcome.notes || [],
              })),
            );
          }
        }
        if (
          outcome.provider === 'fawaz' &&
          (outcome.status === 'success' || outcome.status === 'no_results')
        ) {
          enrichmentTasks.push(
            enrichFawazByReferences(lookupRefs, existingByProvider.fawaz).then((result) => ({
              provider: 'fawaz',
              records: result.records,
              notes: result.notes,
            })),
          );
        }
        if (
          outcome.provider === 'ummahapi' &&
          (outcome.status === 'success' || outcome.status === 'no_results')
        ) {
          enrichmentTasks.push(
            enrichUmmahapiByReferences(lookupRefs, existingByProvider.ummahapi).then(
              (result) => ({
                provider: 'ummahapi',
                records: result.records,
                notes: result.notes,
              }),
            ),
          );
        }
      }
    }

    if (lookupRefs.length === 0) {
      outcomes.forEach((outcome, index) => {
        if (outcome.provider === 'kafela' && outcome.pendingReferenceLookup) {
          outcomes[index] = finalizePendingKafela(outcome);
        }
      });
    }

    if (enrichmentTasks.length > 0) {
      const enrichmentSettled = await Promise.allSettled(enrichmentTasks);
      enrichmentSettled.forEach((result) => {
        if (result.status === 'fulfilled') {
          const value = result.value;
          const index = outcomes.findIndex((outcome) => outcome.provider === value.provider);
          if (index < 0) return;
          if ('outcome' in value) {
            const previousLatency = outcomes[index].latencyMs ?? 0;
            outcomes[index] = {
              ...value.outcome,
              pendingReferenceLookup: false,
              latencyMs: previousLatency + (value.outcome.latencyMs ?? 0),
              notes: uniqueStrings([...(outcomes[index].notes || []), ...(value.outcome.notes || [])]),
            };
          } else {
            outcomes[index] = {
              ...outcomes[index],
              records: [...outcomes[index].records, ...value.records],
              rawResultCount: (outcomes[index].rawResultCount ?? 0) + value.records.length,
              notes: uniqueStrings([...(outcomes[index].notes || []), ...value.notes]),
            };
          }
        } else {
          // Enrichment failures must not discard stage-1 results. Note them on
          // all candidate providers that might have been enriching.
          const message = describeProviderError(result.reason, 'Reference lookup').message;
          outcomes.forEach((outcome, index) => {
            outcomes[index] = {
              ...outcome,
              notes: uniqueStrings([...(outcome.notes || []), message]),
            };
          });
        }
      });
    }

    // Defensive: never leave Kafela in a pending state.
    outcomes.forEach((outcome, index) => {
      if (outcome.provider === 'kafela' && outcome.pendingReferenceLookup) {
        outcomes[index] = finalizePendingKafela(outcome);
      }
    });

    const reconciled = reconcileResults(outcomes, input);
    const providers = outcomes.map((outcome) =>
      buildProviderStatusInfo(
        outcome,
        reconciled.providerMatchedCounts[outcome.provider] || 0,
        reconciled.narrations,
      ),
    );

    const usableCount = providers.filter(
      (provider) => provider.status === 'success' || provider.status === 'no_results',
    ).length;
    const unavailableCount = providers.filter(
      (provider) =>
        provider.status === 'unavailable' ||
        provider.status === 'error' ||
        provider.status === 'timeout',
    ).length;
    const availability: VerifyResponse['availability'] =
      unavailableCount === 0 ? 'full' : usableCount === 0 ? 'none' : 'partial';

    const narrations = reconciled.narrations;
    const exactCount = narrations.filter((narration) => narration.matchLevel === 'exact').length;
    const similarCount = narrations.filter((narration) => narration.matchLevel === 'similar').length;

    let overallMatch: VerifyResponse['summary']['overallMatch'];
    let overallLabel: VerifyResponse['summary']['overallLabel'];
    if (availability === 'none') {
      overallMatch = 'unavailable';
      overallLabel = 'Verification unavailable';
    } else if (exactCount > 0) {
      overallMatch = 'exact';
      overallLabel = 'Exact text match';
    } else if (similarCount > 0) {
      overallMatch = 'similar';
      overallLabel = 'Similar narration found';
    } else {
      overallMatch = 'none';
      overallLabel = 'No matching narration found';
    }

    const notes: string[] = [];
    if (availability === 'partial') {
      notes.push(
        'Partial verification: some providers were unavailable, so results reflect only the providers that responded.',
      );
    }
    if (availability === 'none') {
      notes.push('No provider was reachable or configured for this verification request.');
    }
    if (explicitReference) {
      notes.push(
        `Reference detected in query: ${explicitReference.collectionName} ${explicitReference.hadithNumber}.`,
      );
    }
    if (availability !== 'none' && narrations.length === 0) {
      notes.push(
        'None of the available providers returned a narration meeting the exact/near-exact matching threshold.',
      );
    }

    const response: VerifyResponse = {
      query: {
        original: originalText,
        normalized,
        language,
        languageLabel: languageLabel(language),
        explicitReference,
      },
      generatedAt: new Date().toISOString(),
      cached: false,
      providers,
      availability,
      summary: {
        overallMatch,
        overallLabel,
        exactCount,
        similarCount,
        totalNarrations: narrations.length,
        hasGradeDifferences: reconciled.gradeDifferences.length > 0,
        partialVerification: availability === 'partial',
        missingFields: narrations[0]?.missingFields || [],
      },
      narrations,
      gradeDifferences: reconciled.gradeDifferences,
      notes,
      disclaimer: DISCLAIMER,
    };

    setCachedVerification(cacheKey, response);
    return Response.json(response);
  } catch (error) {
    console.error('Hadith verification failed:', error);
    return Response.json(
      { error: 'Verification failed unexpectedly. Please try again.' },
      { status: 500 },
    );
  }
}
