// Data layer: loads the JSON produced by scripts/extract-data.py and provides
// pure helpers for stations, train numbers and day calendars.

/**
 * `pos` says where the position comes from (scripts/build-rail.ts): 'osm' (the OSM station
 * with that name), 'track' (old point moved onto the track) or 'timetable' (placed on the
 * track between its neighbours by scheduled time). Every station is on the track.
 */
export type Station = {
  name: string;
  city: string;
  variant: string;
  lat: number;
  lon: number;
  approx: boolean;
  pos?: 'osm' | 'track' | 'timetable' | 'none';
  movedM?: number;
};
export type StationGroup = { id: string; city: string; cityAr?: string; variants: Station[]; lat: number; lon: number };
export type Stop = { station: string; time: string }; // "HH:MM"
export type Days = 'daily' | 'weekdays' | 'except_sun_holidays' | 'sat' | 'sun' | 'unknown';
export type Train = { id: string; number: string; name: string; family: string; days: Days; dayNote: string; stops: Stop[] };
export type RailLine = { id: string; name: string; pts: [number, number][] };

import type { RailNetwork } from '@/lib/rail';

import { CITY_NAMES_AR } from './cityNames.ar';

let stationsPromise: Promise<Station[]> | null = null;
let timetablePromise: Promise<Train[]> | null = null;
let railPromise: Promise<RailNetwork> | null = null;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return (await res.json()) as T;
}

/** Loads public/data/stations.json once per page load. */
export function loadStations(): Promise<Station[]> {
  if (!stationsPromise) {
    stationsPromise = getJson<{ stations: Station[] }>('/data/stations.json').then((d) => d.stations);
    stationsPromise.catch(() => (stationsPromise = null));
  }
  return stationsPromise;
}

/** Loads public/data/timetable.json once per page load. */
export function loadTimetable(): Promise<Train[]> {
  if (!timetablePromise) {
    timetablePromise = getJson<{ trains: Train[] }>('/data/timetable.json').then((d) => d.trains);
    timetablePromise.catch(() => (timetablePromise = null));
  }
  return timetablePromise;
}

/** Loads public/data/rail-network.json (OSM track, built by scripts/build-rail.ts) once per page load. */
export function loadRailNetwork(): Promise<RailNetwork> {
  if (!railPromise) {
    railPromise = getJson<RailNetwork>('/data/rail-network.json');
    railPromise.catch(() => (railPromise = null));
  }
  return railPromise;
}

/** Lowercase, accent-free form used for matching in both languages. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ًͯ-ٰٟ]/g, '') // Latin accents and Arabic harakat
    .replace(/[أإآ]/g, 'ا') // alef variants
    .replace(/ة/g, 'ه') // ta marbuta
    .replace(/ى/g, 'ي') // alef maqsura
    .replace(/['’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function slug(s: string): string {
  return normalizeText(s).replace(/[^a-z0-9؀-ۿ]+/g, '-').replace(/^-+|-+$/g, '');
}

function isAllUpper(s: string): boolean {
  return s === s.toUpperCase() && s !== s.toLowerCase();
}

/**
 * Groups stations by city. "Sousse Arrivée", "Sousse Départ", "Sousse Bab Jedid"
 * and "Sousse Médina" all end up in the group "Sousse". Every station is kept.
 */
export function groupStations(stations: Station[]): StationGroup[] {
  const byKey = new Map<string, StationGroup>();
  for (const station of stations) {
    const key = normalizeText(station.city);
    let group = byKey.get(key);
    if (!group) {
      group = {
        id: slug(station.city) || key,
        city: station.city,
        cityAr: CITY_NAMES_AR[station.city] ?? CITY_NAMES_AR[station.city.replace(/\s+/g, ' ')],
        variants: [],
        lat: station.lat,
        lon: station.lon,
      };
      byKey.set(key, group);
    } else if (isAllUpper(group.city) && !isAllUpper(station.city)) {
      // Prefer the mixed-case spelling when an uppercase SNCFT Live alias came first.
      group.city = station.city;
    }
    group.variants.push(station);
  }
  for (const group of byKey.values()) {
    const first = group.variants.find((v) => !v.approx) ?? group.variants[0];
    group.lat = first.lat;
    group.lon = first.lon;
  }
  return [...byKey.values()];
}

/** Returns the group that contains a station with this exact name. */
export function findGroupByStation(groups: StationGroup[], stationName: string): StationGroup | undefined {
  const wanted = normalizeText(stationName);
  return groups.find((g) => g.variants.some((v) => normalizeText(v.name) === wanted));
}

let arByNormalized: Map<string, string> | null = null;

/**
 * Display name for a raw station or city name from the data (for example "Sousse Départ",
 * "Bougatfa", or the uppercase SNCFT spelling "MANNOUBA"). In 'ar' it returns the Arabic
 * name from CITY_NAMES_AR, and in 'fr' it returns the raw name. If no Arabic name is known,
 * the raw name is returned, so callers never show an empty string.
 */
export function displayName(raw: string, lang: 'ar' | 'fr'): string {
  if (lang === 'fr') return raw;
  const exact = CITY_NAMES_AR[raw];
  if (exact) return exact;
  if (!arByNormalized) {
    arByNormalized = new Map();
    for (const [key, value] of Object.entries(CITY_NAMES_AR)) arByNormalized.set(normalizeText(key), value);
  }
  return arByNormalized.get(normalizeText(raw)) ?? raw;
}

/** True when displayName(raw, 'ar') gives an Arabic name for this raw station or city name. */
export function hasArabicName(raw: string): boolean {
  return /[؀-ۿ]/.test(displayName(raw, 'ar'));
}

/**
 * Accent-insensitive search over French and Arabic city names and station names.
 * An empty query returns every group.
 */
export function searchGroups(groups: StationGroup[], query: string, lang: 'ar' | 'fr'): StationGroup[] {
  const q = normalizeText(query);
  if (!q) return groups;
  const scored: { group: StationGroup; score: number }[] = [];
  for (const group of groups) {
    const cityFr = normalizeText(group.city);
    const cityAr = group.cityAr ? normalizeText(group.cityAr) : '';
    const names = group.variants.map((v) => normalizeText(v.name));
    let score = -1;
    if (cityFr === q || (cityAr && cityAr === q)) score = 0;
    else if (cityFr.startsWith(q) || (cityAr && cityAr.startsWith(q))) score = 1;
    else if (cityFr.includes(q) || (cityAr && cityAr.includes(q))) score = 2;
    else if (names.some((n) => n.includes(q))) score = 3;
    if (score >= 0) {
      // The active language's own name ranks first among equal matches.
      const langBonus = lang === 'ar' && cityAr && cityAr.includes(q) ? -0.5 : 0;
      scored.push({ group, score: score + langBonus });
    }
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.group);
}

/** Strips a trailing "(A)"-style suffix and leading zeros in each numeric segment. */
export function normalizeTrainNumber(s: string): string {
  // Live SNCFT codes of seven digits, AABBCCC, decode to line AA (omitted when "00"), BB and CCC.
  // "0005076" gives "5/76" and "0512079" gives "5-12/79". Inferred from live samples, not documented.
  const trimmed = s.trim();
  if (/^\d{7}$/.test(trimmed)) {
    const aa = trimmed.slice(0, 2);
    const bb = trimmed.slice(2, 4);
    const ccc = trimmed.slice(4);
    const prefix = aa !== '00' ? `${Number(aa)}-` : '';
    return `${prefix}${Number(bb)}/${Number(ccc)}`;
  }
  return trimmed
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .replace(/\d+/g, (digits) => String(Number(digits)));
}

/** Exact match after normalisation. */
export function trainNumberMatches(a: string, b: string): boolean {
  if (!a || !b) return false;
  return normalizeTrainNumber(a) === normalizeTrainNumber(b);
}

/**
 * Calendar from the parentheses in a train name. Mirrors scripts/extract-data.py.
 * No parentheses means daily. "sauf dim." means except Sundays and holidays.
 */
export function parseDays(name: string): Days {
  const groups = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => normalizeText(m[1]));
  if (groups.length === 0) return 'daily';
  if (groups.some((g) => g.includes('sauf dim'))) return 'except_sun_holidays';
  if (groups.some((g) => g === 'dim. et fetes' || g === 'dim et fetes')) return 'sun';
  if (groups.some((g) => g.includes('lun. au ven') || g.includes('lun au ven'))) return 'weekdays';
  return 'unknown';
}
