'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildBoard, BOARD_ROWS, type BoardMode, type BoardRow } from '@/lib/board';
import { findGroupByStation, groupStations, loadStations, loadTimetable, type StationGroup, type Train } from '@/lib/data';
import { useLiveTrains } from '@/lib/live';
import { dirFor, translate } from '@/lib/i18n';
import { LiveBadge } from '@/components/shared/LiveBadge';
import { StationPicker } from '@/components/shared/StationPicker';
import { useLang } from '@/lib/i18n/context';
import styles from './board.module.css';

const CLOCK_TICK_MS = 30_000;

/** Next departures or arrivals for one station, in Tunis time. */
export function BoardView() {
  const { lang } = useLang();
  const t = (key: string) => translate(lang, key);
  const live = useLiveTrains();

  const [groups, setGroups] = useState<StationGroup[] | null>(null);
  const [trains, setTrains] = useState<Train[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [mode, setMode] = useState<BoardMode>('departures');
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadStations(), loadTimetable()])
      .then(([stations, timetable]) => {
        if (cancelled) return;
        setGroups(groupStations(stations));
        setTrains(timetable);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The clock is set after mount (no server/client mismatch) and refreshed every 30 s.
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, CLOCK_TICK_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);

  const group = useMemo(() => groups?.find((g) => g.id === groupId) ?? null, [groups, groupId]);

  const rows: BoardRow[] = useMemo(() => {
    if (!group || !trains || !now) return [];
    return buildBoard({ trains, group, mode, now, live: live.trains, fresh: live.fresh, limit: BOARD_ROWS });
  }, [group, trains, now, mode, live.trains, live.fresh]);

  const trainNotes = useMemo(() => new Map((trains ?? []).map((tr) => [tr.id, tr.dayNote])), [trains]);

  /** Arabic city name when one exists, otherwise the French station name. */
  const stationLabel = (name: string) => {
    const g = groups ? findGroupByStation(groups, name) : undefined;
    return lang === 'ar' && g?.cityAr ? g.cityAr : name;
  };

  const delayText = (minutes: number) =>
    minutes === 0 ? t('board.onTime') : t('board.delay').replace('{n}', String(minutes));

  const ready = group !== null && trains !== null && now !== null;

  return (
    <main className={styles.page} dir={dirFor(lang)}>
      <h1 className={styles.title}>{t('board.title')}</h1>

      <StationPicker label={t('board.station')} value={groupId} onChange={setGroupId} lang={lang} nearbyFirst />

      <div role="group" aria-label={t('board.mode.label')} className={styles.modes}>
        <button
          type="button"
          aria-pressed={mode === 'departures'}
          className={styles.mode}
          onClick={() => setMode('departures')}
        >
          {t('board.departures')}
        </button>
        <button
          type="button"
          aria-pressed={mode === 'arrivals'}
          className={styles.mode}
          onClick={() => setMode('arrivals')}
        >
          {t('board.arrivals')}
        </button>
      </div>

      {loadError && (
        <p role="alert" className={styles.note}>
          {t('board.loadError')}
        </p>
      )}
      {!group && !loadError && <p className={styles.note}>{t('board.pickStation')}</p>}
      {group && !ready && !loadError && <p className={styles.note}>{t('board.loading')}</p>}

      {ready && rows.length === 0 && (
        <p role="status" className={styles.note}>
          {t('board.empty.today')}
        </p>
      )}

      {ready && rows.length > 0 && (
        <ol className={styles.rows}>
          {rows.map((row) => (
            <li key={`${row.trainId}-${row.time}`} className={styles.row}>
              <time className={styles.time} dateTime={row.time}>
                {row.time}
              </time>
              <div className={styles.main}>
                <span className={styles.number}>{row.number}</span>
                <span className={styles.station}>
                  {mode === 'departures' ? t('board.to') : t('board.from')} {stationLabel(row.station)}
                </span>
                {row.days === 'uncertain' && (
                  <span className={styles.small}>
                    {t('board.uncertainDays')}
                    {trainNotes.get(row.trainId) ? ` ${trainNotes.get(row.trainId)}` : ''}
                  </span>
                )}
              </div>
              <div className={styles.status}>
                <LiveBadge state={row.live ? 'live' : 'timetable'} lang={lang} />
                {row.delayMin !== null && <span className={styles.small}>{delayText(row.delayMin)}</span>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
