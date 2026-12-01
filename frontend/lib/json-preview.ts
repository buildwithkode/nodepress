'use client';

import { useCallback, useEffect, useState } from 'react';
import { isNarrowScreen } from '@/components/SidePane';

/**
 * Whether the editors' JSON preview is open. Closed until someone opens it; after that the choice
 * is remembered in this browser and shared by every editor with a JSON preview (pages, content
 * types, forms) and by other open tabs. On narrow screens it always starts closed.
 */
const KEY = 'np_json_preview';
const EVENT = 'np:json-preview';

function readSaved(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function saveJsonPreviewOpen(open: boolean) {
  try {
    window.localStorage.setItem(KEY, open ? '1' : '0');
  } catch {
    /* private mode or storage blocked: the choice just isn't remembered */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: open }));
}

/** The remembered choice, read after mount (so server and first client render agree: closed). */
export function useJsonPreviewOpen(): [boolean, (next: boolean | ((open: boolean) => boolean)) => void] {
  const [open, setOpenState] = useState(false);

  useEffect(() => {
    if (!isNarrowScreen()) setOpenState(readSaved());
    const onLocal = (e: Event) => setOpenState(!!(e as CustomEvent<boolean>).detail);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) setOpenState(e.newValue === '1'); };
    window.addEventListener(EVENT, onLocal);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT, onLocal);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setOpen = useCallback((next: boolean | ((open: boolean) => boolean)) => {
    setOpenState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      // Remember it after this render; other editors on the page pick it up through the event.
      queueMicrotask(() => saveJsonPreviewOpen(value));
      return value;
    });
  }, []);

  return [open, setOpen];
}
