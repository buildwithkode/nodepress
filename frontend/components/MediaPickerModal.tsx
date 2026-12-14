'use client';

import { useEffect, useRef, useState } from 'react';
import { Upload, ImageIcon, Check, Loader2, Crop, RefreshCw, Pencil, Trash2, Search, Plus } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { ImageCropModal } from '@/components/ImageCropModal';
import { useTranslations } from 'use-intl';
import { useUploadLimitMb } from '@/lib/use-upload-limit';
import { uploadMedia } from '@/lib/upload-media';
import { CHECKERBOARD, formatSize } from '@/lib/media-display';

interface MediaFile {
  filename: string;
  url: string;
  originalName: string;
  mimetype: string;
  size?: number;
  width?: number | null;
  height?: number | null;
  /** The library's alt text, offered when the image is picked. */
  alt?: string | null;
}

interface MediaFolder { id: number; name: string; parentId: number | null }

/** Files per request in the library; "Load more" fetches the next page. */
const PAGE_SIZE = 60;

/** Each folder with its full path ("Projects / Apollo"), in tree order. */
function folderPaths(folders: MediaFolder[]) {
  const byParent = new Map<number | null, MediaFolder[]>();
  for (const f of folders) byParent.set(f.parentId, [...(byParent.get(f.parentId) ?? []), f]);
  const out: { id: number; path: string }[] = [];
  const walk = (parent: number | null, prefix: string, depth: number) => {
    if (depth > 20) return;
    for (const f of (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix ? `${prefix} / ${f.name}` : f.name;
      out.push({ id: f.id, path });
      walk(f.id, path, depth + 1);
    }
  };
  walk(null, '', 0);
  return out;
}

/** The underlined tabs of the library window. */
const TAB_LIST = 'h-auto w-full justify-start gap-6 rounded-none border-b border-border bg-transparent p-0';
const TAB = 'rounded-none border-b-2 border-transparent px-0.5 pb-2.5 pt-0 -mb-px text-muted-foreground hover:text-foreground aria-selected:border-foreground aria-selected:bg-transparent aria-selected:text-foreground aria-selected:shadow-none';

export interface ImageValue {
  url: string;
  alt: string;
}

interface Props {
  value: ImageValue | null;
  onChange: (val: ImageValue | null) => void;
  /**
   * Choose several images at once (a multiple image field). The picker is then just its
   * "Add images" button and window: the field shows the list. `remaining` caps the selection.
   */
  selectMany?: { remaining?: number; onPick: (images: ImageValue[]) => void; disabled?: boolean };
}

/** A link pasted from a CDN (ImageKit and the like) — web addresses only. */
function isWebUrl(value: string) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function MediaPickerModal({ value, onChange, selectMany }: Props) {
  const t = useTranslations('media');
  const uploadMb = useUploadLimitMb();
  const tc = useTranslations('common');
  const [open, setOpen]               = useState(false);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [editOpen, setEditOpen]       = useState(false);
  const [editAlt, setEditAlt]         = useState('');
  const [files, setFiles]             = useState<MediaFile[]>([]);
  const [loading, setLoading]         = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string>(value?.url ?? '');
  const [alt, setAlt]                 = useState<string>(value?.alt ?? '');
  const [uploading, setUploading]     = useState(false);
  const [dragOver, setDragOver]       = useState(false);
  const [tab, setTab]                 = useState('browse');
  const [linkUrl, setLinkUrl]         = useState('');
  const [linkBroken, setLinkBroken]   = useState(false);
  const [search, setSearch]           = useState('');
  const [folder, setFolder]           = useState('all');
  const [folders, setFolders]         = useState<{ id: number; path: string }[]>([]);
  const [total, setTotal]             = useState(0);
  const [page, setPage]               = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [picked, setPicked]           = useState<string[]>([]);
  /** Select several: alt text typed for each picked image (else the library's). */
  const [pickedAlts, setPickedAlts]   = useState<Record<string, string>>({});
  /** The image last clicked: the one the File details panel shows. */
  const [focusedUrl, setFocusedUrl]   = useState('');
  /** Every file seen in this window, by URL, so a pick stays described after the search changes. */
  const knownRef = useRef(new Map<string, MediaFile>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const many = !!selectMany;
  const room = selectMany?.remaining;
  const full = room !== undefined && picked.length >= room;

  /** Select several: tick or untick an image, up to the room left. */
  const togglePicked = (url: string) =>
    setPicked((prev) => (prev.includes(url) ? prev.filter((u) => u !== url) : room !== undefined && prev.length >= room ? prev : [...prev, url]));
  const requestRef = useRef(0);

  /** Page 1 replaces the grid; later pages add to it. Answers to an older search are dropped. */
  const fetchFiles = async (nextPage = 1) => {
    const request = ++requestRef.current;
    if (nextPage === 1) setLoading(true); else setLoadingMore(true);
    try {
      const params: Record<string, string | number> = { page: nextPage, limit: PAGE_SIZE };
      if (search.trim()) params.search = search.trim();
      if (folder !== 'all') params.folderId = folder;
      const res = await api.get('/media', { params });
      if (request !== requestRef.current) return;
      const rows: MediaFile[] = Array.isArray(res.data) ? res.data : (res.data.data ?? []);
      for (const row of rows) knownRef.current.set(row.url, row);
      setFiles((prev) => (nextPage === 1 ? rows : [...prev, ...rows]));
      setTotal(res.data?.meta?.total ?? rows.length);
      setPage(nextPage);
    } catch {
      if (request === requestRef.current) toast.error(t('toasts.loadFailed'));
    } finally {
      if (request === requestRef.current) { setLoading(false); setLoadingMore(false); }
    }
  };

  useEffect(() => {
    if (open) {
      setSelectedUrl(value?.url ?? '');
      setAlt(value?.alt ?? '');
      setPicked([]);
      setPickedAlts({});
      setFocusedUrl(value?.url ?? '');
      setTab('browse');
      setSearch('');
      setFolder('all');
      api.get('/media/folders').then((res) => setFolders(folderPaths(Array.isArray(res.data) ? res.data : []))).catch(() => setFolders([]));
    }
  }, [open]);

  // (Re)load the grid when the window opens and as the search or folder changes (search waits for typing to pause).
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => fetchFiles(1), search ? 250 : 0);
    return () => clearTimeout(id);
  }, [open, search, folder]);

  const changeTab = (next: string) => {
    // The link tab shows whatever is selected, so it can be read or edited there.
    if (next === 'link') {
      setLinkUrl(selectedUrl);
      setLinkBroken(false);
    }
    setTab(next);
  };

  const changeLink = (next: string) => {
    const url = next.trim();
    setLinkUrl(next);
    setLinkBroken(false);
    setSelectedUrl(isWebUrl(url) ? url : '');
  };

  const confirm = () => {
    if (many) {
      // On the link tab the link is the pick; elsewhere the ticked images, in the order they were ticked.
      const urls = tab === 'link' ? (selectedUrl ? [selectedUrl] : []) : picked;
      if (urls.length) selectMany!.onPick(urls.map((url) => ({ url, alt: tab === 'link' ? '' : altOf(url).trim() })));
    } else if (selectedUrl) onChange({ url: selectedUrl, alt });
    setOpen(false);
  };
  /** Select several: the alt text a picked image goes in with. */
  const altOf = (url: string) => pickedAlts[url] ?? knownRef.current.get(url)?.alt ?? '';

  /** A click on a tile: select it (or tick it) and show it in File details. */
  const pickTile = (file: MediaFile) => {
    setFocusedUrl(file.url);
    if (many) togglePicked(file.url);
    else if (file.url !== selectedUrl) {
      setSelectedUrl(file.url);
      // The library's alt text for this image, unless it is the image the field already has.
      setAlt(file.url === value?.url ? (value?.alt ?? '') : (file.alt ?? ''));
    }
  };

  // File details: the image last clicked while it is still picked, else the last one picked.
  const detailsUrl = many ? (picked.includes(focusedUrl) ? focusedUrl : picked[picked.length - 1] ?? '') : selectedUrl;
  const details = detailsUrl ? knownRef.current.get(detailsUrl) : undefined;
  const detailsAlt = many ? altOf(detailsUrl) : alt;
  const setDetailsAlt = (next: string) => (many ? setPickedAlts((prev) => ({ ...prev, [detailsUrl]: next })) : setAlt(next));

  const canConfirm = many ? (tab === 'link' ? !!selectedUrl : picked.length > 0) : !!selectedUrl;

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      toast.success(t('toasts.uploaded', { name: file.name }));
      await fetchFiles(1);
      const targetUrl = uploaded.url || uploaded.webpUrl;
      setFocusedUrl(targetUrl);
      if (many) togglePicked(targetUrl);
      else {
        setSelectedUrl(targetUrl);
        setAlt('');
      }
      setTab('browse');
    } catch (err) {
      toast.error(t('toasts.uploadFailed', { name: file.name }), { description: err instanceof Error ? err.message : undefined });
    } finally {
      setUploading(false);
    }
  };

  /** Several files (select many), one after the other; each is ticked as it arrives. */
  const uploadFiles = async (list: FileList | File[]) => {
    const all = Array.from(list);
    for (const file of many ? all : all.slice(0, 1)) await uploadFile(file);
  };

  return (
    <>
      {many ? (
        <Button type="button" variant="outline" size="sm" className="w-full border-dashed" disabled={selectMany!.disabled} onClick={() => setOpen(true)} data-testid="media-picker-add-many">
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          {t('picker.addImages')}
        </Button>
      ) : (
      <div className="space-y-2">
        {/* Empty: an input-style button that opens the library. Once an image is chosen, the card below has every action. */}
        {!value?.url && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="group flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm text-muted-foreground shadow-xs transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <ImageIcon className="h-4 w-4 shrink-0 transition-colors group-hover:text-foreground" />
              <span className="truncate text-xs font-normal sm:text-sm">{t('picker.placeholder')}</span>
            </span>
            <span className="ml-2 shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-primary group-hover:bg-primary/10">{t('picker.browse')}</span>
          </button>
        )}

        {/* The chosen image: about a sixth of the field wide (at least 180px), image on top, details and actions below. */}
        {value?.url && (
          <div className="w-full overflow-hidden rounded-lg border border-border/80 bg-muted/20 sm:w-1/6 sm:min-w-[180px]" data-testid="media-picker-card">
            <img
              src={value.url}
              alt={value.alt || ''}
              className="aspect-video w-full border-b border-border/80 bg-black/10 object-cover"
            />
            <div className="min-w-0 space-y-1 p-2.5 text-xs">
              <p className="truncate font-medium text-foreground" title={value.url.split('/').pop()}>
                {value.url.split('/').pop()}
              </p>
              {value.alt && (
                <p className="truncate text-[11px] text-muted-foreground" title={value.alt}>
                  {t('picker.altPrefix', { alt: value.alt })}
                </p>
              )}
              <div className="-ml-1.5 flex items-center gap-0.5 pt-0.5" data-testid="media-picker-actions">
                {[
                  { key: 'edit', icon: Pencil, label: t('picker.editImage'), cls: 'text-muted-foreground hover:text-foreground', onClick: () => { setEditAlt(value.alt || ''); setEditOpen(true); } },
                  { key: 'crop', icon: Crop, label: t('picker.crop'), cls: 'text-indigo-400 hover:text-indigo-300', onClick: () => { setSelectedUrl(value.url); setAlt(value.alt || ''); setCropModalOpen(true); } },
                  { key: 'change', icon: RefreshCw, label: t('picker.change'), cls: 'text-primary/90 hover:text-primary', onClick: () => setOpen(true) },
                  { key: 'remove', icon: Trash2, label: tc('remove'), cls: 'text-destructive/80 hover:text-destructive', onClick: () => onChange(null) },
                ].map(({ key, icon: Icon, label, cls, onClick }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={onClick}
                    title={label}
                    aria-label={label}
                    className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-muted', cls)}
                    data-testid={`media-picker-${key}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[92vh] flex-col gap-4 sm:h-[85vh] sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{t('picker.title')}</DialogTitle>
          </DialogHeader>

          <Tabs value={tab} onValueChange={changeTab} className="min-h-0 flex-1 gap-4">
            <TabsList className={TAB_LIST}>
              <TabsTrigger value="browse" className={TAB}>{t('picker.browse')}</TabsTrigger>
              <TabsTrigger value="upload" className={TAB}>{t('picker.upload')}</TabsTrigger>
              <TabsTrigger value="link" className={TAB}>{t('picker.link')}</TabsTrigger>
            </TabsList>

            <TabsContent value="browse" className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full min-w-0 sm:w-auto sm:max-w-sm sm:flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('picker.searchPlaceholder')}
                    aria-label={t('picker.searchPlaceholder')}
                    className="pl-9"
                    data-testid="media-picker-search"
                  />
                </div>
                {folders.length > 0 && (
                  <Select value={folder} onValueChange={(v) => setFolder(v ?? 'all')}>
                    <SelectTrigger className="w-44" aria-label={t('picker.folder')} data-testid="media-picker-folder">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('picker.allFolders')}</SelectItem>
                      <SelectItem value="null">{t('picker.noFolder')}</SelectItem>
                      {folders.map((f) => (
                        <SelectItem key={f.id} value={String(f.id)}>{f.path}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <span className="ml-auto text-xs tabular-nums text-muted-foreground" data-testid="media-picker-count">
                  {many && (room !== undefined ? t('picker.selectUpTo', { count: room }) + ' · ' : '')}
                  {many && picked.length > 0 && t('picker.selectedCount', { count: picked.length }) + ' · '}
                  {!loading && t('picker.count', { shown: files.length, total })}
                </span>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                {loading ? (
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
                    {Array.from({ length: 18 }).map((_, i) => (
                      <div key={i} className="aspect-square rounded-md bg-muted animate-pulse" />
                    ))}
                  </div>
                ) : files.length === 0 ? (
                  <div className="py-16 text-center text-sm text-muted-foreground">
                    {search.trim() || folder !== 'all' ? t('picker.noMatches') : t('picker.empty')}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6" data-testid="media-picker-grid">
                      {files.map((file) => {
                        const isImg = file.mimetype?.startsWith('image/');
                        const isSelected = many ? picked.includes(file.url) : selectedUrl === file.url;
                        const order = many ? picked.indexOf(file.url) + 1 : 0;
                        return (
                          <button
                            key={file.filename}
                            type="button"
                            onClick={() => pickTile(file)}
                            disabled={many && !isSelected && full}
                            title={file.originalName}
                            className={cn(
                              'min-w-0 overflow-hidden rounded-md border-2 bg-card text-left transition-all disabled:cursor-not-allowed disabled:opacity-40',
                              isSelected
                                ? 'border-primary ring-2 ring-primary/30'
                                : 'border-border hover:border-muted-foreground/40',
                            )}
                          >
                            <div className={cn('relative aspect-square', !isImg && 'bg-muted')} style={isImg ? CHECKERBOARD : undefined}>
                              {isImg ? (
                                <img
                                  src={file.url}
                                  alt={file.originalName}
                                  loading="lazy"
                                  className={cn('h-full w-full object-contain', file.mimetype === 'image/svg+xml' && 'p-2')}
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground font-mono">
                                  {file.filename.split('.').pop()?.toUpperCase()}
                                </div>
                              )}
                              {isSelected && (
                                many ? (
                                  <div className="absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-foreground shadow ring-2 ring-background">
                                    {order}
                                  </div>
                                ) : (
                                  <div className="absolute top-1 right-1 rounded-full bg-primary p-0.5 shadow ring-2 ring-background">
                                    <Check className="h-3 w-3 text-primary-foreground" />
                                  </div>
                                )
                              )}
                            </div>
                            <div className="border-t px-2 py-1.5" data-testid="media-picker-name">
                              <p className="truncate text-xs font-medium">{file.originalName || file.filename}</p>
                              {typeof file.size === 'number' && <p className="text-[11px] text-muted-foreground">{formatSize(file.size)}</p>}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {files.length < total && (
                      <div className="flex justify-center pt-4">
                        <Button type="button" variant="outline" size="sm" disabled={loadingMore} onClick={() => fetchFiles(page + 1)}>
                          {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          {t('picker.loadMore')}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
              </div>

              {/* File details: the image last clicked — preview, name, size, and its alt text. */}
              {detailsUrl && (
                <aside className="shrink-0 space-y-3 border-t pt-3 md:w-64 md:overflow-y-auto md:border-l md:border-t-0 md:pl-4 md:pt-0" data-testid="media-picker-details">
                  <p className="hidden text-xs font-semibold uppercase tracking-wide text-muted-foreground md:block">{t('picker.fileDetails')}</p>
                  <div className="hidden aspect-video items-center justify-center overflow-hidden rounded-lg border md:flex" style={CHECKERBOARD}>
                    <img src={detailsUrl} alt={detailsAlt} className="h-full w-full object-contain" />
                  </div>
                  <div className="space-y-0.5 text-xs">
                    <p className="break-all font-medium" data-testid="media-picker-details-name">
                      {details?.originalName || detailsUrl.split('/').pop()}
                    </p>
                    {details && (
                      <p className="text-muted-foreground">
                        {[
                          details.width && details.height ? t('picker.pixels', { width: details.width, height: details.height }) : null,
                          typeof details.size === 'number' ? formatSize(details.size) : null,
                        ].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="media-alt" className="text-xs">{t('picker.altText')}</Label>
                    <Textarea
                      id="media-alt"
                      rows={3}
                      className="resize-none text-xs"
                      placeholder={t('picker.altPlaceholder')}
                      value={detailsAlt}
                      onChange={(e) => setDetailsAlt(e.target.value)}
                      data-testid="media-picker-alt"
                    />
                  </div>
                </aside>
              )}
            </TabsContent>

            <TabsContent value="upload" className="min-h-0 flex-1">
              <div
                className={cn(
                  'flex h-full min-h-48 flex-col items-center justify-center rounded-lg border-2 border-dashed p-12 cursor-pointer transition-colors',
                  dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-muted-foreground/50',
                  uploading && 'pointer-events-none opacity-60',
                )}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
                }}
              >
                {uploading ? (
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-muted-foreground mb-3" />
                    <p className="text-sm font-medium">{many ? t('picker.dropPromptMany') : t('picker.dropPrompt')}</p>
                    <p className="text-xs text-muted-foreground mt-1">{t('upload.limits', { formats: 'JPG, PNG, GIF, WebP, SVG', size: `${uploadMb} MB` })}</p>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple={many}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) uploadFiles(e.target.files);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              />
            </TabsContent>

            <TabsContent value="link">
              <div className="space-y-1.5">
                <Label htmlFor="media-link" className="text-sm">{t('picker.linkLabel')}</Label>
                <Input
                  id="media-link"
                  type="url"
                  placeholder="https://ik.imagekit.io/your-id/photo.jpg"
                  value={linkUrl}
                  onChange={(e) => changeLink(e.target.value)}
                />
                <p className={cn('text-xs', linkUrl.trim() && !selectedUrl ? 'text-destructive' : 'text-muted-foreground')}>
                  {linkUrl.trim() && !selectedUrl ? t('picker.linkInvalid') : t('picker.linkHint')}
                </p>
              </div>
              {selectedUrl && (
                <div className="mt-3">
                  {linkBroken ? (
                    <p className="text-xs text-destructive">{t('picker.linkBroken')}</p>
                  ) : (
                    <img
                      key={selectedUrl}
                      src={selectedUrl}
                      alt=""
                      onError={() => setLinkBroken(true)}
                      className="h-32 max-w-full rounded-md border border-border object-contain bg-muted"
                    />
                  )}
                </div>
              )}
            </TabsContent>
          </Tabs>

            {/* Alt text for a linked image (browsed images have it in File details) */}
            {selectedUrl && tab === 'link' && !many && (
              <div className="space-y-1.5">
                <Label htmlFor="media-alt" className="text-sm">
                  {t('picker.altText')} <span className="text-muted-foreground font-normal">{t('picker.optionalHint')}</span>
                </Label>
                <Input
                  id="media-alt"
                  placeholder={t('picker.altPlaceholder')}
                  value={alt}
                  onChange={(e) => setAlt(e.target.value)}
                />
              </div>
            )}

          <DialogFooter className="flex items-center justify-between sm:justify-between w-full">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {tc('cancel')}
            </Button>
            <div className="flex items-center gap-2">
              {!many && <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (selectedUrl) {
                    setCropModalOpen(true);
                  }
                }}
                disabled={!selectedUrl || tab === 'link'}
                className="gap-1.5 text-indigo-400 hover:text-indigo-300"
              >
                <Crop className="h-3.5 w-3.5" />
                {t('picker.cropZoom')}
              </Button>}
              <Button type="button" onClick={confirm} disabled={!canConfirm} data-testid="media-picker-confirm">
                {many ? t('picker.useImages', { count: tab === 'link' ? 1 : picked.length }) : t('picker.useImage')}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Image Crop & Resize Modal */}
      {/* Edit the chosen image's details (its alt text) without picking it again */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('picker.editImage')}</DialogTitle>
          </DialogHeader>
          {value?.url && (
            <div className="space-y-4">
              <img src={value.url} alt={editAlt} className="max-h-56 w-full rounded-md border border-border bg-black/10 object-contain" />
              <p className="truncate text-xs text-muted-foreground" title={value.url}>{value.url.split('/').pop()}</p>
              <div className="space-y-1.5">
                <Label htmlFor="media-edit-alt" className="text-sm">{t('picker.altText')}</Label>
                <Input
                  id="media-edit-alt"
                  autoFocus
                  placeholder={t('picker.altPlaceholder')}
                  value={editAlt}
                  onChange={(e) => setEditAlt(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onChange({ url: value.url, alt: editAlt.trim() }); setEditOpen(false); } }}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>{tc('cancel')}</Button>
            <Button type="button" data-testid="media-picker-edit-save" onClick={() => { if (value?.url) onChange({ url: value.url, alt: editAlt.trim() }); setEditOpen(false); }}>{tc('save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageCropModal
        open={cropModalOpen}
        onOpenChange={setCropModalOpen}
        imageUrl={selectedUrl || value?.url || ''}
        altText={alt || value?.alt || ''}
        onCropComplete={(cropped) => {
          onChange({ url: cropped.url, alt: cropped.alt || alt });
          setOpen(false);
        }}
      />
    </>
  );
}
