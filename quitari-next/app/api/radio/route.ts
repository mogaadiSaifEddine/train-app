import { fetchUpstreamJson, jsonError, requireArray, UpstreamError } from '@/lib/server/upstream';
import { createTtlCache } from '@/lib/server/cache';
import { RADIO_CACHE_TTL_MS, RADIO_HOSTS, radioUrl, toRadioStations, type RadioStation } from './radio';

// Built at request time only, so `next build` never calls radio-browser.
export const dynamic = 'force-dynamic';

const cache = createTtlCache<RadioStation[]>({ ttlMs: RADIO_CACHE_TTL_MS, maxSize: 1 });
const CACHE_KEY = 'TN';

/** Tunisian stations from radio-browser, most clicked first. Tries each host in turn. */
export async function GET() {
  const cached = cache.get(CACHE_KEY);
  if (cached) return respond(cached);

  let lastError = 'radio unavailable';
  for (const host of RADIO_HOSTS) {
    try {
      const stations = toRadioStations(requireArray(await fetchUpstreamJson(radioUrl(host))));
      cache.set(CACHE_KEY, stations);
      return respond(stations);
    } catch (err) {
      lastError = err instanceof UpstreamError ? err.message : lastError;
    }
  }
  return jsonError(502, lastError);
}

function respond(stations: RadioStation[]): Response {
  return Response.json(stations, {
    headers: { 'Cache-Control': `public, max-age=${RADIO_CACHE_TTL_MS / 1000}` },
  });
}
