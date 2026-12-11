import { jsonError, fetchUpstreamJson, UpstreamError } from '@/lib/server/upstream';
import { createTtlCache } from '@/lib/server/cache';
import {
  openMeteoUrl,
  parseWeatherCoords,
  toWeatherResponse,
  WEATHER_CACHE_MAX,
  WEATHER_CACHE_TTL_MS,
  type WeatherResponse,
} from '@/lib/server/weather';

export const dynamic = 'force-dynamic';

const cache = createTtlCache<WeatherResponse>({ ttlMs: WEATHER_CACHE_TTL_MS, maxSize: WEATHER_CACHE_MAX });

export async function GET(request: Request) {
  const coords = parseWeatherCoords(new URL(request.url).searchParams);
  if (!coords) return jsonError(400, 'lat and lon are required and must be valid coordinates');

  const key = `${coords.lat},${coords.lon}`;
  const cached = cache.get(key);
  if (cached) return Response.json(cached);

  try {
    const body = toWeatherResponse(await fetchUpstreamJson(openMeteoUrl(coords.lat, coords.lon)));
    if (!body) return jsonError(502, 'weather payload was incomplete');
    cache.set(key, body);
    return Response.json(body);
  } catch (err) {
    const message = err instanceof UpstreamError ? err.message : 'weather unavailable';
    return jsonError(502, message);
  }
}
