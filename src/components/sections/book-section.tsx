'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import GlassPanel from '@/components/ui/glass-panel';
import { Button } from '@/components/ui/button';
import {
  KAFELA_COLLECTIONS,
  formatHadithCount,
  type KafelaBookContentResponse,
  type KafelaBookSummary,
  type KafelaBooksResponse,
  type KafelaCollectionSlug,
  type KafelaHadith,
} from '@/lib/kafela';

interface ChapterGroup {
  key: string;
  number: string | null;
  title: string;
  arabicTitle: string;
  intro: string | null;
  arabicIntro: string | null;
  hadiths: KafelaHadith[];
}

function errorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const message = (payload as { error?: unknown }).error;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

function groupHadiths(data: KafelaBookContentResponse): ChapterGroup[] {
  const chapterMap = new Map(data.chapters.map((chapter) => [chapter.number, chapter]));
  const groups: ChapterGroup[] = [];
  const byKey = new Map<string, ChapterGroup>();

  for (const hadith of data.hadiths) {
    const key = hadith.chapterNumber || 'uncategorized';
    let group = byKey.get(key);
    if (!group) {
      const chapter = hadith.chapterNumber ? chapterMap.get(hadith.chapterNumber) : undefined;
      const rawTitle = chapter?.title || hadith.chapterTitle || '';
      const fallbackTitle = hadith.chapterNumber ? `Chapter ${hadith.chapterNumber}` : 'Chapter';
      group = {
        key,
        number: hadith.chapterNumber,
        title: !rawTitle || /^chapter:?$/i.test(rawTitle.trim()) ? fallbackTitle : rawTitle,
        arabicTitle: chapter?.arabicTitle || hadith.chapterArabicTitle || '',
        intro: chapter?.intro || null,
        arabicIntro: chapter?.arabicIntro || null,
        hadiths: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.hadiths.push(hadith);
  }

  return groups;
}

const LoadingRows: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-2.5" aria-hidden>
    {Array.from({ length: rows }, (_, index) => (
      <div
        key={index}
        className="h-20 animate-pulse rounded-xl border border-white/8 bg-white/[0.03]"
        style={{ animationDelay: `${index * 80}ms` }}
      />
    ))}
  </div>
);

const GradeChips: React.FC<{ grades: KafelaHadith['grades']; limit?: number }> = ({
  grades,
  limit,
}) => {
  const shown = typeof limit === 'number' ? grades.slice(0, limit) : grades;
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((grade, index) => (
        <span
          key={`${grade.grade}-${grade.gradedBy || 'na'}-${index}`}
          className="rounded-full border border-[#c9a86a]/30 bg-[#c9a86a]/10 px-2 py-0.5 font-condensed text-[10px] uppercase tracking-[0.1em] text-[#ecd7ad]"
        >
          {grade.grade}
          {grade.gradedBy ? ` · ${grade.gradedBy}` : ''}
        </span>
      ))}
    </>
  );
};

const HadithCard: React.FC<{ hadith: KafelaHadith; defaultOpen: boolean }> = ({
  hadith,
  defaultOpen,
}) => {
  const summaryText =
    hadith.narrator ||
    hadith.english.split('\n')[0]?.slice(0, 140) ||
    hadith.arabic.slice(0, 100) ||
    'Open narration';

  return (
    <details
      open={defaultOpen}
      className="group rounded-xl border border-white/10 bg-white/[0.025] transition-colors open:border-white/20 open:bg-white/[0.035]"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="font-condensed text-sm font-semibold uppercase tracking-[0.12em] text-[#e6d2ab]">
          Hadith {hadith.number}
        </span>
        <span className="min-w-0 flex-1 truncate font-sans text-xs text-white/50">
          {summaryText}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <GradeChips grades={hadith.grades} limit={2} />
          <span className="text-white/35 transition-transform group-open:rotate-90" aria-hidden>
            ▸
          </span>
        </span>
      </summary>

      <div className="space-y-4 border-t border-white/8 px-4 py-4">
        {hadith.arabic ? (
          <div>
            <p className="mb-1.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/80">
              Arabic
            </p>
            <p
              dir="rtl"
              lang="ar"
              className="whitespace-pre-line text-right font-serif text-[1.08rem] leading-[2.05] text-[#f3ead8]"
            >
              {hadith.arabic}
            </p>
          </div>
        ) : null}

        {hadith.english ? (
          <div>
            <p className="mb-1.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/80">
              English translation
            </p>
            <p className="whitespace-pre-line font-sans text-sm leading-relaxed text-white/75">
              {hadith.english}
            </p>
          </div>
        ) : null}

        {hadith.grades.length > 0 ? (
          <div>
            <p className="mb-1.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/80">
              Reported grading
            </p>
            <div className="flex flex-wrap gap-1.5">
              <GradeChips grades={hadith.grades} />
            </div>
          </div>
        ) : null}

        {hadith.references.length > 0 ? (
          <div>
            <p className="mb-1.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/80">
              References
            </p>
            <dl className="grid gap-x-4 gap-y-1 font-sans text-[11px] sm:grid-cols-2">
              {hadith.references.map((reference, index) => (
                <div key={`${reference.label}-${reference.value}-${index}`} className="flex gap-1.5">
                  <dt className="shrink-0 text-white/35">{reference.label}:</dt>
                  <dd className="text-white/60">{reference.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}

        {hadith.narrator ? (
          <p className="font-sans text-[11px] text-white/40">
            <span className="font-condensed uppercase tracking-[0.14em] text-white/35">
              Narrator:{' '}
            </span>
            {hadith.narrator}
          </p>
        ) : null}
      </div>
    </details>
  );
};

const ChapterContent: React.FC<{
  data: KafelaBookContentResponse;
  loadingMore: boolean;
  loadMoreError: string | null;
  onLoadMore: () => void;
  onRetryMore: () => void;
}> = ({ data, loadingMore, loadMoreError, onLoadMore, onRetryMore }) => {
  const groups = groupHadiths(data);

  return (
    <div className="mt-6 space-y-6">
      {groups.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-8 text-center">
          <p className="font-condensed text-lg font-semibold tracking-wide text-white/80">
            No hadiths returned for this page
          </p>
          <p className="mt-1 font-sans text-xs text-white/40">
            The Kafela API returned an empty page for this chapter.
          </p>
        </div>
      ) : (
        groups.map((group, groupIndex) => (
          <section key={group.key}>
            <div className="rounded-xl border border-[#c9a86a]/20 bg-[#c9a86a]/[0.045] px-4 py-3.5">
              <p className="font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/80">
                {group.number ? `Chapter ${group.number}` : 'Chapter'}
              </p>
              {group.title && group.title !== `Chapter ${group.number}` ? (
                <h3 className="mt-1 font-condensed text-lg font-semibold leading-snug tracking-wide text-[#f2e6cf]">
                  {group.title}
                </h3>
              ) : null}
              {group.arabicTitle ? (
                <p dir="rtl" lang="ar" className="mt-1 text-right font-serif text-sm leading-loose text-white/55">
                  {group.arabicTitle}
                </p>
              ) : null}
              {group.intro || group.arabicIntro ? (
                <details className="group/intro mt-2">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 font-condensed text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45 [&::-webkit-details-marker]:hidden">
                    <span className="text-white/30 transition-transform group-open/intro:rotate-90">▸</span>
                    Chapter introduction
                  </summary>
                  {group.intro ? (
                    <p className="mt-2 whitespace-pre-line font-sans text-xs leading-relaxed text-white/55">
                      {group.intro}
                    </p>
                  ) : null}
                  {group.arabicIntro ? (
                    <p
                      dir="rtl"
                      lang="ar"
                      className="mt-2 whitespace-pre-line text-right font-serif text-sm leading-loose text-white/50"
                    >
                      {group.arabicIntro}
                    </p>
                  ) : null}
                </details>
              ) : null}
            </div>

            <div className="mt-2.5 space-y-2">
              {group.hadiths.map((hadith, index) => (
                <HadithCard
                  key={`${group.key}-${hadith.number}-${index}`}
                  hadith={hadith}
                  defaultOpen={groupIndex === 0 && index === 0}
                />
              ))}
            </div>
          </section>
        ))
      )}

      <div className="flex flex-col items-center gap-2 border-t border-white/10 pt-5">
        {loadMoreError ? (
          <div className="w-full rounded-xl border border-[#b56f5c]/35 bg-[#b56f5c]/10 px-4 py-3 text-center font-sans text-xs text-[#ecc4b8]">
            {loadMoreError}
            <button
              type="button"
              onClick={onRetryMore}
              className="ml-2 underline decoration-[#ecc4b8]/40 underline-offset-2 hover:text-white"
            >
              Retry
            </button>
          </div>
        ) : null}

        {data.hasMore ? (
          <Button
            type="button"
            variant="ghost"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="h-9 rounded-full border border-[#c9a86a]/30 bg-[#c9a86a]/10 px-5 font-condensed text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ecd7ad] hover:bg-[#c9a86a]/20 hover:text-[#f4e3bd] disabled:opacity-50"
          >
            {loadingMore ? (
              <>
                <span
                  className="mr-1.5 inline-block size-3 animate-spin rounded-full border-2 border-[#ecd7ad]/30 border-t-[#ecd7ad]"
                  aria-hidden
                />
                Loading…
              </>
            ) : (
              'Load more hadiths'
            )}
          </Button>
        ) : (
          <p className="font-sans text-[11px] text-white/35">
            End of the loaded hadiths for this chapter.
          </p>
        )}
        <p className="font-sans text-[10px] text-white/25">
          Page {data.page} · {data.pageSize} hadiths per request · Kafela Hadith API
        </p>
      </div>
    </div>
  );
};

const BookSection: React.FC = () => {
  const [selectedCollection, setSelectedCollection] = useState<KafelaCollectionSlug | null>(null);
  const [collectionData, setCollectionData] = useState<KafelaBooksResponse | null>(null);
  const [collectionLoading, setCollectionLoading] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [chapterFilter, setChapterFilter] = useState('');

  const [selectedBook, setSelectedBook] = useState<KafelaBookSummary | null>(null);
  const [bookData, setBookData] = useState<KafelaBookContentResponse | null>(null);
  const [bookLoading, setBookLoading] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [bookLoadingMore, setBookLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const collectionRequestRef = useRef(0);
  const bookRequestRef = useRef(0);
  const collectionAbortRef = useRef<AbortController | null>(null);
  const bookAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      collectionAbortRef.current?.abort();
      bookAbortRef.current?.abort();
    };
  }, []);

  const loadCollection = useCallback(async (slug: KafelaCollectionSlug) => {
    collectionAbortRef.current?.abort();
    bookAbortRef.current?.abort();
    const controller = new AbortController();
    collectionAbortRef.current = controller;
    const requestId = collectionRequestRef.current + 1;
    collectionRequestRef.current = requestId;
    bookRequestRef.current += 1;

    setSelectedCollection(slug);
    setCollectionData(null);
    setCollectionLoading(true);
    setCollectionError(null);
    setChapterFilter('');
    setSelectedBook(null);
    setBookData(null);
    setBookError(null);
    setBookLoading(false);
    setBookLoadingMore(false);
    setLoadMoreError(null);

    try {
      const response = await fetch(`/api/kafela?collection=${encodeURIComponent(slug)}`, {
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(errorMessage(payload, 'Could not load this collection.'));
      }
      if (requestId !== collectionRequestRef.current) return;
      setCollectionData(payload as KafelaBooksResponse);
    } catch (error) {
      if (requestId !== collectionRequestRef.current) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      setCollectionError(error instanceof Error ? error.message : 'Could not load this collection.');
    } finally {
      if (requestId === collectionRequestRef.current) {
        setCollectionLoading(false);
        if (collectionAbortRef.current === controller) collectionAbortRef.current = null;
      }
    }
  }, []);

  const backToCollections = useCallback(() => {
    collectionRequestRef.current += 1;
    bookRequestRef.current += 1;
    collectionAbortRef.current?.abort();
    bookAbortRef.current?.abort();
    collectionAbortRef.current = null;
    bookAbortRef.current = null;
    setSelectedCollection(null);
    setCollectionData(null);
    setCollectionLoading(false);
    setCollectionError(null);
    setChapterFilter('');
    setSelectedBook(null);
    setBookData(null);
    setBookError(null);
    setBookLoading(false);
    setBookLoadingMore(false);
    setLoadMoreError(null);
  }, []);

  const loadBook = useCallback(
    async (book: KafelaBookSummary) => {
      if (!selectedCollection) return;
      bookAbortRef.current?.abort();
      const controller = new AbortController();
      bookAbortRef.current = controller;
      const requestId = bookRequestRef.current + 1;
      bookRequestRef.current = requestId;

      setSelectedBook(book);
      setBookData(null);
      setBookLoading(true);
      setBookError(null);
      setBookLoadingMore(false);
      setLoadMoreError(null);

      try {
        const response = await fetch(
          `/api/kafela?collection=${encodeURIComponent(selectedCollection)}&book=${encodeURIComponent(
            book.number,
          )}&page=1`,
          { signal: controller.signal },
        );
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(errorMessage(payload, 'Could not load this chapter.'));
        }
        if (requestId !== bookRequestRef.current) return;
        setBookData(payload as KafelaBookContentResponse);
      } catch (error) {
        if (requestId !== bookRequestRef.current) return;
        if (error instanceof Error && error.name === 'AbortError') return;
        setBookError(error instanceof Error ? error.message : 'Could not load this chapter.');
      } finally {
        if (requestId === bookRequestRef.current) {
          setBookLoading(false);
          if (bookAbortRef.current === controller) bookAbortRef.current = null;
        }
      }
    },
    [selectedCollection],
  );

  const loadMore = useCallback(async () => {
    if (!selectedCollection || !selectedBook || !bookData) return;
    const nextPage = bookData.page + 1;
    bookAbortRef.current?.abort();
    const controller = new AbortController();
    bookAbortRef.current = controller;
    const requestId = bookRequestRef.current + 1;
    bookRequestRef.current = requestId;

    setBookLoadingMore(true);
    setLoadMoreError(null);

    try {
      const response = await fetch(
        `/api/kafela?collection=${encodeURIComponent(selectedCollection)}&book=${encodeURIComponent(
          selectedBook.number,
        )}&page=${nextPage}`,
        { signal: controller.signal },
      );
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(errorMessage(payload, 'Could not load more hadiths.'));
      }
      if (requestId !== bookRequestRef.current) return;
      const next = payload as KafelaBookContentResponse;
      setBookData((previous) => {
        if (!previous) return next;
        return {
          ...next,
          hadiths: [...previous.hadiths, ...next.hadiths],
          page: next.page,
          hasMore: next.hadiths.length > 0 ? next.hasMore : false,
        };
      });
    } catch (error) {
      if (requestId !== bookRequestRef.current) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      setLoadMoreError(error instanceof Error ? error.message : 'Could not load more hadiths.');
    } finally {
      if (requestId === bookRequestRef.current) {
        setBookLoadingMore(false);
        if (bookAbortRef.current === controller) bookAbortRef.current = null;
      }
    }
  }, [bookData, selectedBook, selectedCollection]);

  const backToChapters = useCallback(() => {
    bookRequestRef.current += 1;
    bookAbortRef.current?.abort();
    bookAbortRef.current = null;
    setSelectedBook(null);
    setBookData(null);
    setBookError(null);
    setBookLoading(false);
    setBookLoadingMore(false);
    setLoadMoreError(null);
  }, []);

  const activeCollection = selectedCollection
    ? KAFELA_COLLECTIONS.find((collection) => collection.slug === selectedCollection) ?? null
    : null;

  const filterValue = chapterFilter.trim().toLowerCase();
  const filteredBooks = collectionData
    ? collectionData.books.filter((book) => {
        if (!filterValue) return true;
        return (
          book.name.toLowerCase().includes(filterValue) ||
          book.arabicName.includes(chapterFilter.trim()) ||
          book.number.toLowerCase().includes(filterValue)
        );
      })
    : [];

  const showCollectionView = selectedCollection !== null;
  const showChapterView = selectedBook !== null;

  return (
    <GlassPanel
      className={`w-full p-8 font-condensed transition-[max-width] duration-500 ease-out sm:p-10 ${
        showCollectionView ? 'max-w-[54rem]' : 'max-w-[43.2rem]'
      }`}
    >
      {showChapterView && selectedBook && selectedCollection ? (
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={backToChapters}
                className="font-condensed text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45 transition-colors hover:text-[#e6d2ab]"
              >
                ← Back to chapters
              </button>
              <p className="mt-2 font-condensed text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/75">
                {activeCollection?.name || selectedCollection} · Book {selectedBook.number}
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                {selectedBook.name}
              </h2>
              {selectedBook.arabicName ? (
                <p dir="rtl" lang="ar" className="mt-1 text-right font-serif text-sm text-white/45 sm:text-base">
                  {selectedBook.arabicName}
                </p>
              ) : null}
              <p className="mt-2 font-sans text-[11px] text-white/40">
                {[
                  selectedBook.hadithCount != null ? formatHadithCount(selectedBook.hadithCount) : null,
                  selectedBook.startNumber && selectedBook.endNumber
                    ? `Hadith numbers ${selectedBook.startNumber}–${selectedBook.endNumber}`
                    : null,
                  bookData ? `${bookData.hadiths.length.toLocaleString('en-US')} loaded` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={backToCollections}
              className="h-8 shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3 font-condensed text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55 hover:bg-white/[0.07] hover:text-white/80"
            >
              All books
            </Button>
          </div>

          {bookLoading ? (
            <div className="mt-6 space-y-3">
              <div className="h-24 animate-pulse rounded-xl border border-white/8 bg-white/[0.03]" />
              <LoadingRows rows={5} />
            </div>
          ) : null}

          {bookError ? (
            <div className="mt-6 rounded-xl border border-[#b56f5c]/35 bg-[#b56f5c]/10 px-4 py-3 font-sans text-xs text-[#ecc4b8]">
              {bookError}
              <button
                type="button"
                onClick={() => void loadBook(selectedBook)}
                className="ml-2 underline decoration-[#ecc4b8]/40 underline-offset-2 hover:text-white"
              >
                Retry
              </button>
            </div>
          ) : null}

          {bookData ? (
            <ChapterContent
              data={bookData}
              loadingMore={bookLoadingMore}
              loadMoreError={loadMoreError}
              onLoadMore={() => void loadMore()}
              onRetryMore={() => void loadMore()}
            />
          ) : null}
        </div>
      ) : showCollectionView && activeCollection ? (
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={backToCollections}
                className="font-condensed text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45 transition-colors hover:text-[#e6d2ab]"
              >
                ← All collections
              </button>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                {collectionData?.collection.name || activeCollection.name}
              </h2>
              <p dir="rtl" lang="ar" className="mt-1 text-right font-serif text-base text-white/50">
                {collectionData?.collection.arabicName || activeCollection.arabicName}
              </p>
              <p className="mt-2 font-sans text-[11px] text-white/40">
                {collectionData
                  ? [
                      formatHadithCount(collectionData.collection.totalHadith),
                      `${collectionData.books.length} chapters`,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Loading chapters…'}
              </p>
            </div>
            <span className="rounded-full border border-[#c9a86a]/25 bg-[#c9a86a]/10 px-3 py-1 font-condensed text-[10px] font-semibold uppercase tracking-[0.14em] text-[#e6d2ab]/80">
              Kutub al Sittah
            </span>
          </div>

          {collectionLoading ? (
            <div className="mt-6 space-y-3">
              <div className="h-10 animate-pulse rounded-xl border border-white/8 bg-white/[0.03]" />
              <div className="grid gap-2.5 sm:grid-cols-2">
                {Array.from({ length: 6 }, (_, index) => (
                  <div
                    key={index}
                    className="h-24 animate-pulse rounded-xl border border-white/8 bg-white/[0.03]"
                    style={{ animationDelay: `${index * 70}ms` }}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {collectionError ? (
            <div className="mt-6 rounded-xl border border-[#b56f5c]/35 bg-[#b56f5c]/10 px-4 py-3 font-sans text-xs text-[#ecc4b8]">
              {collectionError}
              <button
                type="button"
                onClick={() => void loadCollection(activeCollection.slug)}
                className="ml-2 underline decoration-[#ecc4b8]/40 underline-offset-2 hover:text-white"
              >
                Retry
              </button>
            </div>
          ) : null}

          {collectionData ? (
            <>
              <div className="mt-5">
                <label htmlFor="chapter-filter" className="sr-only">
                  Filter chapters
                </label>
                <input
                  id="chapter-filter"
                  type="search"
                  value={chapterFilter}
                  onChange={(event) => setChapterFilter(event.target.value)}
                  placeholder="Filter chapters (e.g. prayer, زكاة, 5)…"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 font-sans text-sm text-white/85 placeholder:text-white/30 outline-none transition-colors focus:border-[#c9a86a]/40 focus:bg-white/[0.06]"
                />
                <p className="mt-1.5 font-sans text-[10px] text-white/30">
                  Showing {filteredBooks.length} of {collectionData.books.length} chapters
                </p>
              </div>

              {filteredBooks.length > 0 ? (
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {filteredBooks.map((book) => (
                    <button
                      key={book.number}
                      type="button"
                      onClick={() => void loadBook(book)}
                      className="group flex min-h-[104px] flex-col justify-between rounded-xl border border-white/10 bg-white/[0.035] p-4 text-left transition-all hover:border-[#c9a86a]/35 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#e6d2ab]/50"
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <span className="font-condensed text-[10px] font-semibold uppercase tracking-[0.14em] text-[#c9a86a]/70">
                          Chapter {book.number}
                        </span>
                        {book.hadithCount != null ? (
                          <span className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 font-sans text-[10px] text-white/35">
                            {book.hadithCount.toLocaleString('en-US')}
                          </span>
                        ) : null}
                      </div>
                      <span className="mt-1 font-sans text-sm font-medium leading-snug text-white/85 group-hover:text-white">
                        {book.name}
                      </span>
                      {book.arabicName ? (
                        <span
                          dir="rtl"
                          lang="ar"
                          className="mt-1 text-right font-serif text-sm leading-relaxed text-white/45"
                        >
                          {book.arabicName}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-8 text-center">
                  <p className="font-sans text-sm text-white/50">
                    No chapters match “{chapterFilter.trim()}”.
                  </p>
                </div>
              )}
            </>
          ) : null}
        </div>
      ) : (
        <div>
          <p className="font-condensed text-[10px] font-semibold uppercase tracking-[0.22em] text-[#c9a86a]/70">
            Hadith library
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Ahadith Liberary
          </h2>
          <p className="mt-1 font-sans text-sm text-white/45">
            Kutub al Sittah{' '}
            <span dir="rtl" lang="ar" className="font-serif text-base text-white/65">
              ٱلْكُتُب ٱلسِّتَّة
            </span>
          </p>

          <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {KAFELA_COLLECTIONS.map((book) => (
              <button
                key={book.slug}
                type="button"
                onClick={() => void loadCollection(book.slug)}
                className="group flex min-h-[118px] flex-col justify-between rounded-xl border border-white/10 bg-white/[0.04] p-4 text-left transition-all hover:border-[#c9a86a]/35 hover:bg-white/[0.07] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#e6d2ab]/50"
              >
                <span className="font-sans text-sm font-medium leading-snug text-white/85 group-hover:text-white">
                  {book.name}
                </span>
                <span dir="rtl" lang="ar" className="mt-2 text-right font-serif text-base text-white/45">
                  {book.arabicName}
                </span>
                <span className="mt-2 font-condensed text-[9px] font-semibold uppercase tracking-[0.16em] text-[#c9a86a]/55 transition-colors group-hover:text-[#c9a86a]/85">
                  Explore chapters →
                </span>
              </button>
            ))}
          </div>

          <p className="mt-5 border-t border-white/8 pt-3 font-sans text-[10px] leading-relaxed text-white/30">
            Chapter and hadith content is retrieved live from the free Kafela Hadith API
            (api.kafela.net). Each chapter loads 50 narrations per page.
          </p>
        </div>
      )}
    </GlassPanel>
  );
};

export default BookSection;
