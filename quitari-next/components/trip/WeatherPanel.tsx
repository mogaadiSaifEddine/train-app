'use client';

import { useEffect, useState } from 'react';
import { Attribution } from '@/components/shared/Attribution';
import { useToast } from '@/components/shared/Toast';
import { useLang } from '@/lib/i18n/context';

export type WeatherPoint = { id: string; label: string; lat: number; lon: number };

type WeatherData = { temperature_c: number; humidity: number | null; time: string };
type Entry = { status: 'ok'; data: WeatherData } | { status: 'error' };

const WEATHER_TTL_MS = 10 * 60 * 1000;

// One request per coordinate, shared by every caller. Strict Mode runs effects twice in
// development, and a repeat selection of the same station should not hit /api/weather again.
const weatherCache = new Map<string, { at: number; promise: Promise<WeatherData> }>();

function coordKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}

/** Fetches weather for one coordinate. `onFail` runs once for a failed request, then the cache entry is dropped. */
function loadWeather(lat: number, lon: number, onFail: () => void): Promise<WeatherData> {
  const key = coordKey(lat, lon);
  const hit = weatherCache.get(key);
  if (hit && Date.now() - hit.at < WEATHER_TTL_MS) return hit.promise;
  const promise = fetch(`/api/weather?lat=${lat}&lon=${lon}`, { cache: 'no-store' })
    .then((res) => {
      if (!res.ok) throw new Error(`weather ${res.status}`);
      return res.json() as Promise<WeatherData>;
    })
    .catch((err: unknown) => {
      weatherCache.delete(key);
      onFail();
      throw err;
    });
  weatherCache.set(key, { at: Date.now(), promise });
  return promise;
}

/** Current weather at each selected station, from our own /api/weather proxy. */
export function WeatherPanel({ points }: { points: WeatherPoint[] }) {
  const { t, lang } = useLang();
  const toast = useToast();
  const [entries, setEntries] = useState<Record<string, Entry>>({});

  useEffect(() => {
    let cancelled = false;
    for (const p of points) {
      // A point with no entry yet is still loading.
      loadWeather(p.lat, p.lon, () => toast.show(t('trip.weather.error'), 'error'))
        .then((data) => {
          if (!cancelled) setEntries((prev) => ({ ...prev, [p.id]: { status: 'ok', data } }));
        })
        .catch(() => {
          if (!cancelled) setEntries((prev) => ({ ...prev, [p.id]: { status: 'error' } }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [points, toast, t]);

  if (points.length === 0) {
    return <p className="trip-note">{t('trip.weather.none')}</p>;
  }

  const anyOk = points.some((p) => entries[p.id]?.status === 'ok');
  return (
    <section className="weather" aria-labelledby="weather-title">
      <h2 id="weather-title" className="weather__title">
        {t('trip.weather.title')}
      </h2>
      <ul className="weather__list">
        {points.map((p) => {
          const entry = entries[p.id];
          return (
            <li key={p.id} className="weather__card">
              <span className="weather__city">{p.label}</span>
              {entry?.status === 'ok' && (
                <>
                  <span className="weather__temp">{t('trip.weather.temp').replace('{t}', String(Math.round(entry.data.temperature_c)))}</span>
                  {entry.data.humidity !== null && (
                    <span className="weather__humidity">{t('trip.weather.humidity').replace('{h}', String(Math.round(entry.data.humidity)))}</span>
                  )}
                </>
              )}
              {!entry && <span className="weather__humidity">…</span>}
            </li>
          );
        })}
      </ul>
      {anyOk && <Attribution sources={['openmeteo']} lang={lang} />}
    </section>
  );
}
