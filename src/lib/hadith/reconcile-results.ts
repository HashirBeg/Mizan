import type {
  ExplicitReference,
  GradeDifference,
  GradeReport,
  MatchBasis,
  MatchLevel,
  NarrationRecord,
  ProviderId,
  ProviderOutcome,
  ProviderSearchInput,
  ReconciledNarration,
  ReconciledSource,
  RecordMatchEvaluation,
  RelatedNarration,
} from './types';
import {
  canonicalCollectionKey,
  canonicalRefKey,
  collectionDisplayName,
  extractCollectionFromReference,
  extractNumberFromReference,
  normalizeText,
} from './normalize-text';
import {
  evaluateRecordMatch,
  matchLabelFor,
  textSimilarityBetween,
} from './match-narrations';

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  kafela: 'Kafela API',
  fawaz: 'Fawaz Ahmed Hadith API',
  ummahapi: 'UmmahAPI',
};

export interface ReconcileOutput {
  narrations: ReconciledNarration[];
  gradeDifferences: GradeDifference[];
  providerMatchedCounts: Record<ProviderId, number>;
  totalUniqueNarrations: number;
}

interface WorkingRecord {
  record: NarrationRecord;
  evaluation: RecordMatchEvaluation;
  refKey: string | null;
  effectiveLevel: MatchLevel;
  effectiveBasis: MatchBasis;
  effectiveScore: number;
  isPrimary: boolean;
}

interface NarrationGroup {
  key: string;
  refKey: string | null;
  records: WorkingRecord[];
  level: MatchLevel;
  basis: MatchBasis;
  score: number;
  providerScore: number | null;
}

const MAX_RECONCILED_NARRATIONS = 10;

function isGradeTruthy(value: string | null | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}

export function gradeCategory(grade: string): 'authentic' | 'weak' | 'fabricated' | 'other' {
  const normalized = normalizeGradeLabel(grade);
  if (/mawdu|fabricated|forged|invented|موضوع|مكذوب/.test(normalized)) return 'fabricated';
  if (/daif|weak|munkar|shadh|matruk|wahin|ضعيف|منكر|شاذ|متروك|واه/.test(normalized)) {
    return 'weak';
  }
  if (/sahih|hasan|authentic|sound|good|صحيح|حسن/.test(normalized)) return 'authentic';
  return 'other';
}

export function normalizeGradeLabel(grade: string): string {
  let text = normalizeText(grade);
  text = text.replace(/\([^)]*\)/g, ' ');
  const replacements: Array<[RegExp, string]> = [
    [/صحيح/g, 'sahih'],
    [/حسن/g, 'hasan'],
    [/ضعيف/g, 'daif'],
    [/موضوع/g, 'mawdu'],
    [/منكر/g, 'munkar'],
    [/شاذ/g, 'shadh'],
    [/متروك/g, 'matruk'],
    [/لغيره/g, 'lighairihi'],
    [/لذاته/g, 'lidhatihi'],
    [/اسناده/g, 'isnad'],
    [/سنده/g, 'sanad'],
    [/\bauthentic\b/g, 'sahih'],
    [/\bsound\b/g, 'sahih'],
    [/\bgood\b/g, 'hasan'],
    [/\bweak\b/g, 'daif'],
    [/\bfabricated\b|\bforged\b|\binvented\b/g, 'mawdu'],
    [/\bhadith\b|\bnarration\b/g, ''],
  ];
  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim();
}

function canonicalVerdictClass(grade: string): string {
  const label = normalizeGradeLabel(grade);
  if (/mawdu|fabricated|forged/.test(label)) return 'mawdu';
  if (/munkar/.test(label)) return 'munkar';
  if (/daif|weak|shadh|matruk|wahin/.test(label)) return 'daif';
  if (/sahih|hasan|authentic/.test(label)) {
    const hasSahih = /sahih/.test(label);
    const hasHasan = /hasan/.test(label);
    if (hasSahih && !hasHasan) return 'sahih';
    if (hasHasan && !hasSahih) return 'hasan';
    if (hasSahih && hasHasan) return 'sahih';
    return 'authentic';
  }
  return 'other';
}

function recordRefKey(record: NarrationRecord): string | null {
  const direct = canonicalRefKey(record.collectionKey, record.hadithNumber);
  if (direct) return direct;
  const collectionKey =
    canonicalCollectionKey(record.collectionKey) ||
    canonicalCollectionKey(record.collection) ||
    extractCollectionFromReference(record.reference);
  const number =
    record.hadithNumber ||
    extractNumberFromReference(record.reference) ||
    (collectionKey ? null : null);
  return canonicalRefKey(collectionKey, number);
}

function explicitRefKey(ref: ExplicitReference | null): string | null {
  if (!ref) return null;
  return canonicalRefKey(ref.collectionKey, ref.hadithNumber);
}

function mergeStrings(a: string | null | undefined, b: string | null | undefined): string | null {
  const left = a?.trim();
  const right = b?.trim();
  if (!left) return right || null;
  if (!right) return left;
  return right.length > left.length ? right : left;
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function dedupeGrades(grades: GradeReport[]): GradeReport[] {
  const seen = new Set<string>();
  const result: GradeReport[] = [];
  for (const grade of grades) {
    if (!isGradeTruthy(grade.grade)) continue;
    const key = `${grade.provider}|${(grade.gradedBy || '').toLowerCase()}|${grade.grade
      .toLowerCase()
      .trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(grade);
  }
  return result;
}

function mergeRelated(
  left: RelatedNarration[] | undefined,
  right: RelatedNarration[] | undefined,
): RelatedNarration[] {
  const combined = [...(left || []), ...(right || [])];
  const seen = new Set<string>();
  const result: RelatedNarration[] = [];
  for (const item of combined) {
    const key = `${item.reference || ''}|${item.relation || ''}|${(item.english || item.arabic || '').slice(0, 60)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function mergeDuplicateRecords(records: NarrationRecord[]): NarrationRecord[] {
  const map = new Map<string, NarrationRecord>();
  for (const record of records) {
    const key = `${record.provider}:${record.providerRecordId}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        ...record,
        grades: dedupeGrades(record.grades),
        related: mergeRelated(undefined, record.related),
      });
      continue;
    }
    const existingKind = existing.match?.kind;
    const nextKind = record.match?.kind;
    const preferNextMatch =
      (nextKind === 'quote' && existingKind !== 'quote') ||
      (existing.match?.providerScore == null && record.match?.providerScore != null) ||
      ((record.match?.providerScore ?? -1) > (existing.match?.providerScore ?? -1) &&
        nextKind !== 'enrichment');
    const mergedMatch = preferNextMatch
      ? { ...(record.match || { kind: 'search' } as const) }
      : existing.match;
    const merged: NarrationRecord = {
      ...existing,
      providerUrl: existing.providerUrl || record.providerUrl,
      collection: existing.collection || record.collection,
      collectionKey: existing.collectionKey || record.collectionKey,
      book: existing.book || record.book,
      chapter: existing.chapter || record.chapter,
      hadithNumber: existing.hadithNumber || record.hadithNumber,
      reference: existing.reference || record.reference,
      arabic: mergeStrings(existing.arabic, record.arabic),
      matnArabic: mergeStrings(existing.matnArabic, record.matnArabic),
      english: mergeStrings(existing.english, record.english),
      narrator: existing.narrator || record.narrator,
      grades: dedupeGrades([...existing.grades, ...record.grades]),
      gradeSummary: existing.gradeSummary || record.gradeSummary,
      explanation: mergeStrings(existing.explanation, record.explanation),
      attribution: uniqueStrings([...existing.attribution, ...record.attribution]),
      licenseNotes: uniqueStrings([...existing.licenseNotes, ...record.licenseNotes]),
      textAvailability:
        existing.textAvailability === 'full' || record.textAvailability === 'full'
          ? 'full'
          : existing.textAvailability === 'reference_only' &&
              record.textAvailability === 'reference_only'
            ? 'reference_only'
            : 'partial',
      match: mergedMatch,
      related: mergeRelated(existing.related, record.related),
      matchedExcerpt: existing.matchedExcerpt || record.matchedExcerpt,
    };
    map.set(key, merged);
  }
  return Array.from(map.values());
}

function recordPrimaryText(record: NarrationRecord): string | null {
  return record.arabic || record.matnArabic || record.english || null;
}

function recordMatchPriority(record: NarrationRecord): number {
  const kind = record.match?.kind;
  if (kind === 'quote') return 0;
  if (kind === 'search') return 1;
  if (kind === 'reference') return 2;
  return 3;
}

function pickBestRecordField(
  records: WorkingRecord[],
  picker: (record: NarrationRecord) => string | null | undefined,
): string | null {
  let best: string | null = null;
  for (const item of records) {
    const value = picker(item.record)?.trim();
    if (!value) continue;
    if (!best) {
      best = value;
      continue;
    }
    const valueHasLatin = /[A-Za-z]/.test(value);
    const bestHasLatin = /[A-Za-z]/.test(best);
    if (valueHasLatin && !bestHasLatin) best = value;
  }
  return best;
}

function chooseReference(
  records: WorkingRecord[],
  collection: string | null,
  collectionKey: string | null,
  hadithNumber: string | null,
): string | null {
  if (collection && hadithNumber && collectionKey) {
    return `${collection} ${hadithNumber}`;
  }
  if (collection && hadithNumber && !collectionKey) {
    return `${collection} ${hadithNumber}`;
  }
  const candidates = uniqueStrings(records.map((item) => item.record.reference));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const aLatin = /[A-Za-z]/.test(a) ? 1 : 0;
    const bLatin = /[A-Za-z]/.test(b) ? 1 : 0;
    if (aLatin !== bLatin) return bLatin - aLatin;
    return a.length - b.length;
  });
  return candidates[0];
}

function providerLabel(provider: ProviderId): string {
  return PROVIDER_LABELS[provider] || provider;
}

function buildGroupNarration(group: NarrationGroup): ReconciledNarration {
  const ordered = [...group.records].sort((a, b) => {
    const aPriority = recordMatchPriority(a.record);
    const bPriority = recordMatchPriority(b.record);
    if (aPriority !== bPriority) return aPriority - bPriority;
    return b.effectiveScore - a.effectiveScore;
  });

  const refKey = group.refKey;
  const collectionKey =
    (refKey ? canonicalCollectionKey(refKey.split(':')[0]) : null) ||
    ordered.map((item) => canonicalCollectionKey(item.record.collectionKey)).find(Boolean) ||
    null;
  const knownCollection = collectionDisplayName(collectionKey);
  const fallbackCollection = pickBestRecordField(ordered, (r) => r.collection);
  const collection = knownCollection || fallbackCollection || null;
  const hadithNumber =
    (refKey ? refKey.slice(refKey.indexOf(':') + 1) : null) ||
    ordered.map((item) => item.record.hadithNumber).find((v) => Boolean(v)) ||
    null;

  const arabic = (() => {
    let best: string | null = null;
    for (const item of ordered) {
      for (const value of [item.record.arabic, item.record.matnArabic]) {
        const trimmed = value?.trim();
        if (!trimmed) continue;
        if (!best || trimmed.length > best.length) best = trimmed;
      }
    }
    return best;
  })();

  const english = (() => {
    let best: string | null = null;
    for (const item of ordered) {
      const trimmed = item.record.english?.trim();
      if (!trimmed) continue;
      if (!best || trimmed.length > best.length) best = trimmed;
    }
    return best;
  })();

  const narrator = pickBestRecordField(ordered, (r) => r.narrator);
  const book = pickBestRecordField(ordered, (r) => r.book);
  const chapter = pickBestRecordField(ordered, (r) => r.chapter);
  const reference = chooseReference(ordered, collection, collectionKey, hadithNumber);

  const grades = dedupeGrades(ordered.flatMap((item) => item.record.grades));
  const explanation = (() => {
    let best: string | null = null;
    for (const item of ordered) {
      const trimmed = item.record.explanation?.trim();
      if (!trimmed) continue;
      if (!best || trimmed.length > best.length) best = trimmed;
    }
    return best;
  })();

  const related = ordered
    .flatMap((item) => item.record.related || [])
    .filter((item, index, array) => {
      const key = `${item.reference || ''}|${item.relation || ''}|${(item.english || item.arabic || '').slice(0, 60)}`;
      return array.findIndex((other) => `${other.reference || ''}|${other.relation || ''}|${(other.english || other.arabic || '').slice(0, 60)}` === key) === index;
    })
    .slice(0, 5);

  const sources: ReconciledSource[] = ordered.map((item) => {
    const record = item.record;
    const kind = record.match?.kind || 'search';
    const providerScore =
      typeof record.match?.providerScore === 'number' && Number.isFinite(record.match.providerScore)
        ? record.match.providerScore
        : null;
    const sourceLevel = item.evaluation.matchLevel ?? (kind === 'enrichment' || kind === 'reference' ? group.level : null);
    const sourceBasis = item.evaluation.matchLevel ? item.evaluation.basis : group.basis;
    return {
      provider: record.provider,
      providerLabel: providerLabel(record.provider),
      providerRecordId: record.providerRecordId,
      url: record.providerUrl,
      reference: record.reference,
      collection: record.collection,
      book: record.book,
      chapter: record.chapter,
      hadithNumber: record.hadithNumber,
      sourceName: record.attribution[0] || null,
      attribution: record.attribution,
      licenseNotes: record.licenseNotes,
      matchKind: kind,
      providerLabelText: record.match?.providerLabel || null,
      providerScore,
      matchLevel: sourceLevel,
      matchBasis: sourceLevel ? sourceBasis : null,
      matchLabel: sourceLevel ? matchLabelFor(sourceLevel, sourceBasis || 'text') : 'Below match threshold',
      textSimilarity: item.evaluation.score,
      textAvailability: record.textAvailability,
      grades: record.grades,
    };
  });

  // Grading differences: compare the verdict class of every reported grade.
  const verdictClasses = new Map<string, GradeReport>();
  for (const grade of grades) {
    const verdict = canonicalVerdictClass(grade.grade);
    if (verdict === 'other') continue;
    if (!verdictClasses.has(verdict)) verdictClasses.set(verdict, grade);
  }
  const hasGradeDifferences = verdictClasses.size > 1;
  const differences = hasGradeDifferences
    ? uniqueStrings(
        grades.map((grade) => {
          const label = normalizeGradeLabel(grade.grade) || grade.grade;
          return `${label} — ${grade.gradedBy || 'unattributed'} (${providerLabel(grade.provider)})`;
        }),
      )
    : [];

  const missingFields: string[] = [];
  if (!arabic) missingFields.push('Arabic text');
  if (!english) missingFields.push('English translation');
  if (!narrator) missingFields.push('Narrator');
  if (!collection) missingFields.push('Collection');
  if (!book && !chapter) missingFields.push('Book / chapter');
  if (!hadithNumber && !reference) missingFields.push('Reference number');
  if (grades.length === 0) missingFields.push('Reported grade');

  const attribution = uniqueStrings(ordered.flatMap((item) => item.record.attribution));
  const licenseNotes = uniqueStrings(ordered.flatMap((item) => item.record.licenseNotes));
  const providerScore =
    ordered
      .map((item) => item.record.match?.providerScore)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
      .sort((a, b) => b - a)[0] ?? null;

  return {
    id: group.key,
    matchLevel: group.level,
    matchLabel:
      group.level === 'exact'
        ? 'Exact text match'
        : group.basis === 'reference'
          ? 'Matched by reference'
          : 'Similar narration found',
    matchBasis: group.basis,
    textSimilarity: Number(group.score.toFixed(4)),
    providerScore,
    collection,
    collectionKey: collectionKey || null,
    book,
    chapter,
    hadithNumber,
    reference,
    arabic,
    english,
    narrator,
    grades,
    explanation,
    related,
    sources,
    hasGradeDifferences,
    differences,
    missingFields,
    attribution,
    licenseNotes,
  };
}

function groupMatchesRecord(
  group: NarrationGroup,
  record: NarrationRecord,
  refKey: string | null,
): boolean {
  if (refKey && group.refKey) {
    return refKey === group.refKey;
  }
  if (refKey && !group.refKey) {
    const representative = group.records.find((item) => recordPrimaryText(item.record));
    const similarity = representative
      ? Math.max(
          textSimilarityBetween(record.arabic || record.matnArabic, representative.record.arabic || representative.record.matnArabic),
          textSimilarityBetween(record.english, representative.record.english),
        )
      : 0;
    return similarity >= 0.88;
  }
  if (!refKey && group.refKey) {
    // A record without a reference can still merge into a reference group if
    // its text is essentially the same narration.
    for (const item of group.records) {
      const similarity = Math.max(
        textSimilarityBetween(record.arabic || record.matnArabic, item.record.arabic || item.record.matnArabic),
        textSimilarityBetween(record.english, item.record.english),
      );
      if (similarity >= 0.9) return true;
    }
    return false;
  }
  // No references on either side: compare text.
  for (const item of group.records) {
    const similarity = Math.max(
      textSimilarityBetween(record.arabic || record.matnArabic, item.record.arabic || item.record.matnArabic),
      textSimilarityBetween(record.english, item.record.english),
    );
    if (similarity >= 0.85) return true;
  }
  return false;
}

export function reconcileResults(
  outcomes: ProviderOutcome[],
  query: ProviderSearchInput,
): ReconcileOutput {
  const allRecords = outcomes.flatMap((outcome) =>
    outcome.status === 'success' || outcome.status === 'no_results' ? outcome.records : [],
  );
  const deduped = mergeDuplicateRecords(allRecords);
  const explicitKey = explicitRefKey(query.explicitReference);

  const evaluated = deduped.map((record) => {
    const evaluation = evaluateRecordMatch(record, query.text, query.explicitReference);
    const refKey = recordRefKey(record);
    return { record, evaluation, refKey };
  });

  const primaryCandidates = evaluated.filter((item) => {
    if (item.record.match?.kind === 'enrichment') return false;
    if (item.evaluation.matchLevel) return true;
    if (explicitKey && item.refKey === explicitKey) return true;
    return false;
  });

  const primaryRefKeys = new Set<string>();
  for (const item of primaryCandidates) {
    if (item.refKey && item.evaluation.matchLevel) primaryRefKeys.add(item.refKey);
  }

  const working: WorkingRecord[] = [];
  for (const item of evaluated) {
    const { record, evaluation, refKey } = item;
    const kind = record.match?.kind || 'search';
    const isPrimary = primaryCandidates.includes(item);
    const isEnrichmentMatch =
      (kind === 'enrichment' || kind === 'reference') &&
      Boolean(
        (refKey && (primaryRefKeys.has(refKey) || refKey === explicitKey)) ||
          evaluation.matchLevel ||
          (explicitKey && refKey === explicitKey),
      );

    if (!isPrimary && !isEnrichmentMatch) continue;

    let effectiveLevel: MatchLevel;
    let effectiveBasis: MatchBasis;
    let effectiveScore: number;

    if (evaluation.matchLevel) {
      effectiveLevel = evaluation.matchLevel;
      effectiveBasis = evaluation.basis || 'text';
      effectiveScore = evaluation.score;
    } else if (refKey && refKey === explicitKey) {
      effectiveLevel = 'similar';
      effectiveBasis = 'reference';
      effectiveScore = 0;
    } else {
      effectiveLevel = 'similar';
      effectiveBasis = 'reference';
      effectiveScore = 0;
    }

    working.push({
      record,
      evaluation,
      refKey,
      effectiveLevel,
      effectiveBasis,
      effectiveScore,
      isPrimary: isPrimary || Boolean(evaluation.matchLevel && kind !== 'enrichment'),
    });
  }

  // Sort so the strongest primary records establish groups first.
  working.sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (a.effectiveLevel !== b.effectiveLevel) return a.effectiveLevel === 'exact' ? -1 : 1;
    if (b.effectiveScore !== a.effectiveScore) return b.effectiveScore - a.effectiveScore;
    return recordMatchPriority(a.record) - recordMatchPriority(b.record);
  });

  const groups: NarrationGroup[] = [];
  working.forEach((item, index) => {
    let group = groups.find((candidate) => groupMatchesRecord(candidate, item.record, item.refKey));
    if (!group) {
      group = {
        key: item.refKey
          ? `ref:${item.refKey}`
          : `text:${normalizeText(recordPrimaryText(item.record) || item.record.providerRecordId).slice(0, 60) || item.record.id}-${index}`,
        refKey: item.refKey,
        records: [],
        level: 'similar',
        basis: 'reference',
        score: 0,
        providerScore: null,
      };
      groups.push(group);
    }
    if (!group.refKey && item.refKey) group.refKey = item.refKey;
    group.records.push(item);

    if (item.isPrimary) {
      if (item.effectiveLevel === 'exact') {
        group.level = 'exact';
        group.basis = item.effectiveBasis;
        group.score = Math.max(group.score, item.effectiveScore, 1);
      } else if (group.level !== 'exact') {
        if (group.records.filter((r) => r.isPrimary).length === 1) {
          group.basis = item.effectiveBasis;
        } else if (item.effectiveBasis === 'text' && group.basis === 'reference') {
          group.basis = 'text';
        } else {
          group.basis = group.basis || item.effectiveBasis;
        }
        group.score = Math.max(group.score, item.effectiveScore);
        if (group.level !== 'similar') group.level = 'similar';
      }
    }
    if (item.effectiveLevel === 'exact' && item.evaluation.matchLevel) {
      group.level = 'exact';
      group.score = 1;
      group.basis = item.effectiveBasis;
    }
    const score = item.record.match?.providerScore;
    if (typeof score === 'number' && Number.isFinite(score)) {
      group.providerScore = Math.max(group.providerScore ?? 0, score);
    }
  });

  for (const group of groups) {
    const hasPrimary = group.records.some((item) => item.isPrimary);
    if (!hasPrimary) {
      group.level = 'similar';
      group.basis = 'reference';
      group.score = 0;
    } else if (group.level !== 'exact' && group.score === 0) {
      group.basis = 'reference';
      group.level = 'similar';
    }
  }

  groups.sort((a, b) => {
    if (a.level !== b.level) return a.level === 'exact' ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    if ((b.providerScore ?? -1) !== (a.providerScore ?? -1)) {
      return (b.providerScore ?? -1) - (a.providerScore ?? -1);
    }
    return 0;
  });

  const providerMatchedCounts: Record<ProviderId, number> = {
    kafela: 0,
    fawaz: 0,
    ummahapi: 0,
  };
  for (const group of groups) {
    const providers = new Set(group.records.map((item) => item.record.provider));
    for (const provider of providers) providerMatchedCounts[provider] += 1;
  }

  const totalUniqueNarrations = groups.length;
  const narrations = groups
    .slice(0, MAX_RECONCILED_NARRATIONS)
    .map((group) => buildGroupNarration(group));

  const gradeDifferences: GradeDifference[] = narrations
    .filter((narration) => narration.hasGradeDifferences)
    .map((narration) => {
      const verdicts = uniqueStrings(
        narration.grades.map(
          (grade) =>
            `${grade.grade}|${grade.gradedBy || ''}|${grade.provider}`,
        ),
      ).map((serialized) => {
        const [grade, gradedBy, provider] = serialized.split('|');
        return {
          grade,
          gradedBy: gradedBy || null,
          provider: provider as ProviderId,
        };
      });
      const classes = Array.from(
        new Set(
          narration.grades
            .map((grade) => canonicalVerdictClass(grade.grade))
            .filter((value) => value !== 'other'),
        ),
      );
      return {
        narrationId: narration.id,
        reference: narration.reference,
        verdicts,
        summary: `Attributed sources report different verdict classes (${classes.join(' vs ')}) for this narration.`,
      };
    });

  return {
    narrations,
    gradeDifferences,
    providerMatchedCounts,
    totalUniqueNarrations,
  };
}
