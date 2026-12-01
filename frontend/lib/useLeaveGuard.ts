'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * While `dirty`, warns before the page is left: closing or reloading the tab
 * (the browser's own prompt) and clicking a link inside the admin. Returns
 * `confirmLeave()` for navigation the page starts itself (`router.push`):
 * true when there is nothing to lose or the user agrees to leave.
 */
export function useLeaveGuard(dirty: boolean, message: string) {
  const dirtyRef = useRef(dirty);
  const messageRef = useRef(message);
  dirtyRef.current = dirty;
  messageRef.current = message;

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    // Capture phase on the document runs before Next's <Link> handler, so a
    // cancelled click never starts the client-side navigation.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return; // a full page load: beforeunload asks
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page (#anchor)
      if (!window.confirm(messageRef.current)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  return useCallback(() => !dirtyRef.current || window.confirm(messageRef.current), []);
}
