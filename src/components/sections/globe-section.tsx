'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Minus, RotateCcw } from 'lucide-react';
import GlassPanel from '@/components/ui/glass-panel';

interface OriginLocation {
  id: string;
  book: string;
  arabic: string;
  place: string;
  x: number; // percentage of map width
  y: number; // percentage of map height
  info: string;
}

const locations: OriginLocation[] = [
  {
    id: 'bukhari',
    book: 'Sahih al-Bukhari',
    arabic: 'صحيح البخاري',
    place: 'Bukhara, Khurasan',
    x: 70.1,
    y: 29.2,
    info: 'Compiled by Muhammad al-Bukhari (810–870 CE) in Bukhara, Khurasan. Widely regarded as the most authentic collection of hadith in Sunni Islam.',
  },
  {
    id: 'muslim',
    book: 'Sahih Muslim',
    arabic: 'صحيح مسلم',
    place: 'Nishapur, Khurasan',
    x: 55.4,
    y: 41.4,
    info: 'Compiled by Muslim ibn al-Hajjaj (815–883 CE) in Nishapur, Khurasan. The second most authentic collection of hadith.',
  },
  {
    id: 'abu-dawud',
    book: 'Sunan Abi Dawud',
    arabic: 'سنن أبي داود',
    place: 'Basra, Iraq',
    x: 70.6,
    y: 50.2,
    info: 'Compiled by Abu Dawud al-Sijistani (817–889 CE). Born in Sistan, he lived and taught in Basra; the Sunan focuses on legal traditions.',
  },
  {
    id: 'tirmidhi',
    book: "Jami' at-Tirmidhi",
    arabic: 'جامع الترمذي',
    place: 'Termez, Khurasan',
    x: 75.0,
    y: 36.1,
    info: 'Compiled by Muhammad al-Tirmidhi (824–892 CE) from Termez, Khurasan. Noted for its grading of hadith authenticity.',
  },
  {
    id: 'nasai',
    book: "Sunan an-Nasa'i",
    arabic: 'سنن النسائي',
    place: 'Nasa, Khurasan',
    x: 56.3,
    y: 37.5,
    info: "Compiled by Ahmad al-Nasa'i (829–915 CE), born in Nasa, Khurasan. Known as al-Mujtaba, with roughly 5,758 traditions.",
  },
  {
    id: 'ibn-majah',
    book: 'Sunan Ibn Majah',
    arabic: 'سنن ابن ماجه',
    place: 'Qazvin, Persia',
    x: 47.0,
    y: 44.3,
    info: 'Compiled by Ibn Majah al-Qazwini (824–887 CE) from Qazvin, Persia. The sixth book of the Kutub al-Sittah.',
  },
];

const MIN_SCALE = 1;
const MAX_SCALE = 4;

const GlobeSection: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const clampOffset = useCallback((x: number, y: number, nextScale: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const maxX = (rect.width * (nextScale - 1)) / 2;
    const maxY = (rect.height * (nextScale - 1)) / 2;
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }, []);

  const scaleRef = useRef(1);

  // Keep panning within the zoomed map bounds whenever zoom changes.
  const changeScale = useCallback((delta: number) => {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, +(scaleRef.current + delta).toFixed(2)));
    if (next === scaleRef.current) return;
    scaleRef.current = next;
    setScale(next);
    setOffset((prev) => clampOffset(prev.x, prev.y, next));
  }, [clampOffset]);

  // Wheel zoom — non-passive so page scrolling is prevented over the map
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      changeScale(event.deltaY < 0 ? 0.2 : -0.2);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [changeScale]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button')) return;

    setSelectedId(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    setOffset(clampOffset(drag.originX + dx, drag.originY + dy, scale));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const resetView = () => {
    scaleRef.current = 1;
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  return (
    <GlassPanel className="w-full max-w-[min(64.8rem,max(22rem,calc((100vh_-_22.5rem)*1.4_+_4.625rem)))] p-9">
      <h2 className="text-left font-condensed text-2xl font-semibold tracking-wide text-white sm:text-3xl">
        The Origins and Legacy of the Great Hadith Collections.
      </h2>

      <div
        ref={containerRef}
        className="relative mt-5 w-full select-none overflow-hidden rounded-xl border border-white/10 bg-black/25"
        style={{
          aspectRatio: '1200 / 857',
          touchAction: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Zoom / pan layer */}
        <div
          className="absolute inset-0 origin-center"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 120ms ease-out',
          }}
        >
          <img
            src="/map.svg"
            alt="Historical map showing the origins of the six canonical hadith collections"
            className="pointer-events-none h-full w-full select-none object-contain"
            draggable={false}
          />

          {locations.map((location) => {
            const isActive = location.id === selectedId;
            const popupBelow = location.y < 45;

            return (
              <div
                key={location.id}
                className="absolute"
                style={{ left: `${location.x}%`, top: `${location.y}%` }}
              >
                {/* iPhone-style location pointer */}
                <button
                  type="button"
                  title={`${location.book} — ${location.place}`}
                  aria-label={`${location.book}, ${location.place}`}
                  aria-expanded={isActive}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => setSelectedId(isActive ? null : location.id)}
                  className="group absolute left-0 top-0 z-10 cursor-pointer border-0 bg-transparent p-0"
                  style={{
                    transform: `translate(-50%, -100%) scale(${1 / scale})`,
                    transformOrigin: 'bottom center',
                  }}
                >
                  <span className="relative flex h-8 w-8 items-center justify-center">
                    <span
                      className={`absolute inline-flex h-full w-full rounded-full bg-white/25 ${
                        isActive ? 'animate-ping' : ''
                      }`}
                    />
                    <span
                      className={`relative flex h-4 w-4 items-center justify-center rounded-full border-2 border-white shadow-[0_2px_10px_rgba(0,0,0,0.55)] transition-colors ${
                        isActive ? 'bg-white' : 'bg-black/70 group-hover:bg-black/50'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isActive ? 'bg-black/70' : 'bg-white'
                        }`}
                      />
                    </span>
                  </span>
                </button>

                {/* Info box opened near the pin */}
                {isActive && (
                  <div
                    className="absolute left-0 top-0 z-20 w-60 rounded-xl border border-white/15 bg-[rgba(30,30,30,0.92)] p-3.5 text-left shadow-[0_16px_40px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md"
                    style={{
                      transform: popupBelow
                        ? `translate(-50%, 16px) scale(${1 / scale})`
                        : `translate(-50%, calc(-100% - 40px)) scale(${1 / scale})`,
                      transformOrigin: popupBelow ? 'top center' : 'bottom center',
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold leading-tight text-white">
                          {location.book}
                        </p>
                        <p dir="rtl" className="mt-1 text-right text-xs text-white/45">
                          {location.arabic}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Close"
                        onClick={() => setSelectedId(null)}
                        className="shrink-0 rounded-md border border-white/10 bg-white/[0.04] px-1.5 text-xs leading-5 text-white/50 transition-colors hover:border-white/25 hover:text-white/85"
                      >
                        ×
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] uppercase tracking-[0.16em] text-white/40">
                      {location.place}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-white/60">
                      {location.info}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating zoom controls */}
        <div className="absolute right-3 top-3 z-30 flex flex-col gap-1.5">
          <button
            type="button"
            aria-label="Zoom in"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => changeScale(0.4)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[rgba(45,45,45,0.8)] text-white/70 backdrop-blur-md transition-colors hover:border-white/30 hover:text-white"
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => changeScale(-0.4)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[rgba(45,45,45,0.8)] text-white/70 backdrop-blur-md transition-colors hover:border-white/30 hover:text-white"
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            aria-label="Reset map view"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={resetView}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[rgba(45,45,45,0.8)] text-white/70 backdrop-blur-md transition-colors hover:border-white/30 hover:text-white"
          >
            <RotateCcw size={14} />
          </button>
        </div>

        <p className="pointer-events-none absolute bottom-2.5 left-3 z-30 text-[10px] uppercase tracking-[0.18em] text-white/35">
          Scroll to zoom · Drag to pan
        </p>
      </div>
    </GlassPanel>
  );
};

export default GlobeSection;
