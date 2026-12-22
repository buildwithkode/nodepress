import { formFileMaxBytes, maxUploadBytes, wpImportMaxBytes } from './upload-limits';
import { siteImportMaxMb } from '../site-transfer/site-import-body';

const MB = 1024 * 1024;
const NAMES = ['MEDIA_MAX_MB', 'FORM_FILE_MAX_MB', 'WP_IMPORT_MAX_MB', 'SITE_IMPORT_MAX_MB'];

describe('upload and import size limits', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => NAMES.forEach((n) => { saved[n] = process.env[n]; delete process.env[n]; }));
  afterEach(() => NAMES.forEach((n) => { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n]; }));

  it('defaults: 250 MB for media and imports, 100 MB for form files', () => {
    expect(maxUploadBytes()).toBe(250 * MB);
    expect(wpImportMaxBytes()).toBe(250 * MB);
    expect(siteImportMaxMb()).toBe(250);
    expect(formFileMaxBytes()).toBe(100 * MB);
  });

  it('follows each setting on its own', () => {
    process.env.MEDIA_MAX_MB = '500';
    process.env.FORM_FILE_MAX_MB = '20';
    expect(maxUploadBytes()).toBe(500 * MB);
    expect(formFileMaxBytes()).toBe(20 * MB); // raising media leaves form files alone
    expect(wpImportMaxBytes()).toBe(250 * MB);
  });

  it('ignores a value that is not a positive number', () => {
    process.env.MEDIA_MAX_MB = 'lots';
    process.env.FORM_FILE_MAX_MB = '0';
    expect(maxUploadBytes()).toBe(250 * MB);
    expect(formFileMaxBytes()).toBe(100 * MB);
  });
});
