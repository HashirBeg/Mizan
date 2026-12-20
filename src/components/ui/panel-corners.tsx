'use client';

import React from 'react';

/**
 * Decorative upper-left and lower-right artwork for glass panels.
 * Rendered inside the panel's stacking context; fades in each time its
 * parent section mounts.
 */
const PanelCorners: React.FC = () => {
  return (
    <>
      <div
        aria-hidden
        className="info-corner info-corner-top pointer-events-none absolute left-0 top-0 z-0 aspect-[662/1165] w-[26%] max-w-[168px] select-none"
      >
        <div
          className="h-full w-full bg-contain bg-left-top bg-no-repeat opacity-75"
          style={{
            backgroundImage: 'url("/upper-left-corner.svg")',
            WebkitMaskImage:
              'radial-gradient(ellipse 100% 100% at 0% 0%, black 0%, rgba(0,0,0,0.85) 32%, transparent 78%)',
            maskImage:
              'radial-gradient(ellipse 100% 100% at 0% 0%, black 0%, rgba(0,0,0,0.85) 32%, transparent 78%)',
          }}
        />
      </div>
      <div
        aria-hidden
        className="info-corner info-corner-bottom pointer-events-none absolute bottom-0 right-0 z-0 aspect-[705/992] w-[30%] max-w-[205px] select-none"
      >
        <div
          className="h-full w-full bg-contain bg-right-bottom bg-no-repeat opacity-90"
          style={{
            backgroundImage: 'url("/lower-right-corner.svg")',
            WebkitMaskImage:
              'radial-gradient(ellipse 100% 100% at 100% 100%, black 0%, rgba(0,0,0,0.85) 38%, transparent 82%)',
            maskImage:
              'radial-gradient(ellipse 100% 100% at 100% 100%, black 0%, rgba(0,0,0,0.85) 38%, transparent 82%)',
          }}
        />
      </div>
    </>
  );
};

export default PanelCorners;
