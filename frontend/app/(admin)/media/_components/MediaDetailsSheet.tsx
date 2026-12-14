'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'use-intl';
import { Cloud, ExternalLink, File, Globe, HardDrive, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useStoragePlace } from '@/components/StorageMoveDialog';
import { apiErrorMessage } from '@/lib/api-error';
import type { CloudDriver, MoveTarget, StorageLocation } from '@/lib/media-storage';
import api from '@/lib/axios';
import { CHECKERBOARD, formatSize } from '@/lib/media-display';
import { cn } from '@/lib/utils';

export interface DetailsFile {
  filename: string;
  url: string;
  webpUrl?: string | null;
  originalName: string;
  mimetype: string;
  size: number;
  width?: number | null;
  height?: number | null;
  folderId?: number | null;
  createdAt: string;
  alt?: string | null;
  title?: string | null;
  storage?: StorageLocation;
}

const ROOT = 'root';

/** Where a file is stored, as a small icon (cards and list rows). */
export function StorageIcon({ at, className }: { at: StorageLocation | undefined; className?: string }) {
  const Icon = at === 'cloud' ? Cloud : at === 'other' ? Globe : HardDrive;
  return <Icon className={cn('h-3.5 w-3.5', at === 'cloud' ? 'text-sky-500' : at === 'other' ? 'text-amber-500' : 'text-muted-foreground', className)} />;
}

/**
 * Media → a file's side panel: preview, size and type, where it is stored (with
 * a move to this server or the cloud storage), alt text, title and folder.
 */
export function MediaDetailsSheet({
  file, onClose, canEdit, cloud, moving, folders, onMove, onSaved,
}: {
  file: DetailsFile | null;
  onClose: () => void;
  canEdit: boolean;
  cloud: CloudDriver | null;
  /** A move is running (one at a time). */
  moving: boolean;
  folders: { id: number; label: string }[];
  onMove: (file: DetailsFile, to: MoveTarget) => void;
  onSaved: () => void;
}) {
  const t = useTranslations('media');
  const format = useFormatter();
  const place = useStoragePlace();
  const [alt, setAlt] = useState('');
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState(ROOT);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!file) return;
    setAlt(file.alt ?? '');
    setTitle(file.title ?? '');
    setFolder(file.folderId ? String(file.folderId) : ROOT);
  }, [file]);

  if (!file) return <Sheet open={false} onOpenChange={() => {}} />;

  const image = file.mimetype.startsWith('image/');
  const at = file.storage ?? 'local';
  const folderId = folder === ROOT ? null : Number(folder);
  const dirty = alt.trim() !== (file.alt ?? '') || title.trim() !== (file.title ?? '') || folderId !== (file.folderId ?? null);
  let origin = '';
  try { origin = new URL(file.url).host; } catch { /* not a URL */ }

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/media/${encodeURIComponent(file.filename)}/details`, { alt: alt.trim(), title: title.trim() });
      if (folderId !== (file.folderId ?? null)) {
        await api.put(`/media/${encodeURIComponent(file.filename)}/folder`, { folderId });
      }
      toast.success(t('details.saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorMessage(err, t('details.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const folderItems: Record<string, string> = { [ROOT]: t('details.noFolder') };
  for (const f of folders) folderItems[String(f.id)] = f.label;

  // A file on another host that is an R2 public address (r2.dev or a bucket URL): R2 that isn't connected here.
  const r2Host = at === 'other' && /\.r2\.(dev|cloudflarestorage\.com)$/.test(origin);
  // Only the moves that make sense: never to where the file already is, never to storage that isn't connected.
  const targets: MoveTarget[] = [];
  if (at !== 'local') targets.push('local');
  if (at !== 'cloud' && cloud) targets.push('cloud');

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="overflow-y-auto" data-testid="media-details">
        <SheetHeader>
          <SheetTitle className="truncate" title={file.originalName}>{file.originalName || file.filename}</SheetTitle>
          <SheetDescription className="sr-only">{file.filename}</SheetDescription>
        </SheetHeader>

        <div className={cn('flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border', !image && 'bg-muted/40')}
          style={image ? CHECKERBOARD : undefined} data-testid="media-details-preview">
          {image ? (
            <img src={file.webpUrl || file.url} alt={file.alt || ''} className="max-h-full max-w-full object-contain" />
          ) : (
            <File className="h-12 w-12 text-muted-foreground" />
          )}
        </div>

        <div className="space-y-1 text-sm">
          <div className="flex items-center justify-between gap-3 text-muted-foreground">
            <span>
              {formatSize(file.size)} · {file.mimetype}
              {file.width && file.height ? ` · ${file.width}×${file.height}` : ''}
            </span>
            <a href={file.url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-foreground hover:underline">
              {t('details.viewOriginal')} <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <p className="text-muted-foreground">{t('details.uploaded', { when: format.relativeTime(new Date(file.createdAt)) })}</p>
        </div>

        <div className="space-y-3 rounded-lg border p-3 text-sm" data-testid="media-details-storage">
          <div className="flex items-start gap-2.5">
            <StorageIcon at={r2Host ? 'cloud' : at} className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">{t('storage.storedOn')}</p>
              <p className="flex flex-wrap items-center gap-x-2 font-medium" title={at === 'other' ? origin : undefined}>
                <span className="first-letter:uppercase" data-testid="media-details-storage-place">
                  {at === 'other' ? (r2Host ? place('r2') : t('storage.where.other')) : place(at === 'cloud' ? cloud : 'local')}
                </span>
                {r2Host && (
                  <span className="rounded border px-1.5 py-px text-[11px] font-normal text-muted-foreground" data-testid="media-details-not-connected">
                    {t('storage.notConnected')}
                  </span>
                )}
              </p>
              {at === 'other' && !r2Host && origin && <p className="break-all text-xs text-muted-foreground">{origin}</p>}
            </div>
          </div>
          {canEdit && targets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {targets.map((to) => (
                <Button key={to} type="button" size="sm" variant="outline" disabled={moving} onClick={() => onMove(file, to)}
                  data-testid={`media-details-move-${to}`}>
                  {moving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <StorageIcon at={to} className="mr-1.5" />}
                  {t('storage.moveTo', { place: place(to === 'cloud' ? cloud : 'local') })}
                </Button>
              ))}
            </div>
          )}
          {canEdit && !cloud && at !== 'cloud' && (
            <p className="text-xs text-muted-foreground" data-testid="media-details-no-cloud">
              {t.rich(r2Host ? 'storage.noCloudR2' : 'storage.noCloud', { link: (chunks) => <Link href="/server-settings" className="underline">{chunks}</Link> })}
            </p>
          )}
        </div>

        <div className="space-y-4">
          {image && (
            <div className="space-y-1.5">
              <Label htmlFor="media-alt">{t('details.alt')}</Label>
              <Input id="media-alt" value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={1000}
                placeholder={t('details.altPlaceholder')} disabled={!canEdit} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="media-title">{t('details.title')}</Label>
            <Input id="media-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255}
              placeholder={file.originalName} disabled={!canEdit} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('details.folder')}</Label>
            <Select value={folder} items={folderItems} onValueChange={(v) => setFolder((v as string) ?? ROOT)} disabled={!canEdit}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ROOT}>{folderItems[ROOT]}</SelectItem>
                {folders.map((f) => <SelectItem key={f.id} value={String(f.id)}>{f.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {canEdit && (
            <Button type="button" className="w-full" disabled={!dirty || saving} onClick={save} data-testid="media-details-save">
              {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
              {t('details.save')}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
