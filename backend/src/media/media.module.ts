import { Logger, Module } from '@nestjs/common';
import { mkdirSync } from 'fs';
import { join } from 'path';
import { PrismaModule } from '../prisma/prisma.module';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { ImageTransformService } from './image-transform.service';
import { RealtimeModule } from '../realtime/realtime.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { STORAGE_ADAPTER } from './adapters/storage.adapter';
import { LocalStorageAdapter } from './adapters/local.adapter';
import { adapterFromEnv, adapterFromSaved, isStorageDriver } from './adapters/storage-config';
import { PrismaService } from '../prisma/prisma.service';
import { setActiveStorage, UploadsTo } from './storage-state';
import { MEDIA_STORAGES, MediaStorages } from './media-storages';
import { MediaMoveService } from './media-move.service';
import { MediaMoveController, MediaStorageController } from './media-move.controller';

/**
 * Chosen once at boot. Cloud storage: STORAGE_DRIVER when set, else the storage
 * saved in the admin (Settings → Email & storage), else none. New uploads go to
 * the cloud unless STORAGE_UPLOADS_TO / the saved `uploadsTo` say "local"; the
 * server's own disk is always available, so files can be moved either way.
 * Changing the saved setting takes effect after a restart. See adapters/storage-config.ts.
 */
export { activeStorageDriver, activeCloudDriver } from './storage-state';

const mediaStoragesProvider = {
  provide: MEDIA_STORAGES,
  inject: [PrismaService],
  useFactory: async (prisma: PrismaService): Promise<MediaStorages> => {
    // Multer stages every upload in uploads/ before the adapter stores it (even
    // for remote storage), and the health check reports this directory. Create it
    // at boot so a fresh install isn't "unhealthy" until the first upload.
    mkdirSync(join(process.cwd(), 'uploads'), { recursive: true });
    const logger = new Logger('MediaModule');
    const local = new LocalStorageAdapter();
    let cloud: MediaStorages['cloud'] = null;
    let uploadsTo: UploadsTo = 'cloud';
    const driver = process.env.STORAGE_DRIVER;
    if (isStorageDriver(driver) && driver !== 'local') {
      cloud = { driver, adapter: adapterFromEnv(driver) };
      uploadsTo = process.env.STORAGE_UPLOADS_TO === 'local' ? 'local' : 'cloud';
    } else if (!driver) {
      const saved = await prisma.setting.findUnique({ where: { id: 1 }, select: { storage: true } }).catch(() => null);
      const chosen = adapterFromSaved(saved?.storage);
      if (chosen) {
        cloud = chosen;
        uploadsTo = (saved?.storage as any)?.uploadsTo === 'local' ? 'local' : 'cloud';
        logger.log(`Storage: ${chosen.driver} (saved in Settings → Email & storage), new uploads to ${uploadsTo === 'local' ? 'this server' : chosen.driver}`);
      } else {
        const savedDriver = (saved?.storage as any)?.driver;
        if (savedDriver && savedDriver !== 'local') {
          logger.error(`Saved ${savedDriver} storage settings are incomplete or can't be read (was SETTINGS_SECRET/JWT_SECRET changed?) — using local disk`);
        }
      }
    }
    if (process.env.NODE_ENV === 'production' && (!cloud || uploadsTo === 'local')) {
      logger.warn(
        'New uploads go to local disk in production — they live on this container\'s disk. ' +
        'They are lost on redeploy without a persistent volume, and are invisible to other ' +
        'replicas when scaling horizontally. Set up S3, Cloudflare R2 or ImageKit in Settings → Email & storage or with STORAGE_DRIVER.',
      );
    }
    setActiveStorage(cloud?.driver ?? null, uploadsTo);
    return { local, cloud, uploadsTo: cloud ? uploadsTo : 'local' };
  },
};

/** The storage new uploads go to. */
const storageAdapterProvider = {
  provide: STORAGE_ADAPTER,
  inject: [MEDIA_STORAGES],
  useFactory: (storages: MediaStorages) =>
    storages.uploadsTo === 'cloud' && storages.cloud ? storages.cloud.adapter : storages.local,
};

@Module({
  imports: [PrismaModule, RealtimeModule, PermissionsModule],
  // MediaMoveController first: MediaStorageController's static /media/storage routes must win over :filename.
  controllers: [MediaMoveController, MediaStorageController, MediaController],
  providers: [MediaService, ImageTransformService, MediaMoveService, mediaStoragesProvider, storageAdapterProvider],
  exports: [MediaService, MediaMoveService],
})
export class MediaModule {}
