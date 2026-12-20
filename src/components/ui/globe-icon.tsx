import React from 'react';

interface GlobeIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

const GlobeIcon: React.FC<GlobeIconProps> = ({ size = 24, className = '', style }) => {
  return (
    <img
      src="/icons/globe.svg"
      width={size}
      height={size}
      className={className}
      style={style}
      alt="Globe"
    />
  );
};

export default GlobeIcon;
