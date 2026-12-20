import React from 'react';

interface InfoIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

const InfoIcon: React.FC<InfoIconProps> = ({ size = 24, className = '', style }) => {
  return (
    <img
      src="/icons/info.svg"
      width={size}
      height={size}
      className={className}
      style={style}
      alt="Info"
    />
  );
};

export default InfoIcon;
