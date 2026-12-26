import React from 'react';

interface CatalystLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
}

export function CatalystLogo({
  size = 'md',
  showText = true,
  subtitle,
}: CatalystLogoProps) {
  const iconBox =
    size === 'lg'
      ? 'h-10 w-10'
      : size === 'sm'
      ? 'h-7 w-7'
      : 'h-8 w-8';

  const textSize =
    size === 'lg'
      ? 'text-2xl'
      : size === 'sm'
      ? 'text-sm'
      : 'text-base';

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <div
        className={`relative flex ${iconBox} shrink-0 items-center justify-center`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 40 40"
          fill="none"
          className="h-full w-full drop-shadow-[0_0_14px_rgba(45,212,191,0.35)]"
        >
          <defs>
            <linearGradient
              id="catalyst-ring-grad"
              x1="6"
              y1="6"
              x2="34"
              y2="34"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#FBC58A" />
              <stop offset="55%" stopColor="#F4A261" />
              <stop offset="100%" stopColor="#C27A3E" />
            </linearGradient>
          </defs>
          <path
            d="M31.2 12.1A13.5 13.5 0 1 0 31.2 27.9"
            stroke="url(#catalyst-ring-grad)"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {showText && (
        <div className="flex flex-col leading-none">
          <span
            className={`${textSize} font-bold tracking-tight text-on-canvas whitespace-nowrap`}
          >
            Catalyst
          </span>
          {subtitle && (
            <span className="mt-1 text-[10px] font-medium tracking-wide text-on-surface-muted whitespace-nowrap">
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
