'use client';

import React from 'react';
import PanelCorners from '@/components/ui/panel-corners';

interface GlassPanelProps {
  children?: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

const GlassPanel: React.FC<GlassPanelProps> = ({ children, className = '', ariaLabel }) => {
  return (
    <div
      role={ariaLabel ? 'region' : undefined}
      aria-label={ariaLabel}
      className={`relative overflow-hidden backdrop-blur-md ${className}`}
      style={{
        background: 'rgba(45, 45, 45, 0.75)',
        borderRadius: '20px',
        border: '1px solid rgba(255, 255, 255, 0.15)',
        boxShadow: `
          0 24px 60px rgba(0, 0, 0, 0.4),
          0 8px 24px rgba(0, 0, 0, 0.3),
          inset 0 1px 0 rgba(255, 255, 255, 0.15),
          inset 0 -1px 0 rgba(0, 0, 0, 0.2)
        `,
      }}
    >
      <PanelCorners />
      <div className="relative z-10">{children}</div>
    </div>
  );
};

export default GlassPanel;
