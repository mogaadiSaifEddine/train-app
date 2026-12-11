'use client';

import { useEffect, useState } from 'react';
import { loadStations, loadTimetable } from '@/lib/data';
import { useLiveTrains } from '@/lib/live';
import { translate, type Lang } from '@/lib/i18n';
import { useToast } from '@/components/shared/Toast';
import styles from './more.module.css';

const LOCAL_CACHE_PREFIX = 'qitari_';
const DATA_FILES = ['/data/stations.json', '/data/timetable.json', '/data/rail-network.json'] as const;

/** Reads the Content-Length of a data file with HEAD. Null when the server does not send one. */
async function fileBytes(url: string): Promise<number | null> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const length = Number(res.headers.get('content-length'));
    return res.ok && Number.isFinite(length) && length > 0 ? length : null;
  } catch {
    return null;
  }
}

/**
 * Hidden developer panel. Only shows data sizes and counts, live status and a cache reset.
 * It mounts the live hook, so live polling starts only when this panel is open.
 */
export function DebugMenu({ lang, onClose }: { lang: Lang; onClose: () => void }) {
  const t = (key: string) => translate(lang, key);
  const toast = useToast();
  const live = useLiveTrains();

  const [stationCount, setStationCount] = useState<number | null>(null);
  const [trainCount, setTrainCount] = useState<number | null>(null);
  const [sizes, setSizes] = useState<Record<string, number | null>>({});

  useEffect(() => {
    let cancelled = false;
    loadStations()
      .then((s) => !cancelled && setStationCount(s.length))
      .catch(() => undefined);
    loadTimetable()
      .then((tr) => !cancelled && setTrainCount(tr.length))
      .catch(() => undefined);
    Promise.all(DATA_FILES.map((url) => fileBytes(url))).then((values) => {
      if (cancelled) return;
      const next: Record<string, number | null> = {};
      DATA_FILES.forEach((url, i) => (next[url] = values[i]));
      setSizes(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function clearCaches() {
    let removed = 0;
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(LOCAL_CACHE_PREFIX)) keys.push(key);
      }
      for (const key of keys) {
        localStorage.removeItem(key);
        removed++;
      }
    } catch {
      toast.show(t('more.debug.unavailable'), 'error');
      return;
    }
    toast.show(removed > 0 ? t('more.debug.cleared').replace('{n}', String(removed)) : t('more.debug.clearNone'));
  }

  const formatTime = (ms: number) =>
    new Date(ms).toLocaleTimeString(lang === 'ar' ? 'ar-TN' : 'fr-TN', { timeZone: 'Africa/Tunis' });

  return (
    <section className={styles.debug} aria-labelledby="more-debug-title">
      <div className={styles.debugHead}>
        <h2 id="more-debug-title" className={styles.heading}>
          {t('more.debug.title')}
        </h2>
        <button type="button" className={styles.button} onClick={onClose}>
          {t('more.debug.close')}
        </button>
      </div>

      <dl className={styles.debugList}>
        <div className={styles.timeRow}>
          <dt>{t('more.debug.stations')}</dt>
          <dd>{stationCount ?? t('more.debug.unavailable')}</dd>
        </div>
        <div className={styles.timeRow}>
          <dt>{t('more.debug.trains')}</dt>
          <dd>{trainCount ?? t('more.debug.unavailable')}</dd>
        </div>
        {DATA_FILES.map((url) => (
          <div key={url} className={styles.timeRow}>
            <dt>
              {t('more.debug.size')} {url.replace('/data/', '')}
            </dt>
            <dd>
              {sizes[url] ? `${(sizes[url]! / 1024).toFixed(1)} KB` : t('more.debug.unavailable')}
            </dd>
          </div>
        ))}
        <div className={styles.timeRow}>
          <dt>{t('more.debug.liveStatus')}</dt>
          <dd>{live.ok || live.fresh ? t('more.debug.liveOk') : t('more.debug.liveDown')}</dd>
        </div>
        <div className={styles.timeRow}>
          <dt>{t('more.debug.liveLast')}</dt>
          <dd>{live.lastUpdated ? formatTime(live.lastUpdated) : t('more.debug.liveNever')}</dd>
        </div>
        <div className={styles.timeRow}>
          <dt>{t('more.debug.liveCount')}</dt>
          <dd>{live.trains.length}</dd>
        </div>
      </dl>

      <button type="button" className={styles.buttonWide} onClick={clearCaches}>
        {t('more.debug.clear')}
      </button>
    </section>
  );
}
