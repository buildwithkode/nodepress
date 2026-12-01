'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter,
  AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog';

/**
 * While `dirty`, asks before the page is left, in the admin's own dialog:
 * Stay, Leave without saving, or Save & leave (`onSave` resolves true when
 * the save worked). Covers admin links and navigation the page starts itself
 * through `guard(() => router.push(…))`. Closing or reloading the tab can
 * only get the browser's own prompt. Render `leaveDialog` once in the page.
 */
export function useLeaveGuard(dirty: boolean, onSave: () => Promise<boolean>) {
  const t = useTranslations('common');
  const router = useRouter();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const dirtyRef = useRef(dirty);
  const onSaveRef = useRef(onSave);
  dirtyRef.current = dirty;
  onSaveRef.current = onSave;

  const guard = useCallback((leave: () => void) => {
    if (dirtyRef.current) setPending(() => leave);
    else leave();
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    // Capture phase on the document runs before Next's <Link> handler, so the
    // click never starts a navigation; the dialog decides instead.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return; // a full page load: beforeunload asks
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page (#anchor)
      e.preventDefault();
      e.stopPropagation();
      setPending(() => () => router.push(url.pathname + url.search + url.hash));
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, router]);

  const leaveDialog: ReactNode = (
    <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('leaveDialog.title')}</AlertDialogTitle>
          <AlertDialogDescription>{t('leaveDialog.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('leaveDialog.stay')}</AlertDialogCancel>
          <AlertDialogAction variant="outline" className="text-destructive hover:text-destructive" onClick={() => pending?.()}>
            {t('leaveDialog.discard')}
          </AlertDialogAction>
          <AlertDialogAction
            data-save-shortcut
            onClick={() => {
              const leave = pending;
              void onSaveRef.current().then((ok) => { if (ok) leave?.(); });
            }}
          >
            {t('leaveDialog.saveAndLeave')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { guard, leaveDialog };
}
