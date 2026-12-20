import type {
  ExplicitReference,
  NarrationRecord,
  QueryLanguage,
  RecordMatchEvaluation,
} from './types';
import { contentTokens, detectLanguage, normalizeText } from './normalize-text';

interface LexicalScore {
  score: number;
  coverage: number;
  dice: number;
  charScore: number;
  exact: boolean;
  queryTokenCount: number;
}

const SIMILAR_SCORE_THRESHOLD = 0.5;
const SIMILAR_COVERAGE_THRESHOLD = 0.75;
const NEAR_VERBATIM_CHAR_THRESHOLD = 0.62;

function trigramDice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (value: string): Map<string, number> => {
    const map = new Map<string, number>();
    const padded = ` ${value} `;
    if (padded.length < 3) {
      map.set(padded, 1);
      return map;
    }
    for (let i = 0; i <= padded.length - 3; i += 1) {
      const gram = padded.slice(i, i + 3);
      map.set(gram, (map.get(gram) || 0) + 1);
    }
    return map;
  };
  const aGrams = grams(a);
  const bGrams = grams(b);
  let overlap = 0;
  let aTotal = 0;
  let bTotal = 0;
  for (const count of aGrams.values()) aTotal += count;
  for (const count of bGrams.values()) bTotal += count;
  for (const [gram, count] of aGrams) {
    const other = bGrams.get(gram);
    if (other) overlap += Math.min(count, other);
  }
  if (aTotal + bTotal === 0) return 0;
  return (2 * overlap) / (aTotal + bTotal);
}

export function hasPhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  if (haystack === needle) return true;
  return (
    haystack.startsWith(`${needle} `) ||
    haystack.endsWith(` ${needle}`) ||
    haystack.includes(` ${needle} `)
  );
}

function scoreLexical(queryNormalized: string, candidateNormalized: string): LexicalScore {
  const empty: LexicalScore = {
    score: 0,
    coverage: 0,
    dice: 0,
    charScore: 0,
    exact: false,
    queryTokenCount: 0,
  };
  if (!queryNormalized || !candidateNormalized) return empty;

  const queryContent = contentTokens(queryNormalized);
  const candidateContent = contentTokens(candidateNormalized);
  const querySet = new Set(queryContent);
  const candidateSet = new Set(candidateContent);
  const queryTokenCount = querySet.size;

  let intersection = 0;
  for (const token of querySet) {
    if (candidateSet.has(token)) intersection += 1;
  }

  const coverage = queryTokenCount > 0 ? intersection / queryTokenCount : 0;
  const dice =
    queryTokenCount + candidateSet.size > 0
      ? (2 * intersection) / (queryTokenCount + candidateSet.size)
      : 0;
  const charScore = trigramDice(queryNormalized, candidateNormalized);

  // Exact: identical, verbatim phrase inside the narration, or the narration's
  // main text fully contained in a longer submitted passage.
  const queryIsLongEnough = queryNormalized.length >= 8 && queryNormalized.split(' ').length >= 2;
  const candidateIsLongEnough =
    candidateNormalized.length >= 20 && candidateNormalized.split(' ').length >= 3;
  const exact =
    (queryIsLongEnough && hasPhrase(candidateNormalized, queryNormalized)) ||
    (candidateIsLongEnough && hasPhrase(queryNormalized, candidateNormalized));

  if (exact) {
    return {
      score: 1,
      coverage: 1,
      dice: Math.max(dice, 0.5),
      charScore: Math.max(charScore, 0.9),
      exact: true,
      queryTokenCount,
    };
  }

  const tokenScore = 0.75 * coverage + 0.25 * dice;
  const score = Math.min(1, Math.max(tokenScore, 0.85 * charScore));
  return { score, coverage, dice, charScore, exact: false, queryTokenCount };
}

function candidateFieldsForLanguage(
  record: NarrationRecord,
  language: QueryLanguage,
): Array<{ field: 'arabic' | 'english'; text: string }> {
  const fields: Array<{ field: 'arabic' | 'english'; text: string }> = [];
  if (language === 'arabic' || language === 'mixed' || language === 'unknown') {
    if (record.arabic) fields.push({ field: 'arabic', text: record.arabic });
    if (record.matnArabic) fields.push({ field: 'arabic', text: record.matnArabic });
  }
  if (language === 'english' || language === 'mixed' || language === 'unknown') {
    if (record.english) fields.push({ field: 'english', text: record.english });
  }
  return fields;
}

function providerWordingMatch(record: NarrationRecord): {
  level: 'exact' | 'similar' | null;
  score: number | null;
  method: string;
} {
  const meta = record.match;
  if (!meta) return { level: null, score: null, method: '' };
  const label = (meta.providerLabel || '').toLowerCase().trim();
  const confidence =
    typeof meta.providerScore === 'number' && Number.isFinite(meta.providerScore)
      ? meta.providerScore
      : null;

  if (meta.kind === 'quote') {
    const labelExact = /exact\s*(wording|match|quote)?\b/.test(label) && !/partial|non/.test(label);
    if (labelExact || (confidence !== null && confidence >= 0.92)) {
      return {
        level: 'exact',
        score: Math.max(confidence ?? 0.92, 0.92),
        method: 'provider-exact-wording',
      };
    }
    const labelPossible = /possible|near|partial|close|similar|related/.test(label);
    if ((confidence !== null && confidence >= 0.45) || labelPossible) {
      return {
        level: 'similar',
        score: Math.max(confidence ?? 0.5, 0.5),
        method: 'provider-wording-similarity',
      };
    }
  }
  return { level: null, score: null, method: '' };
}

function isReferenceOnlyQuery(queryText: string, explicitReference: ExplicitReference | null): boolean {
  if (!explicitReference) return false;
  const queryTokens = contentTokens(queryText);
  const remaining = [...queryTokens];
  for (const token of contentTokens(explicitReference.raw)) {
    const index = remaining.indexOf(token);
    if (index >= 0) remaining.splice(index, 1);
  }
  return remaining.length < 2;
}

export function evaluateRecordMatch(
  record: NarrationRecord,
  queryText: string,
  explicitReference: ExplicitReference | null = null,
): RecordMatchEvaluation {
  if (isReferenceOnlyQuery(queryText, explicitReference)) {
    // A query such as "Sahih al-Bukhari 1" is a reference lookup, not hadith
    // text. Do not let collection names produce spurious lexical matches.
    return {
      matchLevel: null,
      score: 0,
      basis: null,
      method: 'reference-only-query',
      matchedField: null,
    };
  }
  const queryNormalized = normalizeText(queryText);
  const language = detectLanguage(queryText);
  const fields = candidateFieldsForLanguage(record, language);

  let bestScore = 0;
  let bestCoverage = 0;
  let bestCharScore = 0;
  let bestExact = false;
  let bestField: 'arabic' | 'english' | null = null;

  for (const candidate of fields) {
    const candidateNormalized = normalizeText(candidate.text);
    if (!candidateNormalized) continue;
    const scored = scoreLexical(queryNormalized, candidateNormalized);
    if (scored.exact && !bestExact) {
      bestExact = true;
      bestScore = 1;
      bestCoverage = 1;
      bestCharScore = 1;
      bestField = candidate.field;
    } else if (!bestExact && scored.score > bestScore) {
      bestScore = scored.score;
      bestCoverage = scored.coverage;
      bestCharScore = scored.charScore;
      bestField = candidate.field;
    }
  }

  const wording = providerWordingMatch(record);

  if (bestExact) {
    return {
      matchLevel: 'exact',
      score: 1,
      basis: 'text',
      method: 'verbatim-text',
      matchedField: bestField,
    };
  }

  const lexicalLevel: 'similar' | null =
    (bestScore >= SIMILAR_SCORE_THRESHOLD && bestCoverage >= SIMILAR_COVERAGE_THRESHOLD) ||
    (bestCharScore >= NEAR_VERBATIM_CHAR_THRESHOLD && bestScore >= 0.45)
      ? 'similar'
      : null;

  if (wording.level === 'exact' && fields.length > 0) {
    // The provider reports an exact wording match. Keep it exact even when the
    // available translation is paraphrased rather than word-for-word.
    return {
      matchLevel: 'exact',
      score: Math.max(bestScore, wording.score ?? 0.92),
      basis: 'provider-wording',
      method: wording.method,
      matchedField: bestField,
    };
  }

  if (lexicalLevel === 'similar') {
    const score = Math.max(bestScore, wording.level === 'similar' ? wording.score ?? 0 : 0);
    return {
      matchLevel: 'similar',
      score,
      basis: 'text',
      method: wording.level === 'similar' ? `${wording.method}+lexical` : 'lexical-similarity',
      matchedField: bestField,
    };
  }

  if (wording.level === 'similar' || wording.level === 'exact') {
    return {
      matchLevel: wording.level === 'exact' ? 'exact' : 'similar',
      score: Math.max(bestScore, wording.score ?? 0.5),
      basis: 'provider-wording',
      method: wording.method,
      matchedField: bestField,
    };
  }

  return {
    matchLevel: fields.length > 0 ? null : null,
    score: bestScore,
    basis: null,
    method: 'below-threshold',
    matchedField: bestField,
  };
}

export function textSimilarityBetween(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return 0;
  const aNorm = normalizeText(a);
  const bNorm = normalizeText(b);
  if (!aNorm || !bNorm) return 0;
  if (aNorm === bNorm) return 1;
  const scored = scoreLexical(aNorm, bNorm);
  return scored.exact ? 1 : scored.score;
}

export function matchLabelFor(level: 'exact' | 'similar', basis: string): string {
  if (level === 'exact') return 'Exact text match';
  if (basis === 'reference') return 'Matched by reference';
  return 'Similar narration found';
}
