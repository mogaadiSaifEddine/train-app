// Radio-browser helpers for the radio route (server only).

export const RADIO_CACHE_TTL_MS = 60 * 60 * 1000;
export const RADIO_MAX_STATIONS = 150;
export const RADIO_HOSTS = [
  'https://de1.api.radio-browser.info',
  'https://de2.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
] as const;

export type RadioStation = {
  name: string;
  url_resolved: string;
  country: string;
  favicon: string;
  clickcount: number;
};

export function radioUrl(host: string): string {
  const qs = new URLSearchParams({
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true',
    limit: String(RADIO_MAX_STATIONS),
  });
  return `${host}/json/stations/bycountrycodeexact/TN?${qs.toString()}`;
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Keeps only the fields the client needs. Entries without a name or a playable http(s)
 * stream URL are dropped. The result is capped at RADIO_MAX_STATIONS.
 */
export function toRadioStations(items: unknown[]): RadioStation[] {
  const out: RadioStation[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const url = typeof o.url_resolved === 'string' ? o.url_resolved.trim() : '';
    if (!name || !url || !isHttpUrl(url)) continue;
    const favicon = typeof o.favicon === 'string' && isHttpUrl(o.favicon) ? o.favicon : '';
    out.push({
      name,
      url_resolved: url,
      country: typeof o.country === 'string' ? o.country : '',
      favicon,
      clickcount: typeof o.clickcount === 'number' && Number.isFinite(o.clickcount) ? o.clickcount : 0,
    });
    if (out.length >= RADIO_MAX_STATIONS) break;
  }
  return out;
}
