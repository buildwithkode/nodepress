import type { CSSProperties } from 'react';

/** A file size for people: 512 B, 3.4 KB, 1.2 MB, 1.05 GB. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * Mid-grey checkerboard behind image previews, the same in light and dark mode,
 * so transparent images show and both black and white icons stay visible.
 */
export const CHECKERBOARD: CSSProperties = {
  backgroundColor: '#c9cdd3',
  backgroundImage: 'repeating-conic-gradient(#a4a9b1 0% 25%, transparent 0% 50%)',
  backgroundSize: '16px 16px',
};
