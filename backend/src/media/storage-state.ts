import type { StorageDriver } from './adapters/storage-config';

/** Where new uploads go when cloud storage is set up: the cloud, or this server's disk. */
export type UploadsTo = 'cloud' | 'local';

/**
 * The storage this process started with, set once by MediaModule's factory.
 * Kept in its own file so services can read it without importing the module
 * that provides them.
 */
let uploadsDriver: StorageDriver | null = null;
let cloudDriver: StorageDriver | null = null;

export const setActiveStorage = (cloud: StorageDriver | null, uploadsTo: UploadsTo) => {
  cloudDriver = cloud;
  uploadsDriver = cloud && uploadsTo === 'cloud' ? cloud : 'local';
};

/** Where this process stores new uploads (null before MediaModule boots). */
export const activeStorageDriver = () => uploadsDriver;

/** The cloud storage this process started with, also when new uploads stay on this server. */
export const activeCloudDriver = () => cloudDriver;
