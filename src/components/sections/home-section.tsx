'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import GlassPanel from '@/components/ui/glass-panel';
import { Button } from '@/components/ui/button';
import VerificationResults from '@/components/hadith/verification-results';
import type { VerifyErrorResponse, VerifyResponse } from '@/lib/hadith/types';

const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning,';
  if (hour < 18) return 'Good Afternoon,';
  return 'Good Evening,';
};

const subscribeGreeting = () => () => {};
const getServerGreeting = () => 'Good Evening,';

const MIN_LENGTH = 3;
const MAX_LENGTH = 2000;

const HomeSection: React.FC = () => {
  const greeting = useSyncExternalStore(subscribeGreeting, getGreeting, getServerGreeting);
  const [text, setText] = useState('');
  const [response, setResponse] = useState<VerifyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  // Abort any in-flight request when the section unmounts.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!response || !resultsRef.current) return;
    const frame = requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [response]);

  const handleReset = useCallback(() => {
    requestIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setError(null);
    setResponse(null);
  }, []);

  const trimmedLength = text.trim().length;
  const tooShort = trimmedLength > 0 && trimmedLength < MIN_LENGTH;
  const tooLong = text.length > MAX_LENGTH;

  const handleVerify = useCallback(async () => {
    const trimmed = text.trim();
    if (trimmed.length < MIN_LENGTH) {
      setError(`Please enter at least ${MIN_LENGTH} characters of hadith text to verify.`);
      return;
    }
    if (trimmed.length > MAX_LENGTH) {
      setError(`Please keep the submitted text under ${MAX_LENGTH.toLocaleString('en-US')} characters.`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
        signal: controller.signal,
      });

      let payload: unknown = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }

      if (requestId !== requestIdRef.current) return;

      if (!res.ok) {
        const message =
          payload &&
          typeof payload === 'object' &&
          'error' in payload &&
          typeof (payload as VerifyErrorResponse).error === 'string'
            ? (payload as VerifyErrorResponse).error
            : 'Verification could not be completed. Please try again.';
        setError(message);
        return;
      }

      setResponse(payload as VerifyResponse);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(
        'Could not reach the verification service. Check your connection and try again.',
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        if (abortRef.current === controller) abortRef.current = null;
      }
    }
  }, [text]);

  const hasExpanded = Boolean(response);

  return (
    <GlassPanel
      className={`w-full p-8 font-condensed transition-[max-width] duration-500 ease-out sm:p-10 ${
        hasExpanded ? 'max-w-4xl' : 'max-w-xl'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-condensed text-[11px] font-medium uppercase tracking-[0.22em] text-white/45">
            Hadith verification
          </p>
          <h2 className="mt-1 text-left text-2xl font-semibold tracking-wide text-white sm:text-3xl">
            {greeting}
          </h2>
        </div>
        <div className="hidden select-none text-right sm:block">
          <p className="font-condensed text-[10px] uppercase tracking-[0.18em] text-[#c9a86a]/70">
            Thanking The Sources 
          </p>
          <p className="mt-0.5 font-sans text-[11px] text-white/45">
            Kafela · Fawaz Ahmed · UmmahAPI
          </p>
        </div>
      </div>

      <div className="mt-6">
        <label htmlFor="hadith-query" className="sr-only">
          Hadith text to verify
        </label>
        <textarea
          id="hadith-query"
          dir="auto"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !loading) {
              e.preventDefault();
              void handleVerify();
            }
          }}
          placeholder="“Let the words of the Prophet ﷺ be placed here…”"
          rows={hasExpanded ? 3 : 2}
          maxLength={MAX_LENGTH + 200}
          aria-invalid={tooShort || tooLong}
          aria-describedby="hadith-query-hint"
          className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-base text-white/90 placeholder:text-white/35 outline-none transition-colors focus:border-[#c9a86a]/45 focus:bg-white/[0.06]"
        />
        <div
          id="hadith-query-hint"
          className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-sans text-[11px]"
        >
          <span className={tooLong ? 'text-[#e3b4a6]' : 'text-white/40'}>
            Arabic or English · {MIN_LENGTH}–{MAX_LENGTH.toLocaleString('en-US')} characters
            {trimmedLength > 0 ? ` · ${text.length.toLocaleString('en-US')} entered` : ''}
          </span>
          <span className="text-white/30">Ctrl/⌘ + Enter to verify</span>
        </div>
        {tooShort ? (
          <p className="mt-1 font-sans text-[11px] text-[#e3b4a6]">
            Enter a little more text — at least {MIN_LENGTH} characters.
          </p>
        ) : null}
        {tooLong ? (
          <p className="mt-1 font-sans text-[11px] text-[#e3b4a6]">
            Too long by {(text.length - MAX_LENGTH).toLocaleString('en-US')} characters.
          </p>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-[#b56f5c]/35 bg-[#b56f5c]/10 px-4 py-3 font-sans text-xs leading-relaxed text-[#ecc4b8]"
        >
          {error}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => void handleVerify()}
          disabled={loading || trimmedLength < MIN_LENGTH || tooLong}
          className="h-10 rounded-full border border-[#d8b678]/45 bg-gradient-to-b from-[#c9a86a] to-[#a5844c] px-6 font-condensed text-xs font-semibold uppercase tracking-[0.16em] text-[#1f1a12] shadow-[0_8px_24px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.3)] transition-all hover:from-[#d6b77d] hover:to-[#b08d57] focus-visible:ring-[#e6d2ab]/50 disabled:opacity-45"
        >
          {loading ? (
            <>
              <span
                className="mr-1.5 inline-block size-3 animate-spin rounded-full border-2 border-[#1f1a12]/30 border-t-[#1f1a12]"
                aria-hidden
              />
              Verifying…
            </>
          ) : (
            'Verify Hadith  '
          )}
        </Button>
        {response ? (
          <Button
            type="button"
            variant="ghost"
            onClick={handleReset}
            className="h-10 rounded-full border border-white/12 bg-white/[0.03] px-4 font-condensed text-xs font-semibold uppercase tracking-[0.14em] text-white/60 hover:bg-white/[0.07] hover:text-white/85"
          >
            New search
          </Button>
        ) : null}
        {loading ? (
          <span className="font-sans text-[11px] text-white/40" role="status">
            Querying three providers concurrently and cross-checking references…
          </span>
        ) : null}
      </div>

      {loading && !response ? (
        <div className="mt-7 space-y-3 border-t border-white/10 pt-6" aria-hidden>
          <div className="h-4 w-40 animate-pulse rounded-full bg-white/[0.07]" />
          <div className="grid gap-2.5 md:grid-cols-3">
            {[0, 1, 2].map((item) => (
              <div
                key={item}
                className="h-24 animate-pulse rounded-xl border border-white/8 bg-white/[0.025]"
                style={{ animationDelay: `${item * 120}ms` }}
              />
            ))}
          </div>
          <div className="h-36 animate-pulse rounded-2xl border border-white/8 bg-white/[0.02]" />
        </div>
      ) : null}

      {response ? (
        <div ref={resultsRef}>
          <VerificationResults response={response} onReset={handleReset} />
        </div>
      ) : null}
    </GlassPanel>
  );
};

export default HomeSection;
