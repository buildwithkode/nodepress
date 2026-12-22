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
  ChevronRight,
  Pencil,
  FolderInput,
  Crosshair,
  Link2,
  List,
  LayoutGrid,
  MoreHorizontal,
  X,
  ExternalLink,
  ChevronDown,
  Info,
  Cloud,
  Check,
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
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
import { apiErrorMessage } from '@/lib/api-error';
import api from '../../../lib/axios';
import { useAuth } from '@/context/AuthContext';
import { useRealtimeEvents } from '@/lib/useRealtimeEvents';
import { canEdit as canEditModule } from '@/lib/access';
import { RetryImage } from '@/components/RetryImage';
import { transformUrl } from '@/lib/media-url';
import { FocalPointDialog } from './_components/FocalPointDialog';
import { MediaUsageList, MediaUsageWarning } from './_components/MediaUsage';
import { MediaDetailsSheet, StorageIcon } from './_components/MediaDetailsSheet';
import { StorageMoveDialog, useStoragePlace } from '@/components/StorageMoveDialog';
import { useMediaStorage, type MoveTarget, type StorageLocation } from '@/lib/media-storage';
import { useTranslations } from 'use-intl';
import { useUploadLimitMb } from '@/lib/use-upload-limit';
import { uploadMedia } from '@/lib/upload-media';
import { CHECKERBOARD, formatSize } from '@/lib/media-display';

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
  alt?: string | null;
  title?: string | null;
  /** Where the file is: this server, the cloud storage or another host. */
  storage?: StorageLocation;
}

interface MediaFolder {
  id: number;
  name: string;
  parentId: number | null;
}

/** Files per "page" as the library scrolls; a reload keeps at most MAX_RELOAD on screen. */
const PAGE_SIZE = 100;
const MAX_RELOAD = 1000;

const VIEW_KEY = 'np_media_view';
/** Square cards, as many per row as fit. */
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 sm:gap-4';

const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'];
const isImage = (filename: string) => IMAGE_EXTS.includes(filename.split('.').pop()?.toLowerCase() ?? '');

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
  const [deletingFile, setDeletingFile] = useState<MediaFile | null>(null);
  // The side panel shows the file with this name (looked up in `files`, so reloads refresh it).
  const [detailsName, setDetailsName] = useState<string | null>(null);
  // Files waiting for the "Move to this server / the cloud" confirmation.
  const [storageMove, setStorageMove] = useState<{ filenames: string[]; to: MoveTarget; canRemoveOld: boolean } | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<MediaFolder | null>(null);
  // Files picked for a bulk move or delete (by filename). Shift-click picks a range.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const lastPicked = useRef<number | null>(null);
  // Grid or list, remembered in this browser.
  const [view, setView] = useState<'grid' | 'list'>('grid');
  useEffect(() => {
    try { if (localStorage.getItem(VIEW_KEY) === 'list') setView('list'); } catch { /* storage blocked */ }
  }, []);
  const changeView = (next: 'grid' | 'list') => {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* storage blocked */ }
  };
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
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  // Files to move into the folder the New Folder dialog creates (from a move menu with no folders).
  const [moveAfterCreate, setMoveAfterCreate] = useState<string[] | null>(null);
  const openCreateFolder = (moveNames: string[] | null = null) => {
    setNewFolderName('');
    setMoveAfterCreate(moveNames);
    setShowNewFolder(true);
  };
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

  // A new folder or search starts with nothing picked.
  useEffect(() => {
    setSelected(new Set());
    lastPicked.current = null;
  }, [activeFolderId, query]);

  const place = useStoragePlace();
  const { info: storageInfo, start: startStorageMove, running: storageMoving } = useMediaStorage((run) => {
    fetchFiles(activeFolderId);
    const where = place(run.target === 'cloud' ? storageInfo?.cloud : 'local');
    if (run.status === 'failed') toast.error(t('storage.runFailed', { error: run.error ?? '' }));
    else if (run.failed > 0) toast.error(t('storage.finishedFailed', { count: run.failed }), { description: run.failures[0]?.error });
    if (run.moved > 0) toast.success(t('storage.finished', { count: run.moved, place: where }));
  });
  const cloud = storageInfo?.cloud ?? null;
  const askStorageMove = (list: MediaFile[], to: MoveTarget) => {
    const movable = list.filter((f) => (f.storage ?? 'local') !== to);
    if (movable.length === 0) return;
    // Old copies are only ever deleted from this server or the cloud storage.
    setStorageMove({ filenames: movable.map((f) => f.filename), to, canRemoveOld: movable.some((f) => (f.storage ?? 'local') !== 'other') });
  };
  const confirmStorageMove = async (removeOld: boolean) => {
    if (!storageMove) return;
    const { filenames, to } = storageMove;
    setStorageMove(null);
    try {
      await startStorageMove(filenames, to, removeOld);
      toast.success(t('storage.started'));
    } catch (err) {
      toast.error(apiErrorMessage(err, t('storage.startFailed')));
    }
  };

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
      const res = await api.post('/media/folders', {
        name: newFolderName.trim(),
        parentId: typeof activeFolderId === 'number' ? activeFolderId : undefined,
      });
      toast.success(t('toasts.folderCreated'));
      setNewFolderName('');
      setShowNewFolder(false);
      await fetchFolders();
      if (moveAfterCreate?.length && res.data?.id) await moveFiles(moveAfterCreate, res.data.id, res.data.name);
      setMoveAfterCreate(null);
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
      const folderId = Number(targetFolderId);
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

  // Only files still on screen count (another tab may have deleted some).
  const selectedFiles = files.filter((f) => selected.has(f.filename));
  const selectionOn = selectedFiles.length > 0;
  const allSelected = files.length > 0 && selectedFiles.length === files.length;
  const clearSelection = () => { setSelected(new Set()); lastPicked.current = null; };
  const selectAll = () => setSelected(new Set(files.map((f) => f.filename)));
  const togglePick = (index: number, range: boolean) => {
    const name = files[index]?.filename;
    if (!name) return;
    setSelected((prev) => {
      const next = new Set(prev);
      const on = !prev.has(name);
      if (range && lastPicked.current !== null) {
        const from = Math.min(lastPicked.current, index);
        const to = Math.max(lastPicked.current, index);
        for (let i = from; i <= to; i++) {
          if (on) next.add(files[i].filename); else next.delete(files[i].filename);
        }
      } else if (on) next.add(name); else next.delete(name);
      return next;
    });
    lastPicked.current = index;
  };

  // Escape clears the selection (but not while typing or inside a dialog/menu).
  useEffect(() => {
    if (!selectionOn) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || e.defaultPrevented || el?.closest('input, textarea, [role=dialog], [role=menu]')) return;
      clearSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectionOn]);

  /** The bulk routes take up to 500 names per request. */
  const chunks = (names: string[]) => {
    const out: string[][] = [];
    for (let i = 0; i < names.length; i += 500) out.push(names.slice(i, i + 500));
    return out;
  };

  const handleBulkDelete = async () => {
    setBulkBusy(true);
    let deleted = 0;
    const failed: { filename: string; message: string }[] = [];
    try {
      for (const filenames of chunks(selectedFiles.map((f) => f.filename))) {
        const res = await api.post('/media/bulk-delete', { filenames });
        deleted += res.data?.deleted?.length ?? 0;
        failed.push(...(res.data?.failed ?? []));
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.deleteFailed'));
    } finally {
      if (deleted) toast.success(t('toasts.bulkDeleted', { count: deleted }));
      if (failed.length) toast.error(t('toasts.bulkDeleteFailed', { count: failed.length }), { description: failed[0].message });
      setBulkBusy(false);
      setConfirmBulkDelete(false);
      clearSelection();
      fetchFiles(activeFolderId);
    }
  };

  const handleBulkMove = (folderId: number) => moveFiles(selectedFiles.map((f) => f.filename), folderId);

  /** Move files into a folder; `name` is passed when the folder list hasn't reloaded yet. */
  const moveFiles = async (names: string[], folderId: number, name?: string) => {
    setBulkBusy(true);
    let moved = 0;
    try {
      for (const filenames of chunks(names)) {
        const res = await api.put('/media/bulk-folder', { filenames, folderId });
        moved += res.data?.moved ?? 0;
      }
      toast.success(t('toasts.bulkMoved', { count: moved, folder: name ?? folderPath(folderId) }));
      clearSelection();
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('toasts.moveFileFailed'));
    } finally {
      setBulkBusy(false);
      fetchFiles(activeFolderId);
    }
  };

  /** "Parent / Child" for the move menu. */
  const folderPath = (id: number) => {
    const names: string[] = [];
    for (let f = folders.find((x) => x.id === id); f && names.length < 20; f = folders.find((x) => x.id === f!.parentId)) names.unshift(f.name);
    return names.join(' / ') || t('folders.folder');
  };

  const openFile = (file: MediaFile) => window.open(file.url, '_blank', 'noopener,noreferrer');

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

  const currentFolder = typeof activeFolderId === 'number' ? folders.find((f) => f.id === activeFolderId) ?? null : null;
  // Children of the open folder ("All Files" shows the top-level folders).
  const childFolders = activeFolderId === undefined
    ? folders.filter((f) => f.parentId === null)
    : typeof activeFolderId === 'number' ? folders.filter((f) => f.parentId === activeFolderId) : [];
  // All Files › parent › … › open folder
  const crumbs: { id: number | null | undefined; label: string }[] = [{ id: undefined, label: t('folders.allFiles') }];
  if (activeFolderId === null) crumbs.push({ id: null, label: t('folders.unfiled') });
  if (currentFolder) {
    const chain: MediaFolder[] = [];
    for (let f: MediaFolder | undefined = currentFolder; f && chain.length < 20; f = folders.find((x) => x.id === f!.parentId)) chain.unshift(f);
    chain.forEach((f) => crumbs.push({ id: f.id, label: f.name }));
  }

  const fileMenu = (file: MediaFile, className?: string) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-xs" className={cn('h-7 w-7', className)}
          aria-label={t('library.actions')} title={t('library.actions')} data-testid="media-file-menu">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem className="gap-2 text-sm" onSelect={() => setDetailsName(file.filename)} data-testid="media-details-button">
          <Info className="h-4 w-4 text-muted-foreground" /> {t('details.button')}
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2 text-sm" onSelect={() => openFile(file)} data-testid="media-open-file">
          <ExternalLink className="h-4 w-4 text-muted-foreground" /> {t('library.openFile')}
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2 text-sm" onSelect={() => handleCopyUrl(file.url)}>
          <Copy className="h-4 w-4 text-muted-foreground" /> {t('library.copyUrl')}
        </DropdownMenuItem>
        {file.webpUrl && (
          <DropdownMenuItem className="gap-2 text-sm" onSelect={() => handleCopyUrl(file.webpUrl!)}>
            <Copy className="h-4 w-4 text-blue-500" /> {t('library.copyWebpUrl')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="gap-2 text-sm" onSelect={() => setUsageFile(file)} data-testid="media-usage-button">
          <Link2 className="h-4 w-4 text-muted-foreground" /> {t('usage.button')}
        </DropdownMenuItem>
        {canEdit && isImage(file.filename) && (
          <DropdownMenuItem className="gap-2 text-sm" onSelect={() => setFocalFile(file)}>
            <Crosshair className={cn('h-4 w-4', file.focalX != null ? 'text-indigo-400' : 'text-muted-foreground')} />
            {file.focalX != null ? t('library.focalPointAt', { x: file.focalX, y: file.focalY ?? 0 }) : t('library.setFocalPoint')}
          </DropdownMenuItem>
        )}
        {canEdit && (
          <DropdownMenuItem className="gap-2 text-sm" onSelect={() => {
            // No folders yet: create one and move the file into it.
            if (folders.length === 0) { openCreateFolder([file.filename]); return; }
            setMovingFile(file);
            setTargetFolderId(file.folderId ? String(file.folderId) : '');
          }}>
            <FolderInput className="h-4 w-4 text-muted-foreground" /> {t('library.moveToFolder')}
          </DropdownMenuItem>
        )}
        {canEdit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2 text-sm text-destructive focus:text-destructive" onSelect={() => setDeletingFile(file)}>
              <Trash2 className="h-4 w-4" /> {tc('delete')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-5">
      {/* ── Header ───────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold tracking-tight">{t('library.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground" data-testid="media-total">{t('library.total', { count: total })}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canEdit && selectionOn && (
            <>
              <Button variant="ghost" onClick={clearSelection} data-testid="media-clear-selection"
                title={t('library.clearSelection')} aria-label={t('library.clearSelection')}>
                <X className="h-4 w-4 sm:mr-1.5" />
                <span className="hidden sm:inline">{t('library.selectedCount', { count: selectedFiles.length })}</span>
              </Button>
              {!allSelected && (
                <Button variant="outline" onClick={selectAll} data-testid="media-select-all">
                  {t('library.selectAll')}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" disabled={bulkBusy} data-testid="media-bulk-move">
                    <FolderInput className="h-4 w-4 mr-1.5" />
                    {t('library.moveSelected', { count: selectedFiles.length })}
                    <ChevronDown className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-80 w-56 overflow-y-auto">
                  {folders.length === 0 && (
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">{t('library.noFolders')}</p>
                  )}
                  {folders
                    .map((f) => ({ id: f.id, label: folderPath(f.id) }))
                    .sort((a, b) => a.label.localeCompare(b.label))
                    .map((f) => (
                      <DropdownMenuItem key={f.id} className="gap-2 text-sm" disabled={f.id === activeFolderId}
                        onSelect={() => handleBulkMove(f.id)}>
                        <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                        <span className="truncate">{f.label}</span>
                      </DropdownMenuItem>
                    ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="gap-2 text-sm" data-testid="media-bulk-move-new-folder"
                    onSelect={() => openCreateFolder(selectedFiles.map((f) => f.filename))}>
                    <FolderPlus className="h-4 w-4 text-muted-foreground" /> {t('library.newFolderAndMove')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {(cloud || selectedFiles.some((f) => f.storage === 'other')) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" disabled={bulkBusy || storageMoving} data-testid="media-bulk-storage">
                      <Cloud className="h-4 w-4 mr-1.5" />
                      {t('storage.menu')}
                      <ChevronDown className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    {(['local', 'cloud'] as const).filter((to) => to === 'local' || cloud).map((to) => {
                      const n = selectedFiles.filter((f) => (f.storage ?? 'local') !== to).length;
                      return (
                        <DropdownMenuItem key={to} className="gap-2 text-sm" disabled={n === 0}
                          onSelect={() => askStorageMove(selectedFiles, to)} data-testid={`media-bulk-storage-${to}`}>
                          <StorageIcon at={to} className="h-4 w-4" />
                          <span className="flex-1">{t('storage.moveTo', { place: place(to === 'cloud' ? cloud : 'local') })}</span>
                          <span className="text-xs text-muted-foreground">{n}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button variant="outline" disabled={bulkBusy} onClick={() => setConfirmBulkDelete(true)} data-testid="media-bulk-delete"
                className="border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive">
                {bulkBusy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1.5" />}
                {t('library.deleteSelected', { count: selectedFiles.length })}
              </Button>
            </>
          )}
          {!selectionOn && (
          <Button variant="outline" size="icon" onClick={() => fetchFiles(activeFolderId)}
            title={tc('refresh')} aria-label={tc('refresh')}>
            <RefreshCw className="h-4 w-4" />
          </Button>
          )}
          {canEdit && !selectionOn && (
            <Button variant="outline" onClick={() => openCreateFolder()} data-testid="media-new-folder"
              title={t('folders.new')} aria-label={t('folders.new')}>
              <FolderPlus className="h-4 w-4 sm:mr-1.5" />
              <span className="hidden sm:inline">{t('folders.new')}</span>
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={() => changeView(view === 'grid' ? 'list' : 'grid')}
            title={view === 'grid' ? t('library.listView') : t('library.gridView')}
            aria-label={view === 'grid' ? t('library.listView') : t('library.gridView')}
            data-testid="media-view-toggle">
            {view === 'grid' ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* ── Storage move in progress ─────────────────────────────────────────── */}
      {storageInfo?.run?.status === 'running' && (
        <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-4 py-2.5 text-sm" data-testid="media-storage-progress">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
          <span className="flex-1">
            {t('storage.progress', {
              place: place(storageInfo.run.target === 'cloud' ? cloud : 'local'),
              moved: storageInfo.run.moved + storageInfo.run.failed,
              total: storageInfo.run.total,
            })}
          </span>
          <div className="hidden h-1.5 w-40 overflow-hidden rounded-full bg-muted sm:block">
            <div className="h-full bg-primary transition-all"
              style={{ width: `${Math.round(((storageInfo.run.moved + storageInfo.run.failed) / Math.max(1, storageInfo.run.total)) * 100)}%` }} />
          </div>
        </div>
      )}

      {/* ── Upload Zone ──────────────────────────────────────────────────────── */}
      {canEdit && (
        <div
          onClick={() => !uploading && fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={cn(
            'border-2 border-dashed rounded-lg flex flex-col items-center justify-center py-10 px-6 cursor-pointer transition-colors select-none text-center',
            dragOver        ? 'border-blue-500 bg-blue-500/10' :
            uploading       ? 'border-border bg-muted/30 cursor-not-allowed opacity-60' :
                              'border-border bg-card hover:border-blue-500/50 hover:bg-blue-500/5',
          )}
        >
          <input ref={fileInputRef} type="file" multiple accept="image/*,.svg,.pdf,.mp4"
            className="hidden" onChange={handleFileChange} disabled={uploading} />
          {uploading
            ? <Loader2 className="h-7 w-7 text-blue-400 animate-spin mb-2" />
            : <Upload className="h-7 w-7 text-muted-foreground mb-2" />
          }
          <p className="text-sm font-medium">{uploading ? t('upload.uploading') : t('upload.prompt')}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{t('upload.limits', { formats: 'JPG, PNG, GIF, WebP, SVG, PDF, MP4', size: `${uploadMb} MB` })}</p>
        </div>
      )}

      {/* ── Path + search ────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav className="flex min-w-0 flex-wrap items-center gap-1 text-sm" aria-label={t('folders.title')} data-testid="media-breadcrumb">
          {crumbs.map((crumb, i) => {
            const last = i === crumbs.length - 1;
            return (
              <span key={String(crumb.id)} className="flex min-w-0 items-center gap-1">
                {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                {last ? (
                  <span className="truncate font-medium text-foreground">{crumb.label}</span>
                ) : (
                  <button type="button" onClick={() => setActiveFolderId(crumb.id)}
                    className="truncate text-muted-foreground transition-colors hover:text-foreground">
                    {crumb.label}
                  </button>
                )}
              </span>
            );
          })}
          {canEdit && currentFolder && (
            <span className="ml-1 flex items-center gap-0.5">
              <Button variant="ghost" size="icon-xs" title={t('folders.rename')} aria-label={t('folders.rename')}
                onClick={() => { setEditingFolder(currentFolder); setEditFolderName(currentFolder.name); }}>
                <Pencil className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon-xs" title={t('folders.delete')} aria-label={t('folders.delete')}
                className="text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={() => setDeletingFolder(currentFolder)}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </span>
          )}
        </nav>
        <div className="w-full sm:w-80">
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
      </div>

      {/* ── Folders ──────────────────────────────────────────────────────────── */}
      {childFolders.length > 0 && (
        <div className="flex flex-wrap gap-2" data-testid="media-folders">
          {childFolders.map((folder) => (
            <button key={folder.id} type="button" onClick={() => setActiveFolderId(folder.id)}
              className="flex max-w-[16rem] items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-sm transition-colors hover:border-primary/50">
              <Folder className="h-4 w-4 shrink-0 text-amber-500" />
              <span className="truncate">{folder.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* ── Files ────────────────────────────────────────────────────────────── */}
      {loading ? (
        <div className={GRID}>
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-border overflow-hidden bg-card">
              <Skeleton className="aspect-square w-full rounded-none" />
              <div className="p-2.5 space-y-1.5"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-1/3" /></div>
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
          {view === 'grid' ? (
            <div className={GRID} data-testid="media-grid">
              {files.map((file, index) => {
                const picked = selected.has(file.filename);
                return (
                <div key={file.filename} data-testid="media-card" data-selected={picked || undefined}
                  // Clicking a card picks it (shift-click picks a range); "Open file" is in its menu.
                  // Roles that can't edit have nothing to pick, so for them a click opens the file.
                  role={canEdit ? 'checkbox' : 'link'}
                  aria-checked={canEdit ? picked : undefined}
                  aria-label={file.originalName || file.filename}
                  tabIndex={0}
                  onClick={(e) => (canEdit ? togglePick(index, e.shiftKey) : openFile(file))}
                  onKeyDown={(e) => {
                    if (e.key !== ' ' && e.key !== 'Enter') return;
                    e.preventDefault();
                    if (canEdit) togglePick(index, e.shiftKey); else openFile(file);
                  }}
                  className={cn('group relative cursor-pointer select-none rounded-lg border overflow-hidden bg-card transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    // Picked: a thick blue outline plus a tick, visible on any photo and in both themes.
                    picked ? 'border-blue-500 ring-[3px] ring-blue-500 ring-offset-2 ring-offset-background' : 'border-border hover:border-primary/40')}>
                  <div className="relative aspect-square">
                  <div className={cn('h-full', !isImage(file.filename) && 'bg-muted/40')} style={isImage(file.filename) ? CHECKERBOARD : undefined}
                    title={file.originalName || file.filename}>
                    {isImage(file.filename) ? (
                      // A small square variant (cropped around the focal point) instead of the full original.
                      <RetryImage
                        src={transformUrl(file.filename, { w: 320, h: 320, fit: 'cover', focalX: file.focalX, focalY: file.focalY })}
                        fallbackSrc={file.webpUrl || file.url}
                        alt={file.originalName || file.filename}
                        loading="lazy"
                        className="h-full w-full object-cover block" />
                    ) : (
                      <span className="flex h-full items-center justify-center">
                        <File className="h-10 w-10 text-muted-foreground" />
                      </span>
                    )}
                  </div>
                  {canEdit && (
                    <span aria-hidden data-testid="media-card-tick"
                      className={cn('pointer-events-none absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow transition-opacity',
                        picked ? 'border-white bg-blue-500 text-white opacity-100'
                          : 'border-white/90 bg-black/30 text-transparent opacity-0 group-hover:opacity-100')}>
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </span>
                  )}
                  <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1">
                    {file.webpUrl && (
                      <span className="text-[9px] font-semibold bg-blue-600 text-white rounded px-1 py-0.5 leading-none">WebP</span>
                    )}
                    {(cloud || file.storage === 'other') && (
                      <span className="rounded bg-background/85 p-0.5 backdrop-blur-sm" data-testid="media-card-storage" data-storage={file.storage}
                        title={file.storage === 'other' ? t('storage.where.other') : place(file.storage === 'cloud' ? cloud : 'local')}>
                        <StorageIcon at={file.storage} className="h-3 w-3" />
                      </span>
                    )}
                  </span>
                  {/* The menu (and its portalled items) must not pick the card. */}
                  <div className="absolute top-2 right-2" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); }}>
                    {fileMenu(file, 'bg-background/85 backdrop-blur-sm md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100 md:focus-visible:opacity-100 md:data-[state=open]:opacity-100')}
                  </div>
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="truncate text-sm font-medium" title={file.originalName || file.filename}>
                      {file.originalName || file.filename}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
                  </div>
                </div>
                );
              })}
            </div>
          ) : (
            <Table data-testid="media-list">
              <TableHeader>
                <TableRow>
                  {canEdit && (
                    <TableHead className="w-10">
                      <Checkbox checked={allSelected} indeterminate={selectionOn && !allSelected}
                        onCheckedChange={(on) => (on ? selectAll() : clearSelection())}
                        aria-label={t('library.selectAll')} data-testid="media-list-select-all" />
                    </TableHead>
                  )}
                  <TableHead className="w-14" />
                  <TableHead>{t('library.columns.name')}</TableHead>
                  <TableHead className="w-24">{t('library.columns.size')}</TableHead>
                  <TableHead className="hidden md:table-cell w-28">{t('library.columns.dimensions')}</TableHead>
                  <TableHead className="hidden md:table-cell w-40">{t('library.columns.folder')}</TableHead>
                  <TableHead className="hidden lg:table-cell w-28">{t('library.columns.added')}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {files.map((file, index) => (
                  <TableRow key={file.filename} data-state={selected.has(file.filename) ? 'selected' : undefined}
                    className={selected.has(file.filename) ? 'bg-primary/10 hover:bg-primary/10' : undefined}>
                    {canEdit && (
                      <TableCell className="py-2">
                        <Checkbox checked={selected.has(file.filename)} onCheckedChange={() => togglePick(index, false)}
                          aria-label={t('library.selectFile', { name: file.originalName || file.filename })} />
                      </TableCell>
                    )}
                    <TableCell className="py-2">
                      <a href={file.url} target="_blank" rel="noopener noreferrer"
                        className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-md border bg-muted/40">
                        {isImage(file.filename) ? (
                          <RetryImage src={transformUrl(file.filename, { w: 96, h: 96, fit: 'cover', focalX: file.focalX, focalY: file.focalY })}
                            fallbackSrc={file.webpUrl || file.url}
                            alt="" loading="lazy" className="h-full w-full object-cover" />
                        ) : <File className="h-4 w-4 text-muted-foreground" />}
                      </a>
                    </TableCell>
                    <TableCell className="max-w-0">
                      <p className="truncate font-medium" title={file.originalName || file.filename}>{file.originalName || file.filename}</p>
                      <span className="flex items-center gap-1.5">
                        {file.webpUrl && <span className="text-[10px] font-semibold text-blue-500">WebP</span>}
                        {(cloud || file.storage === 'other') && (
                          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <StorageIcon at={file.storage} className="h-3 w-3" />
                            {file.storage === 'other' ? t('storage.where.other') : place(file.storage === 'cloud' ? cloud : 'local')}
                          </span>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatSize(file.size)}</TableCell>
                    <TableCell className="hidden md:table-cell text-muted-foreground">
                      {file.width && file.height ? `${file.width}×${file.height}` : '—'}
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-muted-foreground">
                      <span className="block truncate">
                        {file.folderId ? folders.find((f) => f.id === file.folderId)?.name ?? t('folders.folder') : t('folders.unfiled')}
                      </span>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-muted-foreground">
                      {new Date(file.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">{fileMenu(file)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center">
              <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore} data-testid="media-load-more">
                {loadingMore && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                {t('library.loadMore', { count: Math.min(PAGE_SIZE, total - files.length) })}
              </Button>
            </div>
          )}
        </>
      )}

      {/* ── New Folder Dialog ─────────────────────────────────────────────────── */}
      <Dialog open={showNewFolder} onOpenChange={(open) => { setShowNewFolder(open); if (!open) setMoveAfterCreate(null); }}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCreateFolder}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                <FolderPlus className="h-4 w-4 text-indigo-400" />
                {t('newFolderDialog.title')}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t('newFolderDialog.description', { name: crumbs[crumbs.length - 1].label })}
                {moveAfterCreate?.length ? ` ${t('newFolderDialog.moveDescription', { count: moveAfterCreate.length })}` : ''}
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Label htmlFor="new-folder-input" className="text-xs font-medium mb-1.5 block">
                {t('renameDialog.label')}
              </Label>
              <Input
                id="new-folder-input"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t('folders.namePlaceholder')}
                className="h-9 text-sm"
              />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewFolder(false)}>
                {tc('cancel')}
              </Button>
              <Button type="submit" size="sm" disabled={creatingFolder || !newFolderName.trim()}>
                {creatingFolder && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                {moveAfterCreate?.length ? t('newFolderDialog.createAndMove') : t('newFolderDialog.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmBulkDelete} onOpenChange={(open) => !open && !bulkBusy && setConfirmBulkDelete(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('library.bulkDeleteTitle', { count: selectedFiles.length })}</AlertDialogTitle>
            <AlertDialogDescription>{t('library.bulkDeleteDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkBusy}>{tc('cancel')}</AlertDialogCancel>
            <Button variant="destructive" disabled={bulkBusy} onClick={handleBulkDelete} data-testid="media-bulk-delete-confirm">
              {bulkBusy && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              {t('library.deleteSelected', { count: selectedFiles.length })}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Delete File / Folder ─────────────────────────────────────────────── */}
      <AlertDialog open={deletingFile !== null} onOpenChange={(open) => !open && setDeletingFile(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('library.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingFile && t.rich('library.deleteConfirmDescription', {
                name: deletingFile.originalName || deletingFile.filename,
                strong: (chunks) => <span className="font-medium">{chunks}</span>,
              })}{deletingFile?.webpUrl && ` ${t('library.deleteConfirmWebp')}`}
              {deletingFile && <MediaUsageWarning filename={deletingFile.filename} />}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (deletingFile) handleDelete(deletingFile.filename); setDeletingFile(null); }}>
              {tc('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deletingFolder !== null} onOpenChange={(open) => !open && setDeletingFolder(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('folders.deleteConfirmTitle', { name: deletingFolder?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('folders.deleteConfirmDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (deletingFolder) handleDeleteFolder(deletingFolder.id); setDeletingFolder(null); }}>
              {tc('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
            <Select value={targetFolderId} onValueChange={(val) => setTargetFolderId(val ?? '')}>
              <SelectTrigger className="w-full h-9 text-xs">
                <SelectValue placeholder={t('moveDialog.selectFolder')} />
              </SelectTrigger>
              <SelectContent>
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
            <Button type="button" size="sm" onClick={handleMoveFile} disabled={movingLoading || !targetFolderId}>
              {movingLoading && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              {t('moveDialog.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ── A file's side panel, and moving files between storages ───────────── */}
      <MediaDetailsSheet
        file={detailsName ? files.find((f) => f.filename === detailsName) ?? null : null}
        onClose={() => setDetailsName(null)}
        canEdit={canEdit}
        cloud={cloud}
        moving={storageMoving}
        folders={folders.map((f) => ({ id: f.id, label: folderPath(f.id) })).sort((a, b) => a.label.localeCompare(b.label))}
        onMove={(file, to) => askStorageMove([file as MediaFile], to)}
        onSaved={() => fetchFiles(activeFolderId)}
      />
      <StorageMoveDialog
        open={!!storageMove}
        onOpenChange={(open) => { if (!open) setStorageMove(null); }}
        count={storageMove?.filenames.length ?? 0}
        to={storageMove?.to ?? 'local'}
        cloud={cloud}
        canRemoveOld={storageMove?.canRemoveOld}
        onConfirm={confirmStorageMove}
      />
    </div>
  );
}
