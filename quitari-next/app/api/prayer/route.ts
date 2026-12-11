import { fetchUpstreamJson } from '@/lib/server/upstream';
import { createTtlCache } from '@/lib/server/cache';
import { isValidLatLon, roundTo } from '@/lib/geo';
import {
  mawaqitSearchUrl,
  matchMosque,
  PRAYER_CACHE_TTL_MS,
  PRAYER_COORD_DECIMALS,
  PRAYER_UNAVAILABLE_TTL_MS,
  toMawaqitMosques,
  toPrayerResponse,
  type PrayerResponse,
} from './prayer';

// Built at request time only, so `next build` never calls mawaqit.net.
export const dynamic = 'force-dynamic';

// Caches hits and "no match" (null), keyed by rounded coordinates, for 24 h.
const cache = createTtlCache<PrayerResponse | null>({ ttlMs: PRAYER_CACHE_TTL_MS, maxSize: 500 });
// Upstream failures are cached separately for 10 minutes, so a dead upstream is not hammered.
const unavailableCache = createTtlCache<true>({ ttlMs: PRAYER_UNAVAILABLE_TTL_MS, maxSize: 500 });

function parseCoord(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Prayer times of the mosque nearest to lat/lon (within 500 m), from mawaqit.net. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const lat0 = parseCoord(params.get('lat'));
  const lon0 = parseCoord(params.get('lon'));
  if (lat0 === null || lon0 === null || !isValidLatLon(lat0, lon0)) {
    return Response.json({ error: 'bad_request' }, { status: 400 });
  }
  const lat = roundTo(lat0, PRAYER_COORD_DECIMALS);
  const lon = roundTo(lon0, PRAYER_COORD_DECIMALS);
  const key = `${lat},${lon}`;

  if (unavailableCache.get(key)) return unavailable();
  const hit = cache.get(key);
  if (hit !== undefined) return respond(hit);

  let result: PrayerResponse | null;
  try {
    const json = await fetchUpstreamJson(mawaqitSearchUrl(lat, lon));
    const list = Array.isArray(json) ? json : (json as { mosques?: unknown } | null)?.mosques;
    if (!Array.isArray(list)) throw new Error('unexpected upstream shape');
    const match = matchMosque({ lat, lon }, toMawaqitMosques(list));
    result = match ? toPrayerResponse(match) : null;
  } catch {
    // Any upstream failure (status, network, timeout, bad JSON). Details are never returned.
    unavailableCache.set(key, true);
    return unavailable();
  }
  cache.set(key, result);
  return respond(result);
}

function unavailable(): Response {
  return Response.json({ error: 'unavailable' }, { status: 503 });
}

function respond(result: PrayerResponse | null): Response {
  if (!result) return Response.json({ error: 'not_found' }, { status: 404 });
  return Response.json(result, {
    headers: { 'Cache-Control': `public, max-age=${PRAYER_CACHE_TTL_MS / 1000}` },
  });
}
