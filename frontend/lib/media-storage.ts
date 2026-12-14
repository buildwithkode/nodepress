'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import api from './axios';

/** Where a media file is: this server, the cloud storage (Settings → Email & storage), or another host. */
export type StorageLocation = 'local' | 'cloud' | 'other';
export type CloudDriver = 's3' | 'r2' | 'imagekit';
export type MoveTarget = 'local' | 'cloud';

export interface MoveRun {
  status: 'running' | 'done' | 'failed';
  target: MoveTarget;
  total: number;
  moved: number;
  failed: number;
  removed: number;
  removeOld: boolean;
  selection: boolean;
  failures: { filename: string; error: string }[];
  error: string | null;
  startedAt: string;
  finishedAt?: string;
}

export interface StorageInfo {
  uploadsTo: MoveTarget;
  cloud: CloudDriver | null;
  run: MoveRun | null;
}

/**
 * GET /media/storage, polled while a move runs. `onFinished` runs once when a
 * move this page saw running ends, so the caller can reload its files.
 */
export function useMediaStorage(onFinished?: (run: MoveRun) => void) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const wasRunning = useRef(false);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  const refresh = useCallback(async () => {
    try {
      const res = await api.get<StorageInfo>('/media/storage');
      const running = res.data.run?.status === 'running';
      if (wasRunning.current && !running && res.data.run) finished.current?.(res.data.run);
      wasRunning.current = running;
      setInfo(res.data);
    } catch {
      /* the page still works without it */
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const running = info?.run?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const id = setInterval(refresh, 1500);
    return () => clearInterval(id);
  }, [running, refresh]);

  /** Start a move; the returned run is already "running". */
  const start = useCallback(async (filenames: string[], to: MoveTarget, removeOld: boolean) => {
    const res = await api.post<{ run: MoveRun }>('/media/storage/move', { filenames, to, removeOld });
    wasRunning.current = true;
    setInfo((prev) => (prev ? { ...prev, run: res.data.run } : prev));
    return res.data.run;
  }, []);

  return { info, refresh, start, running };
}
