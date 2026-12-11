import { fetchUpstreamJson, jsonError, UpstreamError } from '@/lib/server/upstream';
import { createTtlCache } from '@/lib/server/cache';
import { nominatimThrottle } from '@/lib/server/throttle';
import {
  geocodeUserAgent,
  normalizeGeocodeQuery,
  nominatimUrl,
  parseGeocodeResults,
  type GeocodeResult,
} from './logic';

export const dynamic = 'force-dynamic';

// Place search results change rarely. Caching them keeps repeated searches off Nominatim.
const GEOCODE_CACHE_TTL_MS = 10 * 60 * 1000;
const GEOCODE_CACHE_MAX = 200;
const cache = createTtlCache<GeocodeResult[]>({ ttlMs: GEOCODE_CACHE_TTL_MS, maxSize: GEOCODE_CACHE_MAX });

export async function GET(request: Request) {
  const q = normalizeGeocodeQuery(new URL(request.url).searchParams.get('q'));
  if (!q) return jsonError(400, 'q is required');

  const key = q.toLocaleLowerCase('en');
  const cached = cache.get(key);
  if (cached) return Response.json(cached);

  const headers = { 'User-Agent': geocodeUserAgent(process.env.QITARI_CONTACT) };
  try {
    // Nominatim allows about one request per second. The shared throttle enforces that gap.
    const json = await nominatimThrottle(() => fetchUpstreamJson(nominatimUrl(q), { headers }));
    const results = parseGeocodeResults(json);
    cache.set(key, results);
    return Response.json(results);
  } catch (err) {
    const message = err instanceof UpstreamError ? err.message : 'geocode unavailable';
    return jsonError(502, message);
  }
}
