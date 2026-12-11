// Open-Meteo current-weather helpers (server only).
import { isValidLatLon, roundTo } from '@/lib/geo';

export const OPEN_METEO_ATTRIBUTION = 'Open-Meteo (CC BY 4.0)';
export const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
export const WEATHER_CACHE_MAX = 500;

export type WeatherResponse = {
  temperature_c: number;
  humidity: number | null;
  time: string;
  attribution: typeof OPEN_METEO_ATTRIBUTION;
};

/** Parses and rounds lat/lon from a query string. Returns null for bad input. */
export function parseWeatherCoords(params: URLSearchParams): { lat: number; lon: number } | null {
  const latRaw = params.get('lat');
  const lonRaw = params.get('lon');
  if (latRaw === null || lonRaw === null || latRaw.trim() === '' || lonRaw.trim() === '') return null;
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!isValidLatLon(lat, lon)) return null;
  return { lat: roundTo(lat, 2), lon: roundTo(lon, 2) };
}

export function openMeteoUrl(lat: number, lon: number): string {
  const qs = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,relative_humidity_2m',
    timezone: 'auto',
  });
  return `https://api.open-meteo.com/v1/forecast?${qs.toString()}`;
}

/** Maps the Open-Meteo payload to our response. Returns null when temperature is missing. */
export function toWeatherResponse(json: unknown): WeatherResponse | null {
  if (typeof json !== 'object' || json === null) return null;
  const current = (json as { current?: unknown }).current;
  if (typeof current !== 'object' || current === null) return null;
  const c = current as Record<string, unknown>;
  if (typeof c.temperature_2m !== 'number' || !Number.isFinite(c.temperature_2m)) return null;
  const humidity = typeof c.relative_humidity_2m === 'number' && Number.isFinite(c.relative_humidity_2m) ? c.relative_humidity_2m : null;
  return {
    temperature_c: c.temperature_2m,
    humidity,
    time: typeof c.time === 'string' ? c.time : '',
    attribution: OPEN_METEO_ATTRIBUTION,
  };
}
