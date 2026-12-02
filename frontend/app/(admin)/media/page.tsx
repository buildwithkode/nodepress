'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Copy,
  Trash2,
  File,
  RefreshCw,
  Loader2,
  Folder,
  FolderPlus,
  FolderOpen,
  ChevronRight,
  Pencil,
  FolderInput,
  Crosshair,
  Link2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { SearchInput } from '@/components/ui/search-input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import api from '../../../lib/axios';
import { useAuth } from '@/context/AuthContext';
import { useRealtimeEvents } from '@/lib/useRealtimeEvents';
import { canEdit as canEditModule } from '@/lib/access';
import { transformUrl } from '@/lib/media-url';
import { FocalPointDialog } from './_components/FocalPointDialog';
import { MediaUsageList, MediaUsageWarning } from './_components/MediaUsage';
import { useTranslations } from 'use-intl';
import { useUploadLimitMb } from '@/lib/use-upload-limit';
import { uploadMedia } from '@/lib/upload-media';

interface MediaFile {
  filename: string;
  url: string;
  webpUrl?: string | null;
  originalName: string;
  mimetype: string;
  size: number;
  width?: number | null;
  height?: number | null;
  focalX?: number | null;
  focalY?: number | null;
  folderId?: number | null;
  createdAt: string;
}

interface MediaFolder {
  id: number;
  name: string;
  parentId: number | null;
}

/** Files per "page" as the library scrolls; a reload keeps at most MAX_RELOAD on screen. */
const PAGE_SIZE = 100;
const MAX_RELOAD = 1000;

const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'];
const isImage = (filename: string) => IMAGE_EXTS.includes(filename.split('.').pop()?.toLowerCase() ?? '');
const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function MediaPage() {
  const t = useTranslations('media');
  const uploadMb = useUploadLimitMb();
  const tc = useTranslations('common');
  const { user } = useAuth();
  const canEdit = canEditModule(user, 'media');

  const [files, setFiles]       = useState<MediaFile[]>([]);
  const [folders, setFolders]   = useState<MediaFolder[]>([]);
  const [loading, setLoading]   = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Folder navigation — null = root (all unfiled), undefined = show all
  const [activeFolderId, setActiveFolderId] = useState<number | null | undefined>(undefined);
  const [newFolderName, setNewFolderName]   = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [showNewFolder, setShowNewFolder]   = useState(false);

  // Folder rename state
  const [editingFolder, setEditingFolder] = useState<MediaFolder | null>(null);
  const [editFolderName, setEditFolderName] = useState('');
  const [renamingFolder, setRenamingFolder] = useState(false);

  // Move file state
  const [movingFile, setMovingFile] = useState<MediaFile | null>(null);
  const [focalFile, setFocalFile] = useState<MediaFile | null>(null);
  const [usageFile, setUsageFile] = useState<MediaFile | null>(null);
  // Search by file name or type, within the open folder ("All Files" = everywhere)
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  // ?search= (from the top-bar search) opens the library already filtered.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('search');
    if (q) setSearch(q);
  }, []);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);
  const [targetFolderId, setTargetFolderId] = useState<string>('unfiled');
  const [movingLoading, setMovingLoading] = useState(false);

  const fetchFolders = async () => {
    try {
      const res = await api.get('/media/folders');
      setFolders(res.data ?? []);
    } catch { /* non-critical */ }
  };

  const queryRef = useRef(query);
  queryRef.current = query;
  const filesRef = useRef(files);
  filesRef.current = files;
  // Bumped by every reload, so a slower "load more" for an old folder/search is dropped.
  const generation = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  const listParams = (folderId: number | null | undefined, page: number, limit: number) => {
    const params: Record<string, any> = { page, limit };
    if (folderId !== undefined) params.folderId = folderId === null ? 'null' : folderId;
    if (queryRef.current) params.search = queryRef.current;
    return params;
  };

  /**
   * Loads the first page. `keep` (refresh, upload, delete, move) reloads as many
   * pages as are already on screen, so the list doesn't shrink back to 100.
   */
  const fetchFiles = async (folderId?: number | null, keep = true) => {
    const gen = ++generation.current;
    const shown = keep ? filesRef.current.length : 0;
    const limit = Math.min(MAX_RELOAD, Math.max(PAGE_SIZE, Math.ceil(shown / PAGE_SIZE) * PAGE_SIZE));
    if (!keep || shown === 0) setLoading(true);
    try {
      const res = await api.get('/media', { params: listParams(folderId, 1, limit) });
      if (gen !== generation.current) return;
      const list: MediaFile[] = Array.isArray(res.data) ? res.data : (res.data.data ?? []);
      setFiles(list);
      setTotal(res.data?.meta?.total ?? list.length);
    } catch {
      toast.error(t('toasts.loadFailed'));
    } finally {
      if (gen === generation.current) setLoading(false);
    }
  };

  /** Next 100 files, added below the ones already shown. */
  const loadMore = async () => {
    if (loadingMoreRef.current) return;
    const gen = generation.current;
    const page = Math.floor(filesRef.current.length / PAGE_SIZE) + 1;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await api.get('/media', { params: listParams(activeFolderId, page, PAGE_SIZE) });
      if (gen !== generation.current) return;
      const list: MediaFile[] = res.data?.data ?? [];
      setFiles((prev) => {
        const seen = new Set(prev.map((f) => f.filename));
        return [...prev, ...list.filter((f) => !seen.has(f.filename))];
      });
      setTotal(res.data?.meta?.total ?? total);
    } catch {
      toast.error(t('toasts.loadFailed'));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  const hasMore = files.length < total;
  // Load the next page when the bottom of the grid scrolls into view.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading) return;
    const io = new IntersectionObserver((items) => {
      if (items.some((i) => i.isIntersecting)) loadMore();
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loading, files.length, activeFolderId, query]);

  useEffect(() => {
    fetchFolders();
    fetchFiles(activeFolderId, false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolderId, query]);

  useRealtimeEvents({
    onMediaUploaded: () => fetchFiles(activeFolderId),
    onMediaDeleted:  () => fetchFiles(activeFolderId),
  });

  const handleDelete = async (filename: string) => {
    try {
      await api.delete(`/media/${filename}`);
      toast.success(t('toasts.fileDeleted'));
      fetchFiles(activeFolderId);
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.deleteFailed'));
    }
  };

  const handleDeleteFolder = async (id: number) => {
    try {
      await api.delete(`/media/folders/${id}`);
      toast.success(t('toasts.folderDeleted'));
      if (activeFolderId === id) setActiveFolderId(undefined);
      fetchFolders();
      fetchFiles(activeFolderId);
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.deleteFailed'));
    }
  };

  const handleRenameFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFolder || !editFolderName.trim()) return;
    setRenamingFolder(true);
    try {
      await api.put(`/media/folders/${editingFolder.id}`, { name: editFolderName.trim() });
      toast.success(t('toasts.folderRenamed'));
      setEditingFolder(null);
      fetchFolders();
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.renameFolderFailed'));
    } finally {
      setRenamingFolder(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      await api.post('/media/folders', {
        name: newFolderName.trim(),
        parentId: typeof activeFolderId === 'number' ? activeFolderId : undefined,
      });
      toast.success(t('toasts.folderCreated'));
      setNewFolderName('');
      setShowNewFolder(false);
      fetchFolders();
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.createFolderFailed'));
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleMoveFile = async () => {
    if (!movingFile) return;
    setMovingLoading(true);
    try {
      const folderId = targetFolderId === 'unfiled' ? null : Number(targetFolderId);
      await api.put(`/media/${movingFile.filename}/folder`, { folderId });
      toast.success(t('toasts.fileMoved'));
      setMovingFile(null);
      fetchFiles(activeFolderId);
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.moveFileFailed'));
    } finally {
      setMovingLoading(false);
    }
  };

  const handleCopyUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    toast.success(t('toasts.urlCopied'));
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      // Auto-assign to current folder if one is selected
      if (typeof activeFolderId === 'number') {
        await api.put(`/media/${uploaded.filename}/folder`, { folderId: activeFolderId }).catch(() => {});
      }
      toast.success(t('toasts.uploaded', { name: file.name }));
      fetchFiles(activeFolderId);
    } catch (err) {
      toast.error(t('toasts.uploadFailed', { name: file.name }), { description: err instanceof Error ? err.message : undefined });
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    fileList.forEach(uploadFile);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = Array.from(e.dataTransfer.files);
    dropped.forEach(uploadFile);
  };

  const rootFolders = folders.filter((f) => f.parentId === null);

  const activeFolderLabel =
    activeFolderId === undefined  ? t('folders.allFiles') :
    activeFolderId === null       ? t('folders.unfiled') :
    folders.find((f) => f.id === activeFolderId)?.name ?? t('folders.folder');

  return (
    <div className="flex flex-col gap-6 md:flex-row h-full">
      {/* ── Folder Sidebar ──────────────────────────────────────────────────── */}
      <aside className="w-full md:w-48 shrink-0 space-y-0.5">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 px-2">{t('folders.title')}</p>

        {/* All files */}
        <button
          onClick={() => setActiveFolderId(undefined)}
          className={cn(
            'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors text-left',
            activeFolderId === undefined
              ? 'bg-accent text-accent-foreground font-medium'
              : 'hover:bg-muted text-muted-foreground hover:text-foreground',
          )}
        >
          <Folder className="h-3.5 w-3.5 shrink-0" />
          {t('folders.allFiles')}
        </button>

        {/* Unfiled */}
        <button
          onClick={() => setActiveFolderId(null)}
          className={cn(
            'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors text-left',
            activeFolderId === null
              ? 'bg-accent text-accent-foreground font-medium'
              : 'hover:bg-muted text-muted-foreground hover:text-foreground',
          )}
        >
          <Folder className="h-3.5 w-3.5 shrink-0 opacity-40" />
          {t('folders.unfiled')}
        </button>

        {rootFolders.length > 0 && <div className="my-1 border-t border-border" />}

        {rootFolders.map((folder) => (
          <div key={folder.id} className="group flex items-center gap-1">
            <button
              onClick={() => setActiveFolderId(folder.id)}
              className={cn(
                'flex-1 flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors text-left min-w-0',
                activeFolderId === folder.id
                  ? 'bg-accent text-accent-foreground font-medium'
                  : 'hover:bg-muted text-muted-foreground hover:text-foreground',
              )}
            >
              {activeFolderId === folder.id
                ? <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                : <Folder className="h-3.5 w-3.5 shrink-0" />
              }
              <span className="truncate">{folder.name}</span>
            </button>

            {canEdit && (
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                {/* Rename Folder Button */}
                <button
                  type="button"
                  onClick={() => {
                    setEditingFolder(folder);
                    setEditFolderName(folder.name);
                  }}
                  title={t('folders.rename')}
                  className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
                >
                  <Pencil className="h-3 w-3" />
                </button>

                {/* Delete Folder Button */}
                <AlertDialog>
                  <AlertDialogTrigger render={
                    <button className="p-1 rounded hover:bg-destructive/10 hover:text-destructive transition-all" title={t('folders.delete')} />
                  }>
                    <Trash2 className="h-3 w-3" />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t('folders.deleteConfirmTitle', { name: folder.name })}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t('folders.deleteConfirmDescription')}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={() => handleDeleteFolder(folder.id)}>
                        {tc('delete')}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </div>
        ))}

        {/* New folder form */}
        {canEdit && (
          <div className="pt-2">
            {showNewFolder ? (
              <form onSubmit={handleCreateFolder} className="flex gap-1">
                <Input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={t('folders.namePlaceholder')}
                  className="h-7 text-xs"
                  onKeyDown={(e) => e.key === 'Escape' && setShowNewFolder(false)}
                />
                <Button type="submit" size="sm" className="h-7 px-2 text-xs" disabled={creatingFolder}>
                  {creatingFolder ? <Loader2 className="h-3 w-3 animate-spin" /> : <ChevronRight className="h-3 w-3" />}
                </Button>
              </form>
            ) : (
              <button
                onClick={() => setShowNewFolder(true)}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                {t('folders.new')}
              </button>
            )}
          </div>
        )}
      </aside>

      {/* ── Main Content ─────────────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <h2 className="text-sm font-semibold text-foreground">{activeFolderLabel}</h2>
          <div className="flex items-center gap-2">
            <div className="w-44 sm:w-64">
              <SearchInput
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setSearch(''); }}
                placeholder={t('library.searchPlaceholder')}
                aria-label={t('library.searchPlaceholder')}
                data-testid="media-search"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => fetchFiles(activeFolderId)}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              {tc('refresh')}
            </Button>
          </div>
        </div>

        {/* Upload Zone */}
        {canEdit && (
          <div
            onClick={() => !uploading && fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={cn(
              'mb-6 border-2 border-dashed rounded-lg flex flex-col items-center justify-center py-10 px-6 cursor-pointer transition-colors select-none',
              dragOver        ? 'border-blue-500 bg-blue-500/10' :
              uploading       ? 'border-border bg-muted/30 cursor-not-allowed opacity-60' :
                                'border-border bg-card hover:border-blue-500/50 hover:bg-blue-500/5',
            )}
          >
            <input ref={fileInputRef} type="file" multiple accept="image/*,.svg,.pdf,.mp4"
              className="hidden" onChange={handleFileChange} disabled={uploading} />
            {uploading
              ? <Loader2 className="h-8 w-8 text-blue-400 animate-spin mb-2" />
              : <Upload className="h-8 w-8 text-muted-foreground mb-2" />
            }
            <p className="text-sm font-medium">{uploading ? t('upload.uploading') : t('upload.prompt')}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{t('upload.limits', { formats: 'JPG, PNG, GIF, WebP, SVG, PDF, MP4', size: `${uploadMb} MB` })}</p>
          </div>
        )}

        {/* Grid */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="rounded-lg border border-border overflow-hidden">
                <Skeleton className="h-32 w-full rounded-none" />
                <div className="p-2 space-y-1.5"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
              </div>
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <Upload className="h-10 w-10 mx-auto mb-3" />
            <p className="text-sm">{query ? t('library.noMatches', { query }) : t('library.empty')}</p>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground mb-4">{total > files.length
              ? t('library.fileCountOf', { count: files.length, total })
              : t('library.fileCount', { count: files.length })}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {files.map((file) => (
                <div key={file.filename}
                  className="rounded-lg border border-border overflow-hidden bg-card hover:bg-muted/30 transition-colors">
                  {/* Thumbnail */}
                  {isImage(file.filename) ? (
                    <a href={file.url} target="_blank" rel="noopener noreferrer" className="relative block">
                      {/* A small square variant (cropped around the focal point) instead of the full original. */}
                      <img
                        src={transformUrl(file.filename, { w: 256, h: 256, fit: 'cover', focalX: file.focalX, focalY: file.focalY })}
                        alt={file.originalName || file.filename}
                        loading="lazy"
                        className="w-full h-32 object-cover block" />
                      {file.webpUrl && (
                        <span className="absolute top-1.5 right-1.5 text-[9px] font-semibold bg-blue-600 text-white rounded px-1 py-0.5 leading-none">
                          WebP
                        </span>
                      )}
                    </a>
                  ) : (
                    <div className="h-32 flex items-center justify-center bg-muted/50">
                      <File className="h-10 w-10 text-muted-foreground" />
                    </div>
                  )}

                  {/* Info */}
                  <div className="p-2.5">
                    <p className="text-xs text-foreground truncate mb-1" title={file.originalName || file.filename}>
                      {file.originalName || file.filename}
                    </p>
                    <div className="flex flex-wrap gap-1 mb-2">
                      <span className="inline-block text-[10px] bg-secondary text-muted-foreground rounded px-1.5 py-0.5">
                        {formatSize(file.size)}
                      </span>
                      {file.width && file.height && (
                        <span className="inline-block text-[10px] bg-secondary text-muted-foreground rounded px-1.5 py-0.5">
                          {file.width}×{file.height}
                        </span>
                      )}
                      {file.folderId && (
                        <span className="inline-block text-[10px] bg-indigo-500/10 text-indigo-400 rounded px-1.5 py-0.5 truncate max-w-[90px]">
                          📁 {folders.find((f) => f.id === file.folderId)?.name ?? t('folders.folder')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 items-center">
                      <Button type="button" variant="outline" size="sm"
                        onClick={() => handleCopyUrl(file.webpUrl || file.url)}
                        className="flex-1 min-w-[4.5rem] h-7 text-xs gap-1"
                        title={file.webpUrl ? t('library.copyWebpUrl') : t('library.copyUrl')}>
                        <Copy className="h-3 w-3" />{file.webpUrl ? 'WebP' : tc('copy')}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setUsageFile(file)}
                        className="h-7 text-xs px-2"
                        title={t('usage.button')}
                        aria-label={t('usage.button')}
                        data-testid="media-usage-button"
                      >
                        <Link2 className="h-3 w-3 text-muted-foreground" />
                      </Button>

                      {canEdit && isImage(file.filename) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setFocalFile(file)}
                          className="h-7 text-xs px-2"
                          title={file.focalX != null ? t('library.focalPointAt', { x: file.focalX, y: file.focalY ?? 0 }) : t('library.setFocalPoint')}
                        >
                          <Crosshair className={cn('h-3 w-3', file.focalX != null ? 'text-indigo-400' : 'text-muted-foreground')} />
                        </Button>
                      )}

                      {/* Move to Folder Button */}
                      {canEdit && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setMovingFile(file);
                            setTargetFolderId(file.folderId ? String(file.folderId) : 'unfiled');
                          }}
                          className="h-7 text-xs px-2"
                          title={t('library.moveToFolder')}
                        >
                          <FolderInput className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                        </Button>
                      )}

                      {canEdit && (
                        <AlertDialog>
                          <AlertDialogTrigger render={
                            <Button variant="ghost" size="icon-xs" title={tc('delete')}
                              className="text-destructive hover:text-destructive hover:bg-destructive/10 h-7 w-7" />
                          }>
                            <Trash2 className="h-3 w-3" />
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t('library.deleteConfirmTitle')}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t.rich('library.deleteConfirmDescription', {
                                  name: file.originalName || file.filename,
                                  strong: (chunks) => <span className="font-medium">{chunks}</span>,
                                })}{file.webpUrl && ` ${t('library.deleteConfirmWebp')}`}
                                <MediaUsageWarning filename={file.filename} />
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
                              <AlertDialogAction variant="destructive" onClick={() => handleDelete(file.filename)}>
                                {tc('delete')}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {hasMore && (
              <div ref={sentinelRef} className="mt-6 flex justify-center">
                <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore} data-testid="media-load-more">
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                  {t('library.loadMore', { count: Math.min(PAGE_SIZE, total - files.length) })}
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Rename Folder Dialog ──────────────────────────────────────────────── */}
      <Dialog open={editingFolder !== null} onOpenChange={(open) => !open && setEditingFolder(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleRenameFolder}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                <Pencil className="h-4 w-4 text-indigo-400" />
                {t('renameDialog.title')}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t('renameDialog.description', { name: editingFolder?.name ?? '' })}
              </DialogDescription>
            </DialogHeader>

            <div className="py-4">
              <Label htmlFor="rename-folder-input" className="text-xs font-medium mb-1.5 block">
                {t('renameDialog.label')}
              </Label>
              <Input
                id="rename-folder-input"
                autoFocus
                value={editFolderName}
                onChange={(e) => setEditFolderName(e.target.value)}
                placeholder={t('folders.namePlaceholder')}
                className="h-9 text-sm"
              />
            </div>

            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditingFolder(null)}>
                {tc('cancel')}
              </Button>
              <Button type="submit" size="sm" disabled={renamingFolder || !editFolderName.trim()}>
                {renamingFolder && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                {t('renameDialog.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Where this file is used ──────────────────────────────────────────── */}
      <Dialog open={usageFile !== null} onOpenChange={(open) => !open && setUsageFile(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <Link2 className="h-4 w-4 text-indigo-400" />
              {t('usage.title')}
            </DialogTitle>
            <DialogDescription className="truncate text-xs text-muted-foreground">
              {usageFile?.originalName || usageFile?.filename}
            </DialogDescription>
          </DialogHeader>
          {usageFile && <MediaUsageList filename={usageFile.filename} />}
        </DialogContent>
      </Dialog>

      {/* ── Move File to Folder Dialog ─────────────────────────────────────────── */}
      <FocalPointDialog
        file={focalFile}
        onClose={() => setFocalFile(null)}
        onSaved={(filename, focalX, focalY) =>
          setFiles((prev) => prev.map((f) => (f.filename === filename ? { ...f, focalX, focalY } : f)))
        }
      />

      <Dialog open={movingFile !== null} onOpenChange={(open) => !open && setMovingFile(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <FolderInput className="h-4 w-4 text-indigo-400" />
              {t('moveDialog.title')}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {t.rich('moveDialog.description', {
                name: movingFile?.originalName || movingFile?.filename || '',
                strong: (chunks) => <span className="font-semibold text-foreground">{chunks}</span>,
              })}
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <Label className="text-xs font-medium block">{t('moveDialog.destination')}</Label>
            <Select value={targetFolderId} onValueChange={(val) => setTargetFolderId(val ?? 'unfiled')}>
              <SelectTrigger className="w-full h-9 text-xs">
                <SelectValue placeholder={t('moveDialog.selectFolder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unfiled">📁 {t('moveDialog.unfiledRoot')}</SelectItem>
                {folders.map((f) => (
                  <SelectItem key={f.id} value={String(f.id)}>
                    📁 {f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setMovingFile(null)}>
              {tc('cancel')}
            </Button>
            <Button type="button" size="sm" onClick={handleMoveFile} disabled={movingLoading}>
              {movingLoading && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              {t('moveDialog.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
