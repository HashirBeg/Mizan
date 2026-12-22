'use client';

import React, { useState } from 'react';
import HomeIcon from '@/components/ui/home-icon';
import BookIcon from '@/components/ui/book-icon';
import InfoIcon from '@/components/ui/info-icon';
import GlobeIcon from '@/components/ui/globe-icon';
import MacOSDock from '@/components/ui/mac-os-dock';
import HomeSection from '@/components/sections/home-section';
import BookSection from '@/components/sections/book-section';
import InfoSection from '@/components/sections/info-section';
import GlobeSection from '@/components/sections/globe-section';

// Sample app data with custom SVG icon components
const sampleApps = [
  {
    id: 'home',
    name: 'Home',
    icon: HomeIcon,
  },
  {
    id: 'book',
    name: 'Book',
    icon: BookIcon,
  },
  {
    id: 'info',
    name: 'Info',
    icon: InfoIcon,
  },
  {
    id: 'globe',
    name: 'Globe',
    icon: GlobeIcon,
  },
];

// Section registry — each dock app maps to a section
const sections = {
  home: HomeSection,
  book: BookSection,
  info: InfoSection,
  globe: GlobeSection,
} as const;

type SectionId = keyof typeof sections;

const DockDemo: React.FC = () => {
  const [activeSection, setActiveSection] = useState<SectionId>('home');
  const ActiveSection = sections[activeSection];

  return (
    <div
      className="relative"
      style={{
        height: '100vh',
        width: '100vw',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        backgroundImage: 'url("/background.png")',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* Brand title — fades in once on initial page load */}
      <header className="mizan-title pointer-events-none absolute left-5 top-3 z-20 flex select-none items-center gap-2.5 sm:left-9 sm:top-4 sm:gap-3">
        <span
          aria-hidden
          className="block aspect-[594/921] h-10 bg-contain bg-center bg-no-repeat drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)] sm:h-12"
          style={{ backgroundImage: 'url("/mizan-icon.svg")' }}
        />
        <div className="flex flex-col">
          <h1 className="font-cormorant text-4xl font-bold tracking-wide text-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)] sm:text-5xl">
            Mizan
          </h1>
          <p className="mt-0.5 font-cormorant text-[12px] italic tracking-[0.12em] text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)] sm:text-[13px]">
            Hadith Authenticity portal
          </p>
        </div>
      </header>

      {/* Active section */}
      <main className="flex min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-16">
        {/* Keep Home mounted so verification text/results survive section switches. */}
        <div
          className={`m-auto w-full justify-center ${
            activeSection === 'home'
              ? 'flex animate-in fade-in duration-300'
              : 'hidden'
          }`}
        >
          <HomeSection />
        </div>

        {activeSection !== 'home' ? (
          <div
            key={activeSection}
            className="m-auto flex w-full justify-center animate-in fade-in duration-300"
          >
            <ActiveSection />
          </div>
        ) : null}
      </main>

      {/* Dock navbar */}
      <div className="flex justify-center pb-10">
        <MacOSDock
          apps={sampleApps}
          onAppClick={(appId) => setActiveSection(appId as SectionId)}
          openApps={[activeSection]}
          className="mx-auto"
        />
      </div>
    </div>
  );
};

export default DockDemo;
