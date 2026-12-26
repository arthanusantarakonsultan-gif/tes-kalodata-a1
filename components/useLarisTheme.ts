'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type LarisTheme = 'dark' | 'light';

const STORAGE_KEY = 'larisdata_theme';
const THEME_EVENT = 'larisdata-theme-change';

export function getStoredTheme(): LarisTheme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('larisin_theme');
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyLarisTheme(theme: LarisTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.remove('dark');
    root.classList.add('light');
  } else {
    root.classList.remove('light');
    root.classList.add('dark');
  }
}

function subscribeTheme(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readClientTheme(): LarisTheme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('light') ? 'light' : 'dark';
}

function readServerTheme(): LarisTheme {
  return 'dark';
}

/** Hook tema LarisData — Mode Gelap Hangat (default) & Mode Terang Kertas. */
export function useLarisTheme() {
  const theme = useSyncExternalStore(
    subscribeTheme,
    readClientTheme,
    readServerTheme
  );

  const setTheme = useCallback((next: LarisTheme) => {
    applyLarisTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage mungkin diblokir — abaikan */
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggleTheme = useCallback(() => {
    const current =
      typeof document !== 'undefined' && document.documentElement.classList.contains('light')
        ? 'light'
        : 'dark';
    setTheme(current === 'light' ? 'dark' : 'light');
  }, [setTheme]);

  return { theme, setTheme, toggleTheme };
}
