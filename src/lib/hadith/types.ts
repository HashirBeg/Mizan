export type ProviderId = 'hadithub' | 'sunnah' | 'madeenan';

export type QueryLanguage = 'arabic' | 'english' | 'mixed' | 'unknown';

export type MatchLevel = 'exact' | 'similar';

export type MatchBasis = 'text' | 'provider-wording' | 'reference';

export type ProviderOutcomeStatus =
  | 'success'
  | 'no_results'
  | 'unavailable'
  | 'error'
  | 'timeout';

export type ProviderStatusLabel = 'Successful' | 'No result' | 'Unavailable';

export type OverallMatch = 'exact' | 'similar' | 'none' | 'unavailable';

export type OverallMatchLabel =
  | 'Exact text match'
  | 'Similar narration found'
  | 'No matching narration found'
  | 'Verification unavailable';

export interface ExplicitReference {
  collectionKey: string;
  collectionName: string;
  hadithNumber: string;
  raw: string;
}

export interface GradeReport {
  grade: string;
  gradedBy: string | null;
  provider: ProviderId;
  sourceName?: string | null;
}

export interface RelatedNarration {
  reference: string | null;
  arabic?: string | null;
  english?: string | null;
  grade?: string | null;
  gradedBy?: string | null;
  url?: string | null;
  relation?: string | null;
}

export interface ProviderMatchMeta {
  kind: 'search' | 'quote' | 'reference' | 'enrichment';
  providerScore?: number | null;
  providerLabel?: string | null;
  rank?: number | null;
}

export interface NarrationRecord {
  id: string;
  provider: ProviderId;
  providerRecordId: string;
  providerUrl: string | null;
  collection: string | null;
  collectionKey: string | null;
  book: string | null;
  chapter: string | null;
  hadithNumber: string | null;
  reference: string | null;
  arabic: string | null;
  matnArabic: string | null;
  english: string | null;
  narrator: string | null;
  grades: GradeReport[];
  gradeSummary: string | null;
  explanation: string | null;
  attribution: string[];
  licenseNotes: string[];
  textAvailability: 'full' | 'partial' | 'reference_only';
  match?: ProviderMatchMeta;
  related?: RelatedNarration[];
  matchedExcerpt?: string | null;
}

export interface ProviderOutcome {
  provider: ProviderId;
  label: string;
  status: ProviderOutcomeStatus;
  message: string;
  configured: boolean;
  docsUrl: string;
  records: NarrationRecord[];
  rawResultCount?: number;
  latencyMs?: number;
  attribution?: string[];
  notes?: string[];
  pendingReferenceLookup?: boolean;
}

export interface ProviderSearchInput {
  text: string;
  language: QueryLanguage;
  normalized: string;
  explicitReference: ExplicitReference | null;
}

export interface ReferenceLookup {
  collectionKey: string;
  hadithNumber: string;
  referenceLabel?: string | null;
}

export interface RecordMatchEvaluation {
  matchLevel: MatchLevel | null;
  score: number;
  basis: MatchBasis | null;
  method: string;
  matchedField: 'arabic' | 'english' | null;
}

export interface ProviderRecordSummary {
  providerRecordId: string;
  reference: string | null;
  collection: string | null;
  hadithNumber: string | null;
  url: string | null;
  matchKind: ProviderMatchMeta['kind'];
  providerLabel: string | null;
  providerScore: number | null;
  matchLevel: MatchLevel | null;
  matchLabel: string;
  textSimilarity: number;
  gradeSummary: string | null;
  attribution: string[];
}

export interface ProviderStatusInfo {
  provider: ProviderId;
  label: string;
  status: ProviderOutcomeStatus;
  statusLabel: ProviderStatusLabel;
  message: string;
  configured: boolean;
  docsUrl: string;
  resultCount: number;
  rawResultCount: number;
  latencyMs?: number;
  attribution: string[];
  notes: string[];
  results: ProviderRecordSummary[];
}

export interface ReconciledSource {
  provider: ProviderId;
  providerLabel: string;
  providerRecordId: string;
  url: string | null;
  reference: string | null;
  collection: string | null;
  book: string | null;
  chapter: string | null;
  hadithNumber: string | null;
  sourceName: string | null;
  attribution: string[];
  licenseNotes: string[];
  matchKind: ProviderMatchMeta['kind'];
  providerLabelText: string | null;
  providerScore: number | null;
  matchLevel: MatchLevel | null;
  matchBasis: MatchBasis | null;
  matchLabel: string;
  textSimilarity: number;
  textAvailability: NarrationRecord['textAvailability'];
  grades: GradeReport[];
}

export interface GradeDifference {
  narrationId: string;
  reference: string | null;
  verdicts: Array<{
    grade: string;
    gradedBy: string | null;
    provider: ProviderId;
  }>;
  summary: string;
}

export interface ReconciledNarration {
  id: string;
  matchLevel: MatchLevel;
  matchLabel: 'Exact text match' | 'Similar narration found' | 'Matched by reference';
  matchBasis: MatchBasis;
  textSimilarity: number;
  providerScore: number | null;
  collection: string | null;
  collectionKey: string | null;
  book: string | null;
  chapter: string | null;
  hadithNumber: string | null;
  reference: string | null;
  arabic: string | null;
  english: string | null;
  narrator: string | null;
  grades: GradeReport[];
  explanation: string | null;
  related: RelatedNarration[];
  sources: ReconciledSource[];
  hasGradeDifferences: boolean;
  differences: string[];
  missingFields: string[];
  attribution: string[];
  licenseNotes: string[];
}

export interface VerifyRequest {
  text: string;
}

export interface VerifyResponse {
  query: {
    original: string;
    normalized: string;
    language: QueryLanguage;
    languageLabel: string;
    explicitReference: ExplicitReference | null;
  };
  generatedAt: string;
  cached: boolean;
  providers: ProviderStatusInfo[];
  availability: 'full' | 'partial' | 'none';
  summary: {
    overallMatch: OverallMatch;
    overallLabel: OverallMatchLabel;
    exactCount: number;
    similarCount: number;
    totalNarrations: number;
    hasGradeDifferences: boolean;
    partialVerification: boolean;
    missingFields: string[];
  };
  narrations: ReconciledNarration[];
  gradeDifferences: GradeDifference[];
  notes: string[];
  disclaimer: string;
}

export interface VerifyErrorResponse {
  error: string;
}
