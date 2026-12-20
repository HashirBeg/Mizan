import React from 'react';

interface HomeIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

const HomeIcon: React.FC<HomeIconProps> = ({ size = 24, className = '', style }) => {
  return (
    <img
      src="/icons/home.svg"
      width={size}
      height={size}
      className={className}
      style={style}
      alt="Home"
    />
  );
};

export default HomeIcon;
