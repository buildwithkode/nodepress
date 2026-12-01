'use client';

import { useEffect, useRef, useState } from 'react';
import { Upload, ImageIcon, Check, Loader2, Crop, X, RefreshCw, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { ImageCropModal } from '@/components/ImageCropModal';
import { useTranslations } from 'use-intl';
import { useUploadLimitMb } from '@/lib/use-upload-limit';
import { uploadMedia } from '@/lib/upload-media';

interface MediaFile {
  filename: string;
  url: string;
  originalName: string;
  mimetype: string;
}

export interface ImageValue {
  url: string;
  alt: string;
}

interface Props {
  value: ImageValue | null;
  onChange: (val: ImageValue | null) => void;
}

/** A link pasted from a CDN (ImageKit and the like) — web addresses only. */
function isWebUrl(value: string) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function MediaPickerModal({ value, onChange }: Props) {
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchFiles = async () => {
    setLoading(true);
    try {
      const res = await api.get('/media?limit=100');
      setFiles(Array.isArray(res.data) ? res.data : (res.data.data ?? []));
    } catch {
      toast.error(t('toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setSelectedUrl(value?.url ?? '');
      setAlt(value?.alt ?? '');
      setTab('browse');
      fetchFiles();
    }
  }, [open]);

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
    if (selectedUrl) onChange({ url: selectedUrl, alt });
    setOpen(false);
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      toast.success(t('toasts.uploaded', { name: file.name }));
      await fetchFiles();
      const targetUrl = uploaded.url || uploaded.webpUrl;
      setSelectedUrl(targetUrl);
      setAlt('');
      setTab('browse');
    } catch (err) {
      toast.error(t('toasts.uploadFailed', { name: file.name }), { description: err instanceof Error ? err.message : undefined });
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <div className="space-y-2">
        {/* Input-style trigger bar matching standard inputs */}
        <div
          onClick={() => setOpen(true)}
          className={cn(
            "group flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm shadow-xs transition-colors cursor-pointer hover:bg-muted/30 focus-within:ring-1 focus-within:ring-ring",
            value?.url ? "border-primary/40 bg-primary/[0.02]" : "text-muted-foreground"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {value?.url ? (
              <img
                src={value.url}
                alt={value.alt || ''}
                className="h-6 w-6 rounded object-cover border border-border/80 shrink-0"
              />
            ) : (
              <ImageIcon className="h-4 w-4 text-muted-foreground shrink-0 group-hover:text-foreground transition-colors" />
            )}
            <span className={cn("truncate text-xs sm:text-sm font-normal", value?.url ? "text-foreground font-medium" : "text-muted-foreground")}>
              {value?.url ? (value.alt ? `${value.alt} (${value.url.split('/').pop()})` : value.url.split('/').pop() || value.url) : t('picker.placeholder')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-2">
            {value?.url && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedUrl(value.url);
                    setAlt(value.alt || '');
                    setCropModalOpen(true);
                  }}
                  className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  title={t('picker.cropZoomTitle')}
                >
                  <Crop className="h-3 w-3 inline mr-1" />
                  {t('picker.crop')}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(null);
                  }}
                  className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                  title={t('picker.removeImage')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-primary font-medium hover:bg-primary/10"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(true);
              }}
            >
              {value?.url ? t('picker.change') : t('picker.browse')}
            </Button>
          </div>
        </div>

        {/* Thumbnail Preview Card when image is selected */}
        {value?.url && (
          <div className="relative inline-flex max-w-full items-center gap-3 p-2 rounded-lg border border-border/80 bg-muted/20">
            <img
              src={value.url}
              alt={value.alt || ''}
              className="h-16 w-24 shrink-0 rounded-md border border-border object-cover bg-black/10"
            />
            <div className="min-w-0 text-xs space-y-1">
              <p className="font-medium text-foreground truncate max-w-[240px]">
                {value.url.split('/').pop()}
              </p>
              {value.alt && (
                <p className="text-[11px] text-muted-foreground truncate max-w-[240px]">
                  {t('picker.altPrefix', { alt: value.alt })}
                </p>
              )}
              <div className="flex items-center gap-0.5 pt-0.5" data-testid="media-picker-actions">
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('picker.title')}</DialogTitle>
          </DialogHeader>

          <Tabs value={tab} onValueChange={changeTab}>
            <TabsList>
              <TabsTrigger value="browse">{t('picker.browse')}</TabsTrigger>
              <TabsTrigger value="upload">{t('picker.upload')}</TabsTrigger>
              <TabsTrigger value="link">{t('picker.link')}</TabsTrigger>
            </TabsList>

            <TabsContent value="browse">
              {loading ? (
                <div className="grid grid-cols-4 gap-3 mt-3">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="aspect-square rounded-md bg-muted animate-pulse" />
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">
                  {t('picker.empty')}
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-4 gap-3 max-h-64 overflow-y-auto pr-1">
                  {files.map((file) => {
                    const isImg = file.mimetype?.startsWith('image/');
                    const isSelected = selectedUrl === file.url;
                    return (
                      <button
                        key={file.filename}
                        type="button"
                        onClick={() => setSelectedUrl(file.url)}
                        className={cn(
                          'relative aspect-square rounded-md border-2 overflow-hidden bg-muted transition-all',
                          isSelected
                            ? 'border-primary ring-2 ring-primary/30'
                            : 'border-transparent hover:border-muted-foreground/30',
                        )}
                      >
                        {isImg ? (
                          <img
                            src={file.url}
                            alt={file.originalName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground font-mono">
                            {file.filename.split('.').pop()?.toUpperCase()}
                          </div>
                        )}
                        {isSelected && (
                          <div className="absolute top-1 right-1 bg-primary rounded-full p-0.5">
                            <Check className="h-3 w-3 text-primary-foreground" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

            </TabsContent>

            <TabsContent value="upload">
              <div
                className={cn(
                  'mt-3 flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-12 cursor-pointer transition-colors',
                  dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-muted-foreground/50',
                  uploading && 'pointer-events-none opacity-60',
                )}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files[0];
                  if (file) uploadFile(file);
                }}
              >
                {uploading ? (
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-muted-foreground mb-3" />
                    <p className="text-sm font-medium">{t('picker.dropPrompt')}</p>
                    <p className="text-xs text-muted-foreground mt-1">{t('upload.limits', { formats: 'JPG, PNG, GIF, WebP, SVG', size: `${uploadMb} MB` })}</p>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadFile(file);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              />
            </TabsContent>

            <TabsContent value="link">
              <div className="mt-3 space-y-1.5">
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

            {/* Alt text input — shown once an image is selected */}
            {selectedUrl && tab !== 'upload' && (
              <div className="mt-4 space-y-1.5">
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
              <Button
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
              </Button>
              <Button type="button" onClick={confirm} disabled={!selectedUrl}>
                {t('picker.useImage')}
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
