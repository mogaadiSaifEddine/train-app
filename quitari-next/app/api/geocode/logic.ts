// Pure helpers for the Nominatim geocode proxy. Kept out of route.ts because Next route
// files may only export HTTP handlers.

export const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const GEOCODE_MAX_QUERY_LEN = 100;
export const GEOCODE_RESULT_LIMIT = 5;

export type GeocodeResult = { display_name: string; lat: number; lon: number };

/** Trims the query and caps its length. Returns '' when nothing usable is left. */
export function normalizeGeocodeQuery(raw: string | null): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, GEOCODE_MAX_QUERY_LEN);
}

export function nominatimUrl(q: string): string {
  const params = new URLSearchParams({
    format: 'json',
    limit: String(GEOCODE_RESULT_LIMIT),
    countrycodes: 'tn',
    q,
  });
  return `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
}

/** Nominatim asks for an identifying User-Agent with a contact. The contact comes from env. */
export function geocodeUserAgent(contact: string | undefined): string {
  return `Quitari/1.0 (${contact?.trim() || 'contact: not set'})`;
}

/** Keeps only well-formed results. Nominatim returns lat and lon as strings. */
export function parseGeocodeResults(json: unknown): GeocodeResult[] {
  if (!Array.isArray(json)) return [];
  const out: GeocodeResult[] = [];
  for (const item of json) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    const lat = Number(o.lat);
    const lon = Number(o.lon);
    if (typeof o.display_name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({ display_name: o.display_name, lat, lon });
    if (out.length >= GEOCODE_RESULT_LIMIT) break;
  }
  return out;
}
