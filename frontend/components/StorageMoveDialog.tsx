'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import type { CloudDriver, MoveTarget } from '@/lib/media-storage';

/** "This server" / "Cloudflare R2" … for a storage. */
export function useStoragePlace() {
  const tStorage = useTranslations('media');
  return (where: 'local' | CloudDriver | null | undefined) => tStorage(`storage.where.${where ?? 'local'}`);
}

/**
 * Confirms moving files between this server and the cloud storage, with the
 * choice to delete the old copies afterwards (off by default). Shared by the
 * media library and Settings → Email & storage.
 */
export function StorageMoveDialog({
  open, onOpenChange, count, to, cloud, canRemoveOld = true, onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  count: number;
  to: MoveTarget;
  cloud: CloudDriver | null;
  /** False when every file is on another host (nothing of ours to delete). */
  canRemoveOld?: boolean;
  onConfirm: (removeOld: boolean) => void;
}) {
  const tStorage = useTranslations('media');
  const place = useStoragePlace();
  const [removeOld, setRemoveOld] = useState(false);
  useEffect(() => { if (open) setRemoveOld(false); }, [open]);
  const target = place(to === 'cloud' ? cloud : 'local');
  const from = place(to === 'cloud' ? 'local' : cloud);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="storage-move-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{tStorage('storage.confirmTitle', { count, place: target })}</AlertDialogTitle>
          <AlertDialogDescription render={<div />}>
            <ul className="list-disc space-y-1 pl-5 text-left">
              <li>{tStorage('storage.confirmCopy', { place: target })}</li>
              {to === 'local' && <li>{tStorage('storage.confirmDisk')}</li>}
              <li>{tStorage('storage.confirmBackground')}</li>
            </ul>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {canRemoveOld && (
          <label className="flex items-start gap-2.5 rounded-md border p-3 text-sm">
            <Checkbox checked={removeOld} onCheckedChange={(v) => setRemoveOld(v === true)} className="mt-0.5" data-testid="storage-move-remove-old" />
            <span>
              <span className="font-medium">{tStorage('storage.removeOld', { place: from })}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{tStorage('storage.removeOldHint')}</span>
            </span>
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{tStorage('storage.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => onConfirm(removeOld)} data-testid="storage-move-confirm">
            {tStorage('storage.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
