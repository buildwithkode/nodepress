import { StorageAdapter } from './adapters/storage.adapter';
import type { StorageDriver } from './adapters/storage-config';
import type { UploadsTo } from './storage-state';
import { isOnStorage } from './media-move';

export const MEDIA_STORAGES = 'MEDIA_STORAGES';

/**
 * Every storage this server can put files in: its own disk, always, and the
 * cloud storage set up in Settings → Email & storage (or STORAGE_DRIVER), if
 * any. New uploads go to `uploadsTo`; files can be moved between the two one
 * by one, so a library may live partly on each.
 */
export interface MediaStorages {
  local: StorageAdapter;
  cloud: { driver: StorageDriver; adapter: StorageAdapter } | null;
  uploadsTo: UploadsTo;
}

/** Where a file is: this server, the cloud storage, or somewhere else (an old bucket, another server). */
export type StorageLocation = 'local' | 'cloud' | 'other';

type Located = { filename: string; webpFilename: string | null; url: string; webpUrl: string | null };

export function locate(media: Located, storages: MediaStorages): StorageLocation {
  if (isOnStorage(media, (n) => storages.local.getUrl(n))) return 'local';
  const cloud = storages.cloud;
  if (cloud && isOnStorage(media, (n) => cloud.adapter.getUrl(n))) return 'cloud';
  return 'other';
}

/** The adapter holding a file, or null when it is somewhere this server doesn't manage. */
export function adapterAt(location: StorageLocation, storages: MediaStorages): StorageAdapter | null {
  if (location === 'local') return storages.local;
  if (location === 'cloud') return storages.cloud?.adapter ?? null;
  return null;
}
