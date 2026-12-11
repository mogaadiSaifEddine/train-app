'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { displayName, groupStations, loadStations, loadTimetable, type Station, type Train } from '@/lib/data';
import { ALERT_LEAD_MIN, buildCrossingAlerts, fillTemplate, newAlerts, nearestGroupId, type CrossingAlert } from '@/lib/alert';
import { BEEP_COUNT, BEEP_GAP_S, BEEP_ON_S, TONE_HZ, TONE_MAX_MS, VIBRATE_PATTERN } from '@/lib/alert/sound';
import { useLiveTrains } from '@/lib/live';
import './alert.css';
import { dirFor, translate } from '@/lib/i18n';
import { useLang } from '@/lib/i18n/context';
import { StationPicker } from '@/components/shared/StationPicker';

/** How often the screen re-evaluates the lead window. */
const CLOCK_TICK_MS = 5000;

type Tone = { osc: OscillatorNode; timer: ReturnType<typeof setTimeout> };
type WakeLockHandle = { release: () => Promise<void> };

/**
 * Crossing-alert screen. The sound is created only inside the Start tap, so nothing
 * audible happens before the user asks for it. Silence stops the current tone and
 * keeps watching; later trains still sound.
 */
export function AlertScreen() {
  const { lang } = useLang();
  const t = useCallback((key: string, vars?: Record<string, string | number>) => fillTemplate(translate(lang, key), vars ?? {}), [lang]);

  const [stations, setStations] = useState<Station[]>([]);
  const [trains, setTrains] = useState<Train[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [watchedId, setWatchedId] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const [nearestState, setNearestState] = useState<'idle' | 'locating' | 'done' | 'denied'>('idle');
  const [now, setNow] = useState<Date>(() => new Date());
  const live = useLiveTrains();

  const audioCtxRef = useRef<AudioContext | null>(null);
  const toneRef = useRef<Tone | null>(null);
  const wakeRef = useRef<WakeLockHandle | null>(null);
  const announcedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadStations(), loadTimetable()])
      .then(([st, tt]) => {
        if (cancelled) return;
        setStations(st);
        setTrains(tt);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);

  const groups = useMemo(() => groupStations(stations), [stations]);
  const group = useMemo(() => groups.find((g) => g.id === watchedId) ?? null, [groups, watchedId]);
  const watchedNames = useMemo(() => (group ? group.variants.map((v) => v.name) : []), [group]);

  const alerts: CrossingAlert[] = useMemo(
    () => (watching ? buildCrossingAlerts({ trains, watchedNames, live: live.trains, fresh: live.fresh, now }) : []),
    [watching, trains, watchedNames, live.trains, live.fresh, now],
  );

  const stopTone = useCallback(() => {
    const tone = toneRef.current;
    if (!tone) return;
    clearTimeout(tone.timer);
    try {
      tone.osc.stop();
      tone.osc.disconnect();
    } catch {
      // Already stopped by the scheduler.
    }
    toneRef.current = null;
  }, []);

  const playTone = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    stopTone();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = TONE_HZ;
    const start = ctx.currentTime + 0.05;
    const step = BEEP_ON_S + BEEP_GAP_S;
    gain.gain.setValueAtTime(0, start);
    for (let i = 0; i < BEEP_COUNT; i++) {
      const on = start + i * step;
      gain.gain.setValueAtTime(0.4, on);
      gain.gain.setValueAtTime(0, on + BEEP_ON_S);
    }
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + BEEP_COUNT * step);
    toneRef.current = { osc, timer: setTimeout(stopTone, TONE_MAX_MS) };
  }, [stopTone]);

  // Announce each alert once. Sound and vibration fire only for alerts not seen before.
  useEffect(() => {
    if (!watching) return;
    const toAnnounce = newAlerts(alerts, announcedRef.current);
    if (toAnnounce.length === 0) return;
    for (const a of toAnnounce) announcedRef.current.add(a.key);
    playTone();
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(VIBRATE_PATTERN);
      } catch {
        // Some browsers refuse vibration outside a gesture. The sound still plays.
      }
    }
  }, [alerts, watching, playTone]);

  const requestWakeLock = useCallback(async () => {
    try {
      if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
      const lock = await navigator.wakeLock.request('screen');
      wakeRef.current = lock;
    } catch {
      // Wake Lock is optional. The foreground notice covers the case where it is refused.
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    const lock = wakeRef.current;
    wakeRef.current = null;
    lock?.release().catch(() => undefined);
  }, []);

  // The browser drops the wake lock when the page is hidden. Ask again when it comes back.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible' && watching) void requestWakeLock();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [watching, requestWakeLock]);

  useEffect(() => {
    return () => {
      stopTone();
      releaseWakeLock();
      void audioCtxRef.current?.close().catch(() => undefined);
    };
  }, [stopTone, releaseWakeLock]);

  function start() {
    if (!group || watching) return;
    // The AudioContext is created here, inside the tap. Nothing is constructed before this point.
    const Ctor = typeof window !== 'undefined' ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext : undefined;
    if (Ctor && !audioCtxRef.current) audioCtxRef.current = new Ctor();
    void audioCtxRef.current?.resume().catch(() => undefined);
    announcedRef.current = new Set();
    setNow(new Date());
    setWatching(true);
    void requestWakeLock();
  }

  function stop() {
    stopTone();
    releaseWakeLock();
    announcedRef.current = new Set();
    setWatching(false);
  }

  /** Picks the station group nearest to the GPS fix. Only runs on tap, never on page load. */
  function pickNearest() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setNearestState('denied');
      return;
    }
    setNearestState('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const id = nearestGroupId(groups, pos.coords.latitude, pos.coords.longitude);
        if (!id) {
          setNearestState('denied');
          return;
        }
        pickStation(id);
        setNearestState('done');
      },
      () => setNearestState('denied'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function pickStation(id: string | null) {
    setWatchedId(id);
    // A new station starts a fresh announcement history.
    announcedRef.current = new Set();
    setNow(new Date());
  }

  const alertText = (a: CrossingAlert) => {
    const base = fillTemplate(translate(lang, 'alert.message'), {
      number: a.trainNumber,
      minutes: a.minutesUntil,
      station: displayName(a.station, lang),
      time: a.predictedClock,
    });
    return a.mode === 'schedule' ? `${base} — ${t('alert.scheduleOnly')}` : base;
  };

  return (
    <main className="alert-page" dir={dirFor(lang)}>
      <h1 className="alert-title">{t('alert.title')}</h1>

      <p role="status" className={`alert-status${watching ? ' alert-status--on' : ''}`}>
        {watching ? t('alert.status.watching') : t('alert.status.idle')}
      </p>
      <p className="alert-note">{t('alert.foreground')}</p>

      <StationPicker label={t('alert.station.label')} value={watchedId} onChange={pickStation} lang={lang} nearbyFirst={false} />

      <button type="button" className="alert-nearest" onClick={pickNearest} disabled={nearestState === 'locating' || watching}>
        {nearestState === 'locating' ? t('alert.nearest.locating') : t('alert.nearest.button')}
      </button>
      {nearestState === 'done' && group && (
        <p role="status" className="alert-note">
          {fillTemplate(t('alert.nearest.selected'), { station: displayName(group.city, lang) })}
        </p>
      )}
      {nearestState === 'denied' && <p role="status" className="alert-note alert-note--error">{t('alert.nearest.denied')}</p>}

      {!group && <p className="alert-note">{t('alert.station.none')}</p>}

      <button type="button" className="alert-main" onClick={watching ? stop : start} disabled={!watching && !group}>
        {watching ? t('alert.stop') : t('alert.start')}
      </button>

      <button type="button" className="alert-silence" onClick={stopTone} disabled={!watching}>
        {t('alert.silence')}
      </button>

      <section className="alert-list" aria-live="assertive" aria-label={t('alert.title')}>
        {watching && alerts.map((a) => (
          <p key={a.key} className="alert-item">
            {alertText(a)}
          </p>
        ))}
        {watching && alerts.length === 0 && (
          <p className="alert-note">{t('alert.none', { minutes: ALERT_LEAD_MIN })}</p>
        )}
        {watching && !live.fresh && <p className="alert-note">{t('alert.liveUnavailable')}</p>}
        {loadError && <p className="alert-note alert-note--error">{t('alert.loadError')}</p>}
      </section>

      <p className="alert-limits">{t('alert.limits')}</p>
    </main>
  );
}
