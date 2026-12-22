'use client';

import { useEffect, useRef, useState } from 'react';

/** Waits before each new try, in ms. */
const RETRY_DELAYS = [1500, 4000, 10000];

type Props = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  /** Usually a /transform preview. */
  src: string;
  /** Shown when every try failed, e.g. the original file. */
  fallbackSrc?: string;
};

/**
 * An <img> for on-the-fly previews. The server makes only a few previews at a
 * time and answers "busy" (503) past a queue, which happens when a page shows
 * hundreds of images it has never made before (a new server, an import). A
 * plain <img> then stays broken; this one tries again a few times, a little
 * later each time, and finally shows `fallbackSrc`.
 */
export function RetryImage({ src, fallbackSrc, onError, ...rest }: Props) {
  const [attempt, setAttempt] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A new image starts again from the first try.
  useEffect(() => {
    setAttempt(0);
    return () => clearTimeout(timer.current);
  }, [src]);

  const triesLeft = attempt < RETRY_DELAYS.length;
  const current =
    attempt === 0 ? src
    : triesLeft ? `${src}${src.includes('?') ? '&' : '?'}retry=${attempt}`
    : (fallbackSrc ?? src);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      src={current}
      onError={(e) => {
        onError?.(e);
        if (!triesLeft) return; // the fallback failed too: nothing more to try
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setAttempt((a) => a + 1), RETRY_DELAYS[attempt]);
      }}
    />
  );
}
