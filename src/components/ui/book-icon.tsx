import React from 'react';

interface BookIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

const BookIcon: React.FC<BookIconProps> = ({ size = 24, className = '', style }) => {
  return (
    <img
      src="/icons/icon-1.svg"
      width={size}
      height={size}
      className={className}
      style={style}
      alt="Book"
    />
  );
};

export default BookIcon;
