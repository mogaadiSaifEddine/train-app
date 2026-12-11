// Builds public/data/rail-network.json from an OpenStreetMap export and puts every station
// in public/data/stations.json on the track.
//
//   npx tsx scripts/build-rail.ts [osm-json]     (npm run build:rail)
//
// The OSM export (default scripts/osm/tn-rail.json) comes from one Overpass query, see
// scripts/osm/README.md. Nothing calls Overpass at runtime.
//
// Station positions, in order of preference:
//   osm        the OSM station node with the same name, moved onto the nearest track
//   track      the original position moved onto the nearest track, accepted only when that
//              point lies on the track route between the station's neighbours in the timetable
//   timetable  placed on the track route between its neighbours by scheduled time
// The original extracted coordinates are kept in scripts/osm/stations.extracted.json.
// Run it after scripts/extract-data.py, which rewrites stations.json with the old points.

import fs from 'node:fs';
import path from 'node:path';
import { RailRouter, distM, distToRouteM, pointAlong, type LatLon, type RailNetwork } from '../lib/rail';
import { CITY_NAMES_AR } from '../lib/data/cityNames.ar';

const ROOT = path.resolve(__dirname, '..');
const OSM_PATH = path.resolve(process.argv[2] ?? path.join(ROOT, 'scripts/osm/tn-rail.json'));
const STATIONS_PATH = path.join(ROOT, 'public/data/stations.json');
const ORIGINAL_PATH = path.join(ROOT, 'scripts/osm/stations.extracted.json');
const TIMETABLE_PATH = path.join(ROOT, 'public/data/timetable.json');
const NETWORK_PATH = path.join(ROOT, 'public/data/rail-network.json');
const META_PATH = path.join(ROOT, 'public/data/meta.json');

const SIMPLIFY_M = 3; // Douglas-Peucker tolerance for track geometry
const NAME_MATCH_RADIUS_M = 20_000; // an OSM station with the same name must be this close to the old point
const REMATCH_RADIUS_M = 25_000; // ...or this close to the provisional on-track point
const MIN_NAME_SCORE = 0.8;
const JOIN_GAP_M = 25; // a dead-end track this close to another track is joined to it
const OSM_NODE_MAX_TRACK_M = 300; // an OSM station node this far from main-line track is not ours
const ON_ROUTE_M = 300; // an old point this close to the route between neighbours is trusted

type Station = { name: string; city: string; variant: string; lat: number; lon: number; approx: boolean; pos?: string; movedM?: number };
type Train = { id: string; stops: { station: string; time: string }[] };
type OsmEl = { type: string; id: number; lat?: number; lon?: number; tags?: Record<string, string>; nodes?: number[]; geometry?: { lat: number; lon: number }[] };

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

// ---------- track network ----------

function buildNetwork(elements: OsmEl[]): RailNetwork {
  const ways = elements.filter(
    (e) => e.type === 'way' && e.tags?.railway === 'rail' && e.nodes && e.geometry && e.nodes.length >= 2,
  );
  const coord = new Map<number, LatLon>();
  const useCount = new Map<number, number>();
  for (const w of ways) {
    w.nodes!.forEach((id, i) => coord.set(id, [w.geometry![i].lat, w.geometry![i].lon]));
    for (const id of new Set(w.nodes!)) useCount.set(id, (useCount.get(id) ?? 0) + 1);
  }
  // Keep way ends and nodes shared between ways (junctions); simplify the runs between them.
  const keep = (id: number, i: number, n: number) => i === 0 || i === n - 1 || (useCount.get(id) ?? 0) > 1;
  const index = new Map<number, number>();
  const nodes: LatLon[] = [];
  const idx = (id: number) => {
    let k = index.get(id);
    if (k === undefined) {
      k = nodes.length;
      const c = coord.get(id)!;
      nodes.push([round5(c[0]), round5(c[1])]);
      index.set(id, k);
    }
    return k;
  };
  const out: number[][] = [];
  const service: number[][] = [];
  for (const w of ways) {
    const ids = w.nodes!;
    const result: number[] = [];
    let start = 0;
    for (let i = 1; i < ids.length; i++) {
      if (!keep(ids[i], i, ids.length)) continue;
      const run = ids.slice(start, i + 1);
      const kept = douglasPeucker(run.map((id) => coord.get(id)!), SIMPLIFY_M);
      for (const k of kept) {
        const id = run[k];
        const n = idx(id);
        if (result[result.length - 1] !== n) result.push(n);
      }
      start = i;
    }
    if (result.length >= 2) (w.tags?.service ? service : out).push(result);
  }
  service.push(...joinGaps(nodes, [...out, ...service]));
  return { nodes, ways: out, service };
}

/**
 * OSM tracks that should meet sometimes stop a few metres short of each other, which
 * splits the graph and sends routes on long detours. Each dead end is joined to the
 * nearest node of another way within JOIN_GAP_M.
 */
function joinGaps(nodes: LatLon[], ways: number[][]): number[][] {
  const degree = new Map<number, number>();
  const wayOf = new Map<number, Set<number>>();
  ways.forEach((w, wi) => {
    for (let i = 0; i < w.length; i++) {
      if (!wayOf.has(w[i])) wayOf.set(w[i], new Set());
      wayOf.get(w[i])!.add(wi);
      degree.set(w[i], (degree.get(w[i]) ?? 0) + (i === 0 || i === w.length - 1 ? 1 : 2));
    }
  });
  const cell = (p: LatLon) => `${Math.floor(p[0] / 0.001)}:${Math.floor(p[1] / 0.001)}`;
  const grid = new Map<string, number[]>();
  nodes.forEach((p, i) => {
    const k = cell(p);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  });
  const joins: number[][] = [];
  for (const [n, d] of degree) {
    if (d !== 1) continue;
    const p = nodes[n];
    const ci = Math.floor(p[0] / 0.001), cj = Math.floor(p[1] / 0.001);
    let best = -1, bestD = JOIN_GAP_M;
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++)
        for (const m of grid.get(`${i}:${j}`) ?? []) {
          if (m === n || [...wayOf.get(n)!].some((w) => wayOf.get(m)!.has(w))) continue;
          const dd = distM(p, nodes[m]);
          if (dd < bestD) { bestD = dd; best = m; }
        }
    if (best !== -1) joins.push([n, best]);
  }
  return joins;
}

function douglasPeucker(pts: LatLon[], tolM: number): number[] {
  if (pts.length <= 2) return pts.map((_, i) => i);
  const keepIdx = new Uint8Array(pts.length);
  keepIdx[0] = keepIdx[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let worstD = 0;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i], pts[a], pts[b]);
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst !== -1 && worstD > tolM) {
      keepIdx[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const res: number[] = [];
  keepIdx.forEach((k, i) => k && res.push(i));
  return res;
}

function segDist(p: LatLon, a: LatLon, b: LatLon): number {
  const k = Math.cos((p[0] * Math.PI) / 180);
  const ax = (a[1] - p[1]) * k, ay = a[0] - p[0], bx = (b[1] - p[1]) * k, by = b[0] - p[0];
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy) * 111_195;
}

// ---------- station names ----------

function norm(s: string): string {
  return s
    .replace(/\bZ\.\s*Ind\b\.?/gi, ' zone industrielle ')
    .replace(/\bMed\.\s*V\b/gi, ' mohamed v ')
    .replace(/\bK\.\s*Med\b/gi, ' ksibet mediouni ')
    .replace(/\b1er arr[eê]t\b|\b2[eè]me arr[eê]t\b/gi, ' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(gare|station|arret|halte|de|du|la|le|les|el|d|l)\b/g, ' ')
    .replace(/\b(arrivee|depart)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

function normAr(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/محطه|محطة/g, '')
    .replace(/[^\u0621-\u064A]/g, '');
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

type OsmStation = { lat: number; lon: number; keys: string[]; arKeys: string[]; label: string; kind: string };

function osmStations(elements: OsmEl[]): OsmStation[] {
  const out: OsmStation[] = [];
  for (const e of elements) {
    if (e.type !== 'node' || e.lat === undefined || e.lon === undefined || !e.tags) continue;
    const t = e.tags;
    const names = ['name', 'name:fr', 'name:en', 'official_name', 'alt_name', 'old_name']
      .flatMap((k) => (t[k] ? t[k].split(';') : []))
      .map((s) => s.trim())
      .filter(Boolean);
    const keys = [...new Set(names.map(norm).filter((k) => k.length >= 3))];
    const arKeys = [...new Set([t.name, t['name:ar']].filter(Boolean).map((x) => normAr(x!)).filter((k) => k.length >= 3))];
    if (keys.length || arKeys.length)
      out.push({ lat: e.lat, lon: e.lon, keys, arKeys, label: t['name:fr'] ?? t.name ?? names[0], kind: t.railway ?? t.public_transport ?? '' });
  }
  return out;
}

function matchOsm(st: Station, around: LatLon, radiusM: number, cands: OsmStation[]): { c: OsmStation; score: number } | null {
  const key = norm(st.name);
  const ar = CITY_NAMES_AR[st.name] ? normAr(CITY_NAMES_AR[st.name]) : '';
  if (key.length < 3) return null;
  let best: { c: OsmStation; score: number; d: number } | null = null;
  for (const c of cands) {
    const d = distM(around, [c.lat, c.lon]);
    if (d > radiusM) continue;
    let score = c.keys.length ? Math.max(...c.keys.map((k) => similarity(key, k))) : 0;
    if (key.length < 5 && score < 1) score = 0; // short names must match exactly
    if (ar && c.arKeys.includes(ar)) score = Math.max(score, 0.9);
    if (score < MIN_NAME_SCORE) continue;
    // Prefer the better name, then station/halt over stop positions, then the nearer one.
    const rank = (x: { score: number; c: OsmStation; d: number }) => x.score * 10 + (x.c.kind === 'stop' ? 0 : 1) - x.d / 1e6;
    const cand = { c, score, d };
    if (!best || rank(cand) > rank(best)) best = cand;
  }
  return best;
}

// ---------- timetable ----------

function minutes(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function timeline(train: Train): (number | null)[] {
  let day = 0;
  let prev: number | null = null;
  return train.stops.map((s) => {
    const t = minutes(s.time);
    if (t === null) return null;
    if (prev !== null && t < prev) day += 1;
    prev = t;
    return t + day * 1440;
  });
}

// ---------- main ----------

function main() {
  const osm = JSON.parse(fs.readFileSync(OSM_PATH, 'utf8')) as { elements: OsmEl[] };
  // A fresh extract-data.py run writes stations.json without `pos`: keep it as the original.
  const current = (JSON.parse(fs.readFileSync(STATIONS_PATH, 'utf8')) as { stations: Station[] }).stations;
  if (!fs.existsSync(ORIGINAL_PATH) || current.every((s) => s.pos === undefined)) fs.copyFileSync(STATIONS_PATH, ORIGINAL_PATH);
  const original = (JSON.parse(fs.readFileSync(ORIGINAL_PATH, 'utf8')) as { stations: Station[] }).stations;
  const trains = (JSON.parse(fs.readFileSync(TIMETABLE_PATH, 'utf8')) as { trains: Train[] }).trains;

  const net = buildNetwork(osm.elements);
  const router = new RailRouter(net);
  const cands = osmStations(osm.elements);

  const placed = new Map<string, { p: LatLon; pos: string; note: string }>();
  const tryOsm = (st: Station, around: LatLon, radiusM: number): boolean => {
    const m = matchOsm(st, around, radiusM, cands);
    if (!m) return false;
    const tp = router.project([m.c.lat, m.c.lon]);
    if (!tp || tp.distM > OSM_NODE_MAX_TRACK_M) return false;
    placed.set(st.name, { p: tp.point, pos: 'osm', note: `${m.c.label} (${m.c.kind}, name ${m.score.toFixed(2)})` });
    return true;
  };

  // Pass 1: OSM name matches near the old point that sit on main-line track.
  for (const st of original) tryOsm(st, [st.lat, st.lon], NAME_MATCH_RADIUS_M);

  // Neighbours with a confident position, for each station, from every train that stops there.
  type Ctx = { prev: string; next: string; frac: number };
  const contexts = (name: string): Ctx[] => {
    const out: Ctx[] = [];
    for (const tr of trains) {
      const tl = timeline(tr);
      tr.stops.forEach((s, i) => {
        if (s.station !== name || tl[i] === null) return;
        let a = i - 1;
        while (a >= 0 && (!placed.has(tr.stops[a].station) || tl[a] === null)) a--;
        let b = i + 1;
        while (b < tr.stops.length && (!placed.has(tr.stops[b].station) || tl[b] === null)) b++;
        if (a < 0 || b >= tr.stops.length) return;
        const span = tl[b]! - tl[a]!;
        out.push({ prev: tr.stops[a].station, next: tr.stops[b].station, frac: span > 0 ? (tl[i]! - tl[a]!) / span : 0.5 });
      });
    }
    return out;
  };

  // Pass 2: everything else, checked against the route between its timetable neighbours.
  const placeRest = () => {
  for (const st of original) {
    if (placed.has(st.name)) continue;
    const orig: LatLon = [st.lat, st.lon];
    const tp = router.project(orig);
    const ctx = contexts(st.name);
    const routes = ctx
      .map((c) => ({ c, r: router.routeBetween(placed.get(c.prev)!.p, placed.get(c.next)!.p, `${c.prev}|${c.next}`) }))
      .filter((x) => x.r && x.r.lengthM > 0);
    if (tp && routes.some((x) => distToRouteM(tp.point, x.r!) <= ON_ROUTE_M)) {
      placed.set(st.name, { p: tp.point, pos: 'track', note: `old point ${Math.round(tp.distM)} m from track, on route` });
    } else if (routes.length) {
      // Several trains can give slightly different fractions; take the median.
      const best = routes.sort((x, y) => x.r!.lengthM - y.r!.lengthM)[0];
      const fr = routes.filter((x) => x.c.prev === best.c.prev && x.c.next === best.c.next).map((x) => x.c.frac).sort((a, b) => a - b);
      const frac = fr[fr.length >> 1];
      placed.set(st.name, { p: pointAlong(best.r!, frac), pos: 'timetable', note: `between ${best.c.prev} and ${best.c.next} at ${(frac * 100).toFixed(0)}%` });
    } else if (tp) {
      placed.set(st.name, { p: tp.point, pos: 'track', note: `no timetable neighbours; old point ${Math.round(tp.distM)} m from track` });
    } else {
      placed.set(st.name, { p: orig, pos: 'none', note: 'no track within 30 km' });
    }
  }
  };
  placeRest();

  // Pass 3: old points can be tens of km off, so look for a name match again around the
  // provisional on-track point. Then place the rest again with the better neighbours.
  const provisional = original.filter((st) => placed.get(st.name)!.pos !== 'osm');
  let rematched = 0;
  for (const st of provisional) if (tryOsm(st, placed.get(st.name)!.p, REMATCH_RADIUS_M)) rematched++;
  for (const st of provisional) if (placed.get(st.name)!.pos !== 'osm') placed.delete(st.name);
  placeRest();
  console.log(`pass 3 re-matched ${rematched} stations by name`);

  // Same-name aliases (BEN BACHIR / Ben Bechir) share one point: copy the 'osm' one when there is one.
  const out: Station[] = original.map((st) => {
    const p = placed.get(st.name)!;
    const lat = round5(p.p[0]);
    const lon = round5(p.p[1]);
    return { ...st, lat, lon, pos: p.pos, movedM: Math.round(distM([st.lat, st.lon], [lat, lon])) };
  });

  // Checks: distance to track, and legs whose track route is far longer than the straight line.
  const offTrack = out.map((s) => ({ s, d: router.project([s.lat, s.lon])?.distM ?? Infinity })).filter((x) => x.d > 5);
  const badLegs: string[] = [];
  const seenLegs = new Set<string>();
  for (const tr of trains) {
    for (let i = 1; i < tr.stops.length; i++) {
      const a = tr.stops[i - 1].station, b = tr.stops[i].station;
      const key = `${a}|${b}`;
      if (seenLegs.has(key) || a === b) continue;
      seenLegs.add(key);
      const pa = out.find((s) => s.name === a)!, pb = out.find((s) => s.name === b)!;
      const r = router.routeBetween([pa.lat, pa.lon], [pb.lat, pb.lon]);
      const straight = distM([pa.lat, pa.lon], [pb.lat, pb.lon]);
      if (!r) badLegs.push(`${key}: no connected track`);
      else if (r.lengthM > 2.5 * straight + 3000) badLegs.push(`${key}: track ${Math.round(r.lengthM / 1000)} km vs straight ${Math.round(straight / 1000)} km`);
    }
  }

  fs.writeFileSync(NETWORK_PATH, JSON.stringify(net));
  const stationsDoc = JSON.parse(fs.readFileSync(STATIONS_PATH, 'utf8'));
  stationsDoc.stations = out;
  fs.writeFileSync(STATIONS_PATH, JSON.stringify(stationsDoc, null, 1) + '\n');

  const meta = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
  const counts: Record<string, number> = {};
  for (const s of out) counts[s.pos!] = (counts[s.pos!] ?? 0) + 1;
  meta.railNetwork = {
    source: 'OpenStreetMap contributors (ODbL), railway=rail in Tunisia; ways = main line, service = crossover/siding/spur/yard',
    nodes: net.nodes.length,
    ways: net.ways.length,
    serviceWays: net.service?.length ?? 0,
    simplifyM: SIMPLIFY_M,
    stationPositions: counts,
    stationNotes: Object.fromEntries(original.map((s) => [s.name, `${placed.get(s.name)!.pos}: ${placed.get(s.name)!.note}`])),
    offTrackOver5m: offTrack.map((x) => `${x.s.name}: ${Math.round(x.d)} m`),
    suspiciousLegs: badLegs,
  };
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 1) + '\n');

  const kb = (f: string) => (fs.statSync(f).size / 1024).toFixed(0) + ' KB';
  console.log(`network: ${net.nodes.length} nodes, ${net.ways.length} main ways, ${net.service?.length} service ways, ${kb(NETWORK_PATH)}`);
  console.log('positions:', counts);
  console.log('moved > 1 km:', out.filter((s) => (s.movedM ?? 0) > 1000).map((s) => `${s.name} ${s.movedM} m [${s.pos}]`).join('; '));
  console.log('off track > 5 m:', offTrack.length ? offTrack.map((x) => `${x.s.name} ${Math.round(x.d)} m`).join('; ') : 'none');
  console.log(`suspicious legs (${badLegs.length}):\n  ` + badLegs.join('\n  '));
}

main();
