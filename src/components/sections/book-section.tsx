'use client';

import React, { useState } from 'react';
import GlassPanel from '@/components/ui/glass-panel';

const books = [
  { id: 'bukhari', name: 'Sahih al-Bukhari', arabic: 'صحيح البخاري' },
  { id: 'muslim', name: 'Sahih Muslim', arabic: 'صحيح مسلم' },
  { id: 'abu-dawud', name: 'Sunan Abi Dawud', arabic: 'سنن أبي داود' },
  { id: 'tirmidhi', name: "Jami' at-Tirmidhi", arabic: 'جامع الترمذي' },
  { id: 'nasai', name: "Sunan an-Nasa'i", arabic: 'سنن النسائي' },
  { id: 'ibn-majah', name: 'Sunan Ibn Majah', arabic: 'سنن ابن ماجه' },
];

const BookSection: React.FC = () => {
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const activeBook = books.find((book) => book.id === selectedBookId) ?? null;

  return (
    <GlassPanel className="w-full max-w-[43.2rem] p-9 sm:p-12">
      {activeBook ? (
        <div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                {activeBook.name}
              </h2>
              <p dir="rtl" className="mt-1 text-right text-sm text-white/45 sm:text-base">
                {activeBook.arabic}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBookId(null)}
              className="shrink-0 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs uppercase tracking-[0.15em] text-white/60 transition-colors hover:border-white/25 hover:bg-white/[0.07] hover:text-white/85 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
            >
              Back
            </button>
          </div>

          {/* Placeholder for future hadith content */}
          <div className="mt-8 flex min-h-[260px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.03]">
            <p className="text-sm text-white/35">Hadith content coming soon.</p>
          </div>
        </div>
      ) : (
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
            Kutub al Sittah{' '}
            <span dir="rtl" className="font-normal text-white/80">
              ٱلْكُتُب ٱلسِّتَّة
            </span>
          </h2>

          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {books.map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => setSelectedBookId(book.id)}
                className="group flex min-h-[110px] flex-col justify-between rounded-xl border border-white/10 bg-white/[0.04] p-4 text-left transition-all hover:border-white/25 hover:bg-white/[0.07] focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
              >
                <span className="text-sm font-medium text-white/85 group-hover:text-white">
                  {book.name}
                </span>
                <span dir="rtl" className="mt-2 text-right text-base text-white/45">
                  {book.arabic}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </GlassPanel>
  );
};

export default BookSection;
