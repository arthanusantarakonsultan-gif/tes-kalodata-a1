'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useLarisTheme } from './useLarisTheme';

interface ThemeToggleProps {
  /** tampilkan teks label "Mode Terang/Gelap" (disembunyikan di layar kecil) */
  showLabel?: boolean;
  className?: string;
}

/** Tombol pengalih Mode Gelap Hangat <-> Mode Terang Kertas. */
export function ThemeToggle({ showLabel = true, className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useLarisTheme();
  const isLight = theme === 'light';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isLight ? 'Ganti ke Mode Gelap' : 'Ganti ke Mode Terang'}
      title={isLight ? 'Ganti ke Mode Gelap' : 'Ganti ke Mode Terang'}
      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-surface-elevated text-on-surface border border-border-subtle hover:bg-surface-hover text-[11px] font-medium transition-colors shrink-0 ${className}`}
    >
      {isLight ? (
        <Moon className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <Sun className="h-3.5 w-3.5" aria-hidden />
      )}
      {showLabel && (
        <span className="hidden sm:inline">{isLight ? 'Mode Gelap' : 'Mode Terang'}</span>
      )}
    </button>
  );
}
