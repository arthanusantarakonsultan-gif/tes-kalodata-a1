import React from 'react';

interface LarisDataLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  className?: string;
}

/** Logo LarisData — mark bar-chart + titik promo dengan wordmark "Laris**Data**". */
export function LarisDataLogo({ size = 'md', showText = true, className = '' }: LarisDataLogoProps) {
  const box = size === 'lg' ? 'h-9 w-9' : size === 'md' ? 'h-8 w-8' : 'h-7 w-7';
  const text = size === 'lg' ? 'text-lg' : size === 'md' ? 'text-base' : 'text-sm';

  return (
    <span className={`inline-flex items-center gap-2 min-w-0 ${className}`}>
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={`${box} shrink-0`}
      >
        <rect width="32" height="32" rx="8" className="fill-promo-container" />
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="7.5"
          className="stroke-promo/40"
        />
        <path
          d="M9 21V15M14 21V11M19 21V13M23 9L18 14L14 11L9 16"
          className="stroke-promo"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="23" cy="9" r="2" className="fill-promo" />
      </svg>
      {showText && (
        <span className={`font-bold tracking-tight text-on-canvas ${text}`}>
          Laris<span className="text-promo">Data</span>
        </span>
      )}
    </span>
  );
}
