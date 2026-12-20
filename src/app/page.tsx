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
      {/* Active section */}
      <main className="flex min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-16">
        <div
          key={activeSection}
          className="m-auto flex w-full justify-center animate-in fade-in duration-300"
        >
          <ActiveSection />
        </div>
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
