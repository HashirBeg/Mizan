'use client';

import React from 'react';
import type {
  GradeReport,
  ProviderStatusInfo,
  ReconciledNarration,
  ReconciledSource,
  RelatedNarration,
  VerifyResponse,
} from '@/lib/hadith/types';

interface VerificationResultsProps {
  response: VerifyResponse;
  onReset?: () => void;
}

const PROVIDER_NAMES: Record<string, string> = {
  kafela: 'Kafela API',
  fawaz: 'Fawaz Ahmed',
  ummahapi: 'UmmahAPI',
};

function formatPercent(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const clamped = Math.max(0, Math.min(1, value));
  return `${Math.round(clamped * 100)}%`;
}

function formatLatency(ms: number | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function providerStatusStyles(provider: ProviderStatusInfo): {
  dot: string;
  text: string;
  chip: string;
} {
  if (provider.status === 'success') {
    return {
      dot: 'bg-[#c9a86a]',
      text: 'text-[#ecd7ad]',
      chip: 'border-[#c9a86a]/35 bg-[#c9a86a]/12 text-[#f0dfbd]',
    };
  }
  if (provider.status === 'no_results') {
    return {
      dot: 'bg-white/40',
      text: 'text-white/70',
      chip: 'border-white/15 bg-white/[0.04] text-white/65',
    };
  }
  return {
    dot: 'bg-[#b56f5c]',
    text: 'text-[#e3b4a6]',
    chip: 'border-[#b56f5c]/35 bg-[#b56f5c]/12 text-[#ecc4b8]',
  };
}

function overallBadgeStyles(match: VerifyResponse['summary']['overallMatch']): string {
  if (match === 'exact') {
    return 'border-[#c9a86a]/55 bg-[#c9a86a]/18 text-[#f4e3bd]';
  }
  if (match === 'similar') {
    return 'border-[#b08d57]/45 bg-[#b08d57]/14 text-[#ecd9b3]';
  }
  if (match === 'unavailable') {
    return 'border-[#b56f5c]/40 bg-[#b56f5c]/12 text-[#ecc4b8]';
  }
  return 'border-white/15 bg-white/[0.04] text-white/70';
}

function matchBadgeStyles(matchLevel: ReconciledNarration['matchLevel'], basis: string): string {
  if (matchLevel === 'exact') return 'border-[#c9a86a]/55 bg-[#c9a86a]/18 text-[#f4e3bd]';
  if (basis === 'reference') return 'border-white/20 bg-white/[0.05] text-white/75';
  return 'border-[#b08d57]/45 bg-[#b08d57]/14 text-[#ecd9b3]';
}

function kindLabel(kind: string): string {
  switch (kind) {
    case 'quote':
      return 'Quote / wording search';
    case 'search':
      return 'Text search';
    case 'reference':
      return 'Reference lookup';
    case 'enrichment':
      return 'Reference verification';
    default:
      return kind;
  }
}

const SectionHeading: React.FC<{ children: React.ReactNode; hint?: string }> = ({ children, hint }) => (
  <div className="mb-2 flex items-baseline justify-between gap-3">
    <h3 className="font-condensed text-[11px] font-semibold uppercase tracking-[0.22em] text-[#c9a86a]">
      {children}
    </h3>
    {hint ? <span className="font-sans text-[11px] text-white/40">{hint}</span> : null}
  </div>
);

const GradeList: React.FC<{ grades: GradeReport[] }> = ({ grades }) => {
  if (grades.length === 0) {
    return <p className="font-sans text-sm text-white/50">No grading reported by available sources.</p>;
  }
  return (
    <ul className="space-y-1.5">
      {grades.map((grade, index) => (
        <li
          key={`${grade.provider}-${grade.gradedBy || 'na'}-${grade.grade}-${index}`}
          className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2"
        >
          <span className="font-sans text-sm font-medium text-[#f1e5cc]">{grade.grade}</span>
          <span className="font-sans text-xs text-white/55">
            — {grade.gradedBy ? grade.gradedBy : 'attribution not stated'}
          </span>
          <span className="ml-auto rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-condensed text-[10px] uppercase tracking-[0.12em] text-white/50">
            via {PROVIDER_NAMES[grade.provider] || grade.provider}
          </span>
        </li>
      ))}
    </ul>
  );
};

const SourceRecord: React.FC<{ source: ReconciledSource }> = ({ source }) => {
  const hasDetails =
    source.attribution.length > 0 ||
    source.licenseNotes.length > 0 ||
    Boolean(source.url) ||
    Boolean(source.providerLabelText);
  return (
    <details className="group rounded-xl border border-white/10 bg-white/[0.025]">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="font-condensed text-xs font-semibold uppercase tracking-[0.14em] text-[#e6d2ab]">
          {source.providerLabel}
        </span>
        <span className="font-sans text-sm text-white/80">{source.reference || 'Reference not provided'}</span>
        <span className="rounded-full border border-white/10 px-2 py-0.5 font-condensed text-[10px] uppercase tracking-[0.1em] text-white/50">
          {kindLabel(source.matchKind)}
        </span>
        {source.matchLevel ? (
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-condensed text-[10px] uppercase tracking-[0.1em] text-white/60">
            {source.matchLabel}
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-2 font-sans text-[11px] text-white/45">
          {source.providerScore != null ? `Relevance ${formatPercent(source.providerScore)}` : null}
          {source.providerScore != null ? <span aria-hidden>·</span> : null}
          Text {formatPercent(source.textSimilarity)}
          {hasDetails ? <span className="text-white/35 transition-transform group-open:rotate-90">▸</span> : null}
        </span>
      </summary>
      <div className="border-t border-white/8 px-3 py-2.5 font-sans text-xs text-white/50">
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          <div className="flex gap-1.5">
            <dt className="text-white/40">Record ID:</dt>
            <dd className="break-all text-white/65">{source.providerRecordId}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-white/40">Match basis:</dt>
            <dd className="text-white/65">
              {source.providerLabelText ? source.providerLabelText : kindLabel(source.matchKind)}
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-white/40">Provider score:</dt>
            <dd className="text-white/65">
              {source.providerScore != null ? formatPercent(source.providerScore) : 'Not applicable'}
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-white/40">Text similarity:</dt>
            <dd className="text-white/65">{formatPercent(source.textSimilarity)}</dd>
          </div>
        </dl>
        {source.grades.length > 0 ? (
          <div className="mt-2">
            <p className="mb-1 font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">
              Grading as reported by this source
            </p>
            <ul className="space-y-0.5">
              {source.grades.map((grade, index) => (
                <li key={`${grade.gradedBy || 'na'}-${grade.grade}-${index}`} className="text-white/60">
                  {grade.grade}
                  {grade.gradedBy ? ` — ${grade.gradedBy}` : ''}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {source.attribution.length > 0 ? (
          <div className="mt-2">
            <p className="mb-1 font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">Attribution</p>
            <ul className="space-y-0.5">
              {source.attribution.map((item, index) => (
                <li key={`${item}-${index}`} className="text-white/55">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {source.licenseNotes.length > 0 ? (
          <p className="mt-2 text-white/45">
            <span className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">License: </span>
            {source.licenseNotes.join(' ')}
          </p>
        ) : null}
        {source.url ? (
          <a
            href={source.url}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-2 inline-flex text-[#d9bd8a] underline decoration-[#d9bd8a]/30 underline-offset-4 hover:text-[#f0dfbd]"
          >
            Open record ↗
          </a>
        ) : null}
      </div>
    </details>
  );
};

const RelatedList: React.FC<{ related: RelatedNarration[] }> = ({ related }) => (
  <details className="group rounded-xl border border-white/8 bg-white/[0.02]">
    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 font-condensed text-xs font-semibold uppercase tracking-[0.14em] text-white/60 [&::-webkit-details-marker]:hidden">
      <span className="text-white/35 transition-transform group-open:rotate-90">▸</span>
      Other versions / related narrations ({related.length})
    </summary>
    <ul className="space-y-2 border-t border-white/8 px-3 py-2.5">
      {related.map((item, index) => (
        <li key={`${item.reference || 'related'}-${index}`} className="font-sans text-xs text-white/55">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-white/80">{item.reference || 'Reference not provided'}</span>
            {item.relation ? (
              <span className="rounded-full border border-white/10 px-2 py-0.5 font-condensed text-[10px] uppercase tracking-[0.1em] text-white/45">
                {item.relation}
              </span>
            ) : null}
            {item.grade ? (
              <span className="text-white/55">
                {item.grade}
                {item.gradedBy ? ` — ${item.gradedBy}` : ''}
              </span>
            ) : null}
          </div>
          {item.english ? <p className="mt-1 line-clamp-2 text-white/45">{item.english}</p> : null}
        </li>
      ))}
    </ul>
  </details>
);

const NarrationCard: React.FC<{ narration: ReconciledNarration; index: number }> = ({
  narration,
  index,
}) => {
  const showReferenceBasis = narration.matchBasis === 'reference';
  const showProviderBasis = narration.matchBasis === 'provider-wording';

  return (
    <article
      id={`narration-${index}`}
      className="rounded-2xl border border-white/12 bg-black/15 p-4 sm:p-5"
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.05)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-1 font-condensed text-[11px] font-semibold uppercase tracking-[0.14em] ${matchBadgeStyles(
                narration.matchLevel,
                narration.matchBasis,
              )}`}
            >
              {narration.matchLabel}
            </span>
            {narration.hasGradeDifferences ? (
              <span className="rounded-full border border-[#b56f5c]/40 bg-[#b56f5c]/12 px-2.5 py-1 font-condensed text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ecc4b8]">
                Different grading reports
              </span>
            ) : null}
          </div>
          <h4 className="mt-2 font-condensed text-xl font-semibold tracking-wide text-[#f4ead6]">
            {narration.reference || narration.collection || 'Narration reference not provided'}
          </h4>
          {narration.collection && narration.reference && narration.reference !== narration.collection ? (
            <p className="mt-0.5 font-sans text-xs text-white/45">{narration.collection}</p>
          ) : null}
        </div>
        <div className="min-w-[9.5rem] text-right">
          <p className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">
            Text similarity (not authenticity)
          </p>
          <p className="font-condensed text-lg font-semibold text-[#e6d2ab]">
            {formatPercent(narration.textSimilarity)}
          </p>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#8f6e3f] to-[#d8b678]"
              style={{ width: `${Math.round(Math.max(0, Math.min(1, narration.textSimilarity)) * 100)}%` }}
            />
          </div>
          <p className="mt-1 font-sans text-[10px] leading-snug text-white/35">
            Measures text overlap only — not an authenticity grade.
          </p>
        </div>
      </div>

      {showReferenceBasis || showProviderBasis ? (
        <p className="mt-2 font-sans text-[11px] text-white/45">
          {showReferenceBasis
            ? 'Matched through a collection/number reference lookup; no direct quoted text was available to compare.'
            : 'Match supported by the provider’s wording/quote match signal in addition to lexical comparison.'}
        </p>
      ) : null}

      <div className="mt-4 space-y-3">
        <div className="rounded-xl border border-white/8 bg-white/[0.025] px-4 py-3">
          <p className="mb-1.5 font-condensed text-[10px] uppercase tracking-[0.2em] text-[#c9a86a]/80">
            Arabic narration
          </p>
          {narration.arabic ? (
            <p
              dir="rtl"
              lang="ar"
              className="font-serif text-right text-[1.12rem] leading-[2.05] text-[#f3ead8] sm:text-[1.2rem]"
            >
              {narration.arabic}
            </p>
          ) : (
            <p className="font-sans text-sm text-white/45">
              Arabic text was not provided by the available sources for this record.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-white/8 bg-white/[0.025] px-4 py-3">
          <p className="mb-1.5 font-condensed text-[10px] uppercase tracking-[0.2em] text-[#c9a86a]/80">
            English translation
          </p>
          {narration.english ? (
            <p className="font-sans text-sm leading-relaxed text-white/80">{narration.english}</p>
          ) : (
            <p className="font-sans text-sm text-white/45">
              English translation was not provided by the available sources for this record.
            </p>
          )}
        </div>
      </div>

      <dl className="mt-4 grid gap-2 font-sans text-xs sm:grid-cols-2">
        <div className="rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
          <dt className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">Narrator</dt>
          <dd className="mt-0.5 text-white/75">{narration.narrator || 'Not provided'}</dd>
        </div>
        <div className="rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
          <dt className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">Collection</dt>
          <dd className="mt-0.5 text-white/75">{narration.collection || 'Not provided'}</dd>
        </div>
        <div className="rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
          <dt className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">Book / chapter</dt>
          <dd className="mt-0.5 text-white/75">
            {[narration.book, narration.chapter].filter(Boolean).join(' · ') || 'Not provided'}
          </dd>
        </div>
        <div className="rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
          <dt className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">
            Reference / hadith number
          </dt>
          <dd className="mt-0.5 text-white/75">
            {narration.reference ||
              (narration.hadithNumber ? `Hadith ${narration.hadithNumber}` : 'Not provided')}
          </dd>
        </div>
      </dl>

      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <SectionHeading>Reported grading</SectionHeading>
          {narration.grades.length > 0 ? (
            <span className="font-sans text-[10px] text-white/35">Preserved as reported by each source</span>
          ) : null}
        </div>
        <div className={narration.grades.length > 5 ? 'max-h-56 overflow-y-auto pr-1' : ''}>
          <GradeList grades={narration.grades} />
        </div>
        {narration.hasGradeDifferences ? (
          <div className="mt-2.5 rounded-xl border border-[#b56f5c]/30 bg-[#b56f5c]/[0.08] px-3 py-2.5">
            <p className="font-condensed text-[11px] font-semibold uppercase tracking-[0.16em] text-[#ecc4b8]">
              Different grading reports
            </p>
            <p className="mt-1 font-sans text-xs leading-relaxed text-white/65">
              The available sources report different verdict classes for this narration. Reportings are shown
              above exactly as attributed; Mizan does not choose between them.
            </p>
            <ul className="mt-1.5 space-y-0.5 font-sans text-[11px] text-white/50">
              {narration.differences.map((difference, index) => (
                <li key={`${difference}-${index}`}>• {difference}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {narration.explanation ? (
        <details className="group mt-3 rounded-xl border border-white/8 bg-white/[0.02]">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 font-condensed text-xs font-semibold uppercase tracking-[0.14em] text-white/60 [&::-webkit-details-marker]:hidden">
            <span className="text-white/35 transition-transform group-open:rotate-90">▸</span>
            Scholarly explanation / commentary
          </summary>
          <p className="whitespace-pre-line border-t border-white/8 px-3 py-3 font-sans text-xs leading-relaxed text-white/65">
            {narration.explanation}
          </p>
        </details>
      ) : null}

      <div className="mt-4">
        <SectionHeading hint={`${narration.sources.length} source record${narration.sources.length === 1 ? '' : 's'}`}>
          Matching source records
        </SectionHeading>
        <div className="space-y-2">
          {narration.sources.map((source) => (
            <SourceRecord key={`${source.provider}-${source.providerRecordId}`} source={source} />
          ))}
        </div>
      </div>

      {narration.related.length > 0 ? (
        <div className="mt-3">
          <RelatedList related={narration.related} />
        </div>
      ) : null}

      {narration.missingFields.length > 0 ? (
        <div className="mt-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2.5 font-sans text-[11px] text-white/50">
          <span className="font-condensed text-[10px] uppercase tracking-[0.16em] text-white/40">
            Missing information:{' '}
          </span>
          {narration.missingFields.join(', ')}
        </div>
      ) : null}

      {narration.attribution.length > 0 || narration.licenseNotes.length > 0 ? (
        <div className="mt-3 border-t border-white/8 pt-2.5 font-sans text-[10px] leading-relaxed text-white/35">
          {narration.attribution.length > 0 ? (
            <p>
              <span className="font-condensed uppercase tracking-[0.14em] text-white/40">Attribution: </span>
              {narration.attribution.join(' · ')}
            </p>
          ) : null}
          {narration.licenseNotes.length > 0 ? (
            <p className="mt-0.5">
              <span className="font-condensed uppercase tracking-[0.14em] text-white/40">License notes: </span>
              {narration.licenseNotes.join(' · ')}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
};

const ProviderCard: React.FC<{ provider: ProviderStatusInfo }> = ({ provider }) => {
  const styles = providerStatusStyles(provider);
  const latency = formatLatency(provider.latencyMs);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-condensed text-sm font-semibold uppercase tracking-[0.12em] text-[#f0e3ca]">
          {PROVIDER_NAMES[provider.provider] || provider.label}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.12em] ${styles.chip}`}
        >
          <span className={`size-1.5 rounded-full ${styles.dot}`} aria-hidden />
          {provider.statusLabel}
        </span>
      </div>
      <p className="mt-2 font-sans text-[11px] leading-relaxed text-white/55">{provider.message}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-sans text-[10px] text-white/35">
        <span>{provider.resultCount} matched</span>
        {provider.rawResultCount > 0 ? <span>· {provider.rawResultCount} raw</span> : null}
        {latency ? <span>· {latency}</span> : null}
        {!provider.configured ? <span>· awaiting configuration</span> : null}
      </div>
      <details className="group mt-2.5">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.16em] text-[#c9a86a]/80 [&::-webkit-details-marker]:hidden">
          <span className="text-white/35 transition-transform group-open:rotate-90">▸</span>
          Provider details
        </summary>
        <div className="mt-2 space-y-2 border-t border-white/8 pt-2">
          {provider.results.length > 0 ? (
            <ul className="space-y-1.5">
              {provider.results.map((result, index) => (
                <li
                  key={`${result.providerRecordId}-${index}`}
                  className="rounded-lg border border-white/8 bg-black/15 px-2.5 py-2 font-sans text-[11px] text-white/55"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-white/80">{result.reference || 'Reference not provided'}</span>
                    <span className="rounded-full border border-white/10 px-1.5 py-0.5 font-condensed text-[9px] uppercase tracking-[0.1em] text-white/45">
                      {kindLabel(result.matchKind)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-white/40">
                    <span>{result.matchLabel}</span>
                    <span>· text {formatPercent(result.textSimilarity)}</span>
                    {result.providerScore != null ? (
                      <span>· provider score {formatPercent(result.providerScore)}</span>
                    ) : null}
                    <span>· id {result.providerRecordId}</span>
                  </div>
                  {result.gradeSummary ? (
                    <p className="mt-1 text-[10px] text-white/45">Grades: {result.gradeSummary}</p>
                  ) : null}
                  {result.attribution.length > 0 ? (
                    <p className="mt-1 text-[10px] text-white/35">{result.attribution.join(' · ')}</p>
                  ) : null}
                  {result.url ? (
                    <a
                      href={result.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="mt-1 inline-flex text-[10px] text-[#d9bd8a] underline decoration-[#d9bd8a]/30 underline-offset-2 hover:text-[#f0dfbd]"
                    >
                      Open record ↗
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {provider.notes.length > 0 ? (
            <ul className="space-y-1 font-sans text-[10px] leading-relaxed text-white/40">
              {provider.notes.map((note, index) => (
                <li key={`${note}-${index}`}>• {note}</li>
              ))}
            </ul>
          ) : null}
          {provider.attribution.length > 0 ? (
            <p className="font-sans text-[10px] leading-relaxed text-white/35">
              {provider.attribution.join(' · ')}
            </p>
          ) : null}
          <a
            href={provider.docsUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex font-sans text-[10px] text-[#d9bd8a]/80 underline decoration-[#d9bd8a]/25 underline-offset-2 hover:text-[#f0dfbd]"
          >
            Provider documentation ↗
          </a>
        </div>
      </details>
    </div>
  );
};

const VerificationResults: React.FC<VerificationResultsProps> = ({ response, onReset }) => {
  const { summary, query, providers, narrations } = response;
  const generatedAt = new Date(response.generatedAt);
  const generatedLabel = Number.isNaN(generatedAt.getTime())
    ? null
    : generatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="mt-7 space-y-6 border-t border-white/10 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-3 py-1 font-condensed text-xs font-semibold uppercase tracking-[0.14em] ${overallBadgeStyles(
              summary.overallMatch,
            )}`}
          >
            {summary.overallLabel}
          </span>
          {summary.hasGradeDifferences ? (
            <span className="rounded-full border border-[#b56f5c]/40 bg-[#b56f5c]/12 px-3 py-1 font-condensed text-xs font-semibold uppercase tracking-[0.14em] text-[#ecc4b8]">
              Different grading reports
            </span>
          ) : null}
          {summary.partialVerification ? (
            <span className="rounded-full border border-[#b08d57]/40 bg-[#b08d57]/12 px-3 py-1 font-condensed text-xs font-semibold uppercase tracking-[0.14em] text-[#ecd9b3]">
              Partial verification — some providers unavailable
            </span>
          ) : null}
          {response.cached ? (
            <span className="rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 font-condensed text-[10px] uppercase tracking-[0.14em] text-white/40">
              Cached
            </span>
          ) : null}
        </div>
        {onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="rounded-full border border-white/12 bg-white/[0.03] px-3 py-1 font-condensed text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55 transition-colors hover:border-white/25 hover:text-white/80"
          >
            Clear results
          </button>
        ) : null}
      </div>

      <section className="rounded-2xl border border-[#c9a86a]/20 bg-[#c9a86a]/[0.05] px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/85">
            Submitted text
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-sans text-[10px] text-white/40">
            <span>Language: {query.languageLabel}</span>
            {generatedLabel ? <span>· {generatedLabel}</span> : null}
            {query.explicitReference ? (
              <span>
                · Reference detected: {query.explicitReference.collectionName}{' '}
                {query.explicitReference.hadithNumber}
              </span>
            ) : null}
          </div>
        </div>
        <p
          dir={query.language === 'arabic' ? 'rtl' : query.language === 'mixed' ? 'auto' : 'ltr'}
          className={`mt-2 text-[15px] leading-relaxed text-[#f2e8d5] ${
            query.language === 'arabic' ? 'text-right font-serif text-lg leading-loose' : 'font-sans text-left'
          }`}
        >
          {query.original}
        </p>
      </section>

      {response.notes.length > 0 ? (
        <ul className="space-y-1 font-sans text-xs leading-relaxed text-white/50">
          {response.notes.map((note, index) => (
            <li key={`${note}-${index}`} className="flex gap-2">
              <span className="text-[#c9a86a]/70" aria-hidden>
                ◆
              </span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <section>
        <SectionHeading hint="Independent provider status">Provider results</SectionHeading>
        <div className="grid gap-2.5 md:grid-cols-3">
          {providers.map((provider) => (
            <ProviderCard key={provider.provider} provider={provider} />
          ))}
        </div>
      </section>

      {narrations.length > 0 ? (
        <section>
          <SectionHeading
            hint={`${summary.exactCount} exact · ${summary.similarCount} similar`}
          >
            Matching narrations
          </SectionHeading>
          <div className="space-y-4">
            {narrations.map((narration, index) => (
              <NarrationCard key={narration.id} narration={narration} index={index} />
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-5 text-center">
          <p className="font-condensed text-lg font-semibold tracking-wide text-[#f0e3ca]">
            No matching narration found
          </p>
          <p className="mx-auto mt-1 max-w-lg font-sans text-xs leading-relaxed text-white/50">
            {summary.overallMatch === 'unavailable'
              ? 'No provider was available to complete this verification. Check provider configuration and try again.'
              : 'The available providers returned no narration meeting the exact/near-exact matching threshold. Try a shorter, more distinctive phrase, or include a collection reference such as “Sahih al-Bukhari 1”.'}
          </p>
        </section>
      )}

      {summary.missingFields.length > 0 && narrations.length > 0 ? (
        <p className="font-sans text-[11px] text-white/40">
          Top match missing from available records: {summary.missingFields.join(', ')}.
        </p>
      ) : null}

      <section className="rounded-2xl border border-[#c9a86a]/25 bg-[#c9a86a]/[0.06] px-4 py-3.5">
        <p className="font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/85">
          Important notice
        </p>
        <p className="mt-1.5 font-sans text-xs leading-relaxed text-[#e9dcc4]/80">{response.disclaimer}</p>
      </section>
    </div>
  );
};

export default VerificationResults;
