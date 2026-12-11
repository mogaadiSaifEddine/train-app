'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { groupStations, loadStations, loadTimetable, type StationGroup, type Train } from '@/lib/data';
import { getLiveDelayForTrain, useLiveTrains } from '@/lib/live';
import { StationPicker } from '@/components/shared/StationPicker';
import { Disclaimer } from '@/components/shell/Disclaimer';
import { useLang } from '@/lib/i18n/context';
import { planTrips, type Trip } from '@/lib/trip';
import { parseSelection, tunisDateTime } from '@/lib/trip/time';
import { TripResults } from './TripResults';
import { WeatherPanel, type WeatherPoint } from './WeatherPanel';

const PAGE_SIZE = 5;
const CLOCK_TICK_MS = 30_000;

function subscribeClock(onChange: () => void) {
  const id = window.setInterval(onChange, CLOCK_TICK_MS);
  return () => window.clearInterval(id);
}

function clockSnapshot(): number {
  return Math.floor(Date.now() / CLOCK_TICK_MS);
}

/** The current time, refreshed every 30 s. Null during server rendering, so the HTML never depends on the clock. */
function useClock(): Date | null {
  const tick = useSyncExternalStore<number | null>(subscribeClock, clockSnapshot, () => null);
  return tick === null ? null : new Date(tick * CLOCK_TICK_MS);
}

/** Trip planner: pickers, date and time, weather at both ends, and the next departures. */
export function TripPlanner() {
  const { t, lang } = useLang();
  const live = useLiveTrains();
  const [groups, setGroups] = useState<StationGroup[]>([]);
  const [trains, setTrains] = useState<Train[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const now = useClock();
  const [visible, setVisible] = useState(PAGE_SIZE);
  // Until the user picks a date or time, the defaults are "now" in Tunis. Null on the server.
  const localNow = now ? tunisDateTime(now) : null;
  const dateValue = date || localNow?.date || '';
  const timeValue = time || localNow?.time || '';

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

  const fromGroup = useMemo(() => groups.find((g) => g.id === fromId) ?? null, [groups, fromId]);
  const toGroup = useMemo(() => groups.find((g) => g.id === toId) ?? null, [groups, toId]);
  const sel = parseSelection(dateValue, timeValue);
  const selWeekday = sel ? sel.weekday : null;
  const selMinute = sel ? sel.minuteOfDay : null;
  const isToday = sel !== null && now !== null && dateValue === tunisDateTime(now).date;

  const trips: Trip[] = useMemo(() => {
    if (!trains || selWeekday === null || selMinute === null) return [];
    return planTrips({ trains, from: fromGroup, to: toGroup, weekday: selWeekday, minuteOfDay: selMinute });
  }, [trains, fromGroup, toGroup, selWeekday, selMinute]);

  const note = !fromGroup && !toGroup
    ? t('trip.note.all')
    : fromGroup && !toGroup
      ? t('trip.note.fromOnly')
      : !fromGroup && toGroup
        ? t('trip.note.toOnly')
        : null;

  const weatherPoints = useMemo<WeatherPoint[]>(() => {
    const points: WeatherPoint[] = [];
    for (const g of [fromGroup, toGroup]) {
      if (g) points.push({ id: g.id, label: lang === 'ar' && g.cityAr ? g.cityAr : g.city, lat: g.lat, lon: g.lon });
    }
    return points;
  }, [fromGroup, toGroup, lang]);

  const liveDelayFor = (train: Train) => {
    if (!isToday || now === null) return null;
    return getLiveDelayForTrain(train, live.trains, now, live.fresh);
  };

  const resetPaging = () => setVisible(PAGE_SIZE);

  return (
    <div className="trip-page">
      <h1 className="trip-page__title">{t('trip.title')}</h1>
      <Disclaimer />

      <section className="card trip-hint" aria-labelledby="trip-hint-title">
        <h2 id="trip-hint-title" className="trip-hint__title">
          {t('trip.hint.title')}
        </h2>
        <p className="trip-hint__body">{t('trip.hint.body')}</p>
      </section>

      <section className="trip-form" aria-label={t('trip.title')}>
        <StationPicker
          label={t('trip.from')}
          value={fromId}
          lang={lang}
          onChange={(id) => {
            setFromId(id);
            resetPaging();
          }}
        />
        <StationPicker
          label={t('trip.to')}
          value={toId}
          lang={lang}
          onChange={(id) => {
            setToId(id);
            resetPaging();
          }}
        />
        <div className="trip-form__when">
          <label className="trip-field">
            <span className="trip-field__label">{t('trip.date')}</span>
            <input
              type="date"
              className="trip-field__input"
              value={dateValue}
              onChange={(e) => {
                setDate(e.target.value);
                resetPaging();
              }}
            />
          </label>
          <label className="trip-field">
            <span className="trip-field__label">{t('trip.time')}</span>
            <input
              type="time"
              className="trip-field__input"
              value={timeValue}
              onChange={(e) => {
                setTime(e.target.value);
                resetPaging();
              }}
            />
          </label>
        </div>
        {note && <p className="trip-note">{note}</p>}
      </section>

      <WeatherPanel points={weatherPoints} />

      <section className="trip-results" aria-labelledby="trip-results-title">
        <h2 id="trip-results-title" className="trip-results__title">
          {t('trip.results.title')}
        </h2>
        {loadError && (
          <p role="alert" className="trip-note">
            {t('trip.loadError')}
          </p>
        )}
        {!loadError && trains === null && <p className="trip-note">{t('trip.results.loading')}</p>}
        {trains !== null && sel !== null && trips.length === 0 && <p className="trip-note">{t('trip.results.empty')}</p>}
        {trips.length > 0 && (
          <TripResults
            trips={trips.slice(0, visible)}
            liveDelayFor={liveDelayFor}
            onMore={visible < trips.length ? () => setVisible((v) => v + PAGE_SIZE) : undefined}
          />
        )}
      </section>
    </div>
  );
}
