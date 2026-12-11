import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RailRouter, distM, pointAlong, type LatLon, type RailNetwork } from '@/lib/rail';
import { stopTimeline, trainPositionNow } from '@/lib/live';
import type { Station, Train } from '@/lib/data';

const dataDir = join(process.cwd(), 'public', 'data');
const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(dataDir, name), 'utf8')) as T;

// An L-shaped track: east along lat 36.8 from lon 10.0 to 10.1, then north to lat 36.9.
const L: RailNetwork = {
  nodes: [
    [36.8, 10.0],
    [36.8, 10.05],
    [36.8, 10.1],
    [36.85, 10.1],
    [36.9, 10.1],
  ],
  ways: [[0, 1, 2, 3, 4]],
};

const onTrack = (router: RailRouter, p: LatLon) => router.project(p)!.distM;

test('project moves a point onto the nearest segment', () => {
  const r = new RailRouter(L);
  const tp = r.project([36.81, 10.03])!;
  assert.ok(Math.abs(tp.point[0] - 36.8) < 1e-9);
  assert.ok(Math.abs(tp.point[1] - 10.03) < 1e-9);
  assert.ok(tp.distM > 1000 && tp.distM < 1200);
});

test('route follows the track round the corner, not the straight line', () => {
  const r = new RailRouter(L);
  const route = r.routeBetween([36.8, 10.0], [36.9, 10.1])!;
  const straight = distM([36.8, 10.0], [36.9, 10.1]);
  const legs = distM([36.8, 10.0], [36.8, 10.1]) + distM([36.8, 10.1], [36.9, 10.1]);
  assert.ok(Math.abs(route.lengthM - legs) < 1, `route ${route.lengthM} vs track ${legs}`);
  assert.ok(route.lengthM > straight * 1.3);
  // Halfway along is on the track, near the corner; the straight-line midpoint is about 4 km off it.
  const mid = pointAlong(route, 0.5);
  assert.ok(onTrack(r, mid) < 1);
  assert.ok(onTrack(r, [36.85, 10.05]) > 3000);
});

test('route works in both directions and inside one segment', () => {
  const r = new RailRouter(L);
  const there = r.routeBetween([36.8, 10.0], [36.9, 10.1])!;
  const back = r.routeBetween([36.9, 10.1], [36.8, 10.0])!;
  assert.ok(Math.abs(there.lengthM - back.lengthM) < 1);
  const short = r.routeBetween([36.8, 10.01], [36.8, 10.02])!;
  assert.ok(Math.abs(short.lengthM - distM([36.8, 10.01], [36.8, 10.02])) < 1);
});

test('stations on the two tracks of a double line route the short way', () => {
  // Two parallel tracks 3 m apart, joined only at their far ends (crossovers 10 km away).
  const dLat = 3 / 111_195;
  const net: RailNetwork = {
    nodes: [
      [36.8, 10.0],
      [36.8, 10.05],
      [36.8, 10.1],
      [36.8 + dLat, 10.0],
      [36.8 + dLat, 10.05],
      [36.8 + dLat, 10.1],
    ],
    ways: [
      [0, 1, 2],
      [3, 4, 5],
    ],
    service: [
      [0, 3],
      [2, 5],
    ],
  };
  const r = new RailRouter(net);
  const a: LatLon = [36.8 - 0.00001, 10.04]; // nearest to the south track
  const b: LatLon = [36.8 + dLat + 0.00001, 10.06]; // nearest to the north track
  const route = r.routeBetween(a, b)!;
  assert.ok(route.lengthM < 2000, `route ${Math.round(route.lengthM)} m`);
});

test('routeBetween returns null when the tracks do not connect', () => {
  const net: RailNetwork = {
    nodes: [
      [36.8, 10.0],
      [36.8, 10.05],
      [36.9, 10.0],
      [36.9, 10.05],
    ],
    ways: [
      [0, 1],
      [2, 3],
    ],
  };
  assert.equal(new RailRouter(net).routeBetween([36.8, 10.01], [36.9, 10.01]), null);
});

test('trainPositionNow with a router puts the train on the track', () => {
  const r = new RailRouter(L);
  const train: Train = {
    id: 't',
    number: '1',
    name: '1',
    family: 'L1',
    days: 'daily',
    dayNote: '',
    stops: [
      { station: 'A', time: '07:00' },
      { station: 'B', time: '08:00' },
    ],
  };
  const coords = new Map<string, [number, number]>([
    ['A', [36.8, 10.0]],
    ['B', [36.9, 10.1]],
  ]);
  const at = new Date('2026-12-11T06:30:00Z'); // 07:30 Tunis, halfway
  const onRail = trainPositionNow(train, 0, at, coords, r)!;
  const straight = trainPositionNow(train, 0, at, coords)!;
  assert.ok(onTrack(r, onRail) < 1, 'router position is on the track');
  assert.ok(onTrack(r, straight) > 3000, 'straight-line position is off the track');
});

// ---------- real data ----------

const net = readJson<RailNetwork>('rail-network.json');
const stations = readJson<{ stations: Station[] }>('stations.json').stations;
const trains = readJson<{ trains: Train[] }>('timetable.json').trains;
const router = new RailRouter(net);
const coords = new Map<string, [number, number]>(stations.map((s) => [s.name, [s.lat, s.lon]]));

test('every station is on the railway (within 100 m of main-line track)', () => {
  const far = stations
    .map((s) => ({ s, d: router.project([s.lat, s.lon])?.distM ?? Infinity }))
    .filter((x) => x.d > 100)
    .map((x) => `${x.s.name} ${Math.round(x.d)} m`);
  assert.deepEqual(far, []);
  for (const s of stations) assert.ok(s.pos && s.pos !== 'none', `${s.name} has a position source`);
});

test('every pair of consecutive stops is joined by track with no long detour', () => {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const tr of trains) {
    for (let i = 1; i < tr.stops.length; i++) {
      const a = tr.stops[i - 1].station;
      const b = tr.stops[i].station;
      const key = `${a}|${b}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      const pa = coords.get(a)!;
      const pb = coords.get(b)!;
      const route = router.routeBetween(pa, pb, key);
      const straight = distM(pa, pb);
      if (!route) bad.push(`${key}: not connected`);
      else if (route.lengthM > 2.5 * straight + 3000) bad.push(`${key}: ${Math.round(route.lengthM)} m vs ${Math.round(straight)} m`);
    }
  }
  assert.deepEqual(bad, []);
});

test('trains stay on the railway between stops (sampled at each leg midpoint)', () => {
  const off: string[] = [];
  for (const tr of trains) {
    const tl = stopTimeline(tr.stops);
    for (let i = 1; i < tr.stops.length; i++) {
      const t0 = tl[i - 1];
      const t1 = tl[i];
      if (t0 === null || t1 === null || t1 <= t0) continue;
      const mid = (t0 + t1) / 2;
      // Tunis is UTC+1: minute m of the Tunis day is 00:00Z + (m - 60) minutes.
      const at = new Date(Date.UTC(2026, 11, 11, 0, 0) + (mid - 60) * 60_000);
      const p = trainPositionNow(tr, 0, at, coords, router);
      if (!p) continue;
      const d = router.project(p)!.distM;
      if (d > 5) off.push(`${tr.id} ${tr.stops[i - 1].station}→${tr.stops[i].station}: ${Math.round(d)} m`);
    }
  }
  assert.deepEqual(off.slice(0, 10), []);
});
