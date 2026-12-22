'use client';

import React from 'react';
import GlassPanel from '@/components/ui/glass-panel';

const approachItems = [
  {
    title: 'Source transparency',
    description: 'References and collections should be clearly identified.',
  },
  {
    title: 'Scholarly attribution',
    description: 'Grades should be presented with their reported scholarly sources.',
  },
  {
    title: 'Responsible research',
    description: 'Similarity matches are not proof of authenticity.',
  },
  {
    title: 'Accessibility',
    description: 'Make Hadith literature easier to explore without oversimplifying it.',
  },
];

const InfoSection: React.FC = () => {
  return (
    <GlassPanel
      ariaLabel="Info"
      className="w-full max-w-2xl p-8 font-condensed sm:p-12"
    >
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#c9a86a]/75">
          About Mizan
        </p>
        <h2 className="mt-1 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Greetings
        </h2>

        <div className="mt-7 space-y-6">
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/85">
              The Creator
            </h3>
            <p className="mt-1.5 font-sans text-base font-medium italic text-white/75">
              A note from the creator
            </p>
            <p className="mt-2.5 font-sans text-base leading-relaxed text-white/65">
              Salam, I&apos;m a Computer Science student drawn to the depths of Islamic history, the rich legacy of Hadith literature, and the meeting of technology with knowledge. Mizan was born from a desire to bring these pursuits together, transforming curiosity into a meaningful tool for research, discovery, and the preservation of knowledge.
            </p>
          </section>

          <section className="border-t border-white/10 pt-6">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/85">
              The Vision
            </h3>
            <div className="mt-2.5 space-y-3 font-sans text-base leading-relaxed text-white/65">
              <p>
                Hadith literature is vast, with narrations preserved across different collections,
                editions and scholarly traditions. Finding a narration, tracing its source and
                understanding its reported grading can be difficult.
              </p>
              <p>
                Mizan aims to bring these resources together in one accessible interface, helping
                users explore narrations, consult references and compare available scholarly
                assessments.
              </p>
            </div>
          </section>

          <section className="border-t border-white/10 pt-6">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#c9a86a]/85">
              Our Approach
            </h3>
            <ul className="mt-3 space-y-2.5 font-sans text-base leading-relaxed">
              {approachItems.map((item) => (
                <li key={item.title} className="flex gap-2.5">
                  <span
                    aria-hidden
                    className="mt-[0.45rem] size-1.5 shrink-0 rotate-45 rounded-[1px] bg-[#c9a86a]/80"
                  />
                  <p className="text-white/65">
                    <span className="font-medium text-white/85">{item.title}:</span>{' '}
                    {item.description}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </GlassPanel>
  );
};

export default InfoSection;
