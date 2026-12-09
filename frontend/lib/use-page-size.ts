'use client';

import { useCallback, useEffect, useState } from 'react';

/** The sizes a list's "Rows per page" offers. */
export const PAGE_SIZES = [10, 25, 50, 100];
export const DEFAULT_PAGE_SIZE = 25;

/**
 * A list's rows per page, remembered in the browser under `key` (one per list, or per content
 * type): `np_<key>`. Starts at the default on the server and on the first render, then the saved
 * size, so the page hydrates cleanly.
 */
export function usePageSize(key: string): [number, (size: number) => void] {
  const storageKey = `np_${key}`;
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      setSize(PAGE_SIZES.includes(saved) ? saved : DEFAULT_PAGE_SIZE);
    } catch {
      setSize(DEFAULT_PAGE_SIZE); // storage blocked
    }
  }, [storageKey]);

  const change = useCallback((next: number) => {
    setSize(next);
    try { localStorage.setItem(storageKey, String(next)); } catch { /* storage blocked */ }
  }, [storageKey]);

  return [size, change];
}
