/** Reads a size setting in MB; anything missing, zero or not a number gives the default. */
function mbSetting(name: string, fallbackMb: number): number {
  const n = Number(process.env[name]);
  return Math.round((Number.isFinite(n) && n > 0 ? n : fallbackMb) * 1024 * 1024);
}

/** Largest media file accepted, by upload or WordPress import (MEDIA_MAX_MB, default 250). */
export function maxUploadBytes(): number {
  return mbSetting('MEDIA_MAX_MB', 250);
}

/**
 * Largest file a website visitor may attach to a form (FORM_FILE_MAX_MB, default 100).
 * Separate from MEDIA_MAX_MB: form files come from anyone, media only from signed-in staff.
 */
export function formFileMaxBytes(): number {
  return mbSetting('FORM_FILE_MAX_MB', 100);
}

/** Largest WordPress export (.xml) the importer accepts (WP_IMPORT_MAX_MB, default 250). */
export function wpImportMaxBytes(): number {
  return mbSetting('WP_IMPORT_MAX_MB', 250);
}
