// mawaqit.net helpers for the prayer route (server only).
import { haversineM } from '@/lib/geo';

export const PRAYER_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const PRAYER_UNAVAILABLE_TTL_MS = 10 * 60 * 1000;
export const PRAYER_MATCH_THRESHOLD_M = 500;
export const PRAYER_COORD_DECIMALS = 3;

/** Order of the five adhan times in mawaqit's `times` array. */
export const PRAYER_KEYS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
export type PrayerKey = (typeof PRAYER_KEYS)[number];

export type PrayerResponse = {
  mosque: { name: string; lat: number; lon: number; distanceM: number };
  times: Record<PrayerKey, string>;
};

export function mawaqitSearchUrl(lat: number, lon: number): string {
  const qs = new URLSearchParams({ lat: String(lat), lon: String(lon), word: '', locale: 'ar', limit: '50' });
  return `https://mawaqit.net/api/2.0/mosque/search?${qs.toString()}`;
}

type MawaqitMosque = { name: string; lat: number; lon: number; times: string[] };

const HHMM = /^\d{1,2}:\d{2}$/;

/** Accepts the search payload as an array or as `{ mosques: [...] }`. Skips entries without coordinates. */
export function toMawaqitMosques(json: unknown): MawaqitMosque[] {
  const list: unknown = Array.isArray(json) ? json : typeof json === 'object' && json !== null ? (json as { mosques?: unknown }).mosques : null;
  if (!Array.isArray(list)) return [];
  const out: MawaqitMosque[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    const lat = typeof o.latitude === 'string' || typeof o.latitude === 'number' ? Number(o.latitude) : NaN;
    const lon = typeof o.longitude === 'string' || typeof o.longitude === 'number' ? Number(o.longitude) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({
      name: typeof o.name === 'string' ? o.name.trim() : '',
      lat,
      lon,
      times: Array.isArray(o.times) ? o.times.filter((t): t is string => typeof t === 'string') : [],
    });
  }
  return out;
}

/** Nearest mosque within the match threshold, or null. */
export function matchMosque(
  origin: { lat: number; lon: number },
  mosques: MawaqitMosque[],
): { mosque: MawaqitMosque; distanceM: number } | null {
  let best: { mosque: MawaqitMosque; distanceM: number } | null = null;
  for (const mosque of mosques) {
    const distanceM = haversineM([origin.lat, origin.lon], [mosque.lat, mosque.lon]);
    if (distanceM <= PRAYER_MATCH_THRESHOLD_M && (!best || distanceM < best.distanceM)) {
      best = { mosque, distanceM };
    }
  }
  return best;
}

/** Builds the client response, or null when the mosque has no five valid adhan times. */
export function toPrayerResponse(match: { mosque: MawaqitMosque; distanceM: number }): PrayerResponse | null {
  const { mosque, distanceM } = match;
  if (mosque.times.length < PRAYER_KEYS.length) return null;
  const times = {} as Record<PrayerKey, string>;
  for (let i = 0; i < PRAYER_KEYS.length; i++) {
    const t = mosque.times[i].trim();
    if (!HHMM.test(t)) return null;
    times[PRAYER_KEYS[i]] = t;
  }
  return {
    mosque: { name: mosque.name, lat: mosque.lat, lon: mosque.lon, distanceM: Math.round(distanceM) },
    times,
  };
}
