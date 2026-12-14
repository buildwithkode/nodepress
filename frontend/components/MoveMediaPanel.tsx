'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import { toast } from 'sonner';
import { AlertTriangle, Cloud, Globe, HardDrive, Loader2, RotateCcw } from 'lucide-react';
import api from '@/lib/axios';
import { apiErrorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { StorageMoveDialog, useStoragePlace } from '@/components/StorageMoveDialog';
import type { CloudDriver, MoveRun, MoveTarget, StorageLocation } from '@/lib/media-storage';
import { formatSize } from '@/lib/media-display';

/** GET /api/server-settings/storage/move */
interface MoveStatus {
  uploadsTo: MoveTarget;
  cloud: CloudDriver | null;
  total: number;
  counts: Record<StorageLocation, number>;
  bytes: Record<StorageLocation, number>;
  sources: { origin: string; count: number }[];
  run: MoveRun | null;
}

const SHOWN_FAILURES = 8;


/**
 * Settings → Email & storage: "Existing files". How many files are on this
 * server, in the cloud storage and on other hosts, and a move of the whole
 * library to either storage (copy, update links, optionally delete the old
 * copies). Single files and selections move from the media library. Polls while
 * a move runs.
 */
export function MoveMediaPanel({ restartRequired, canEdit }: { restartRequired: boolean; canEdit: boolean }) {
  const t = useTranslations('settings');
  const format = useFormatter();
  const place = useStoragePlace();
  const [status, setStatus] = useState<MoveStatus | null>(null);
  const [confirm, setConfirm] = useState<MoveTarget | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(() => {
    api.get<MoveStatus>('/server-settings/storage/move').then((r) => setStatus(r.data)).catch(() => setStatus(null));
  }, []);
  useEffect(load, [load]);

  const running = status?.run?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, [running, load]);

  const start = async (to: MoveTarget, removeOld: boolean) => {
    setConfirm(null);
    setStarting(true);
    try {
      await api.post('/server-settings/storage/move', { to, removeOld });
      toast.success(t('server.storage.move.started'));
    } catch (err) {
      toast.error(apiErrorMessage(err, t('server.storage.move.startFailed')));
    } finally {
      setStarting(false);
      load();
    }
  };

  if (!status) return null;
  const { counts, bytes, cloud, run } = status;
  const placeOf = (at: StorageLocation) => (at === 'other' ? t('server.storage.move.otherHosts') : place(at === 'cloud' ? cloud : 'local'));
  const notAt = (to: MoveTarget) => status.total - counts[to];
  const rows: { at: StorageLocation; Icon: typeof Cloud }[] = [
    { at: 'local', Icon: HardDrive },
    ...(cloud ? [{ at: 'cloud' as const, Icon: Cloud }] : []),
    ...(counts.other ? [{ at: 'other' as const, Icon: Globe }] : []),
  ];
  const targets: MoveTarget[] = cloud ? ['local', 'cloud'] : ['local'];

  return (
    <div className="space-y-3 border-t pt-4" data-testid="move-media">
      <div>
        <h4 className="text-sm font-medium">{t('server.storage.move.title')}</h4>
        <p className="mt-1 text-xs text-muted-foreground">{t('server.storage.move.intro')}</p>
      </div>

      {status.total === 0 ? (
        <p className="text-sm text-muted-foreground">{t('server.storage.move.none')}</p>
      ) : (
        <ul className="space-y-1.5 text-sm" data-testid="move-media-counts">
          {rows.map(({ at, Icon }) => (
            <li key={at} className="flex items-center gap-2">
              <Icon className={at === 'cloud' ? 'h-4 w-4 text-sky-500' : at === 'other' ? 'h-4 w-4 text-amber-500' : 'h-4 w-4 text-muted-foreground'} />
              <span className="min-w-0 flex-1 truncate first-letter:uppercase">{placeOf(at)}</span>
              <span className="tabular-nums text-muted-foreground">
                {t('server.storage.move.files', { count: counts[at] })} · {formatSize(bytes[at])}
              </span>
            </li>
          ))}
          {status.sources.length > 0 && (
            <li className="pl-6 font-mono text-xs text-muted-foreground">
              {status.sources.slice(0, 5).map((s) => `${s.origin} (${s.count})`).join(' · ')}
            </li>
          )}
        </ul>
      )}

      {running && run && (
        <div className="space-y-1.5" data-testid="move-media-progress">
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('server.storage.move.running', { done: run.moved + run.failed, total: run.total, where: place(run.target === 'cloud' ? cloud : 'local') })}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-all" style={{ width: `${Math.round(((run.moved + run.failed) / Math.max(1, run.total)) * 100)}%` }} />
          </div>
        </div>
      )}

      {!running && run?.status === 'failed' && (
        <p className="flex items-start gap-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {t('server.storage.move.failedRun', { error: run.error ?? '' })}
        </p>
      )}

      {!running && run && run.failed > 0 && (
        <div className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid="move-media-failures">
          <p className="text-destructive">{t('server.storage.move.failedSome', { count: run.failed })}</p>
          <ul className="space-y-0.5 font-mono text-xs text-muted-foreground">
            {run.failures.slice(0, SHOWN_FAILURES).map((f) => (
              <li key={f.filename} className="break-all">{f.filename} — {f.error}</li>
            ))}
          </ul>
          {run.failed > SHOWN_FAILURES && (
            <p className="text-xs text-muted-foreground">{t('server.storage.move.moreFailures', { count: run.failed - SHOWN_FAILURES })}</p>
          )}
        </div>
      )}

      {restartRequired && (
        <p className="text-xs text-amber-600 dark:text-amber-400">{t('server.storage.move.restartFirst')}</p>
      )}

      {canEdit && !running && status.total > 0 && (
        <div className="flex flex-wrap gap-2">
          {targets.map((to) => (
            <Button key={to} type="button" variant="outline" disabled={starting || restartRequired || notAt(to) === 0}
              onClick={() => setConfirm(to)} data-testid={`move-media-${to}`}>
              {run?.failed && !run.selection && run.target === to ? <RotateCcw className="mr-1.5 h-4 w-4" /> : to === 'cloud' ? <Cloud className="mr-1.5 h-4 w-4" /> : <HardDrive className="mr-1.5 h-4 w-4" />}
              {t('server.storage.move.button', { count: notAt(to), where: place(to === 'cloud' ? cloud : 'local') })}
            </Button>
          ))}
        </div>
      )}

      {!running && run?.status === 'done' && run.finishedAt && (
        <p className="text-xs text-muted-foreground">
          {t('server.storage.move.lastRun', {
            count: run.moved,
            where: place(run.target === 'cloud' ? cloud : 'local'),
            when: format.dateTime(new Date(run.finishedAt), { dateStyle: 'medium', timeStyle: 'short' }),
          })}
          {run.removeOld && run.removed > 0 ? ` ${t('server.storage.move.lastRunRemoved', { count: run.removed })}` : ''}
        </p>
      )}

      <StorageMoveDialog
        open={!!confirm}
        onOpenChange={(open) => { if (!open) setConfirm(null); }}
        count={confirm ? notAt(confirm) : 0}
        to={confirm ?? 'local'}
        cloud={cloud}
        canRemoveOld={!!confirm && notAt(confirm) > counts.other}
        onConfirm={(removeOld) => confirm && start(confirm, removeOld)}
      />
    </div>
  );
}
