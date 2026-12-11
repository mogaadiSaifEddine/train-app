// Rail network geometry, shared by the build script (scripts/build-rail.ts) and the map.
// The network is the track from OpenStreetMap: `nodes` are [lat, lon] points, each `ways`
// entry is a main-line track as a list of node indices, and `service` holds crossovers,
// sidings and yard tracks. Ways that meet share a node index. Routing uses every track;
// projection (moving a point onto the track) and drawing use main-line tracks only.
// Everything here is pure, so it runs the same in Node and in the browser.

export type LatLon = [number, number];
export type RailNetwork = { nodes: LatLon[]; ways: number[][]; service?: number[][] };

/** A point on the network: on the segment from node `a` to node `b`, a fraction `t` along it. */
export type TrackPoint = { a: number; b: number; t: number; point: LatLon; distM: number };

/** A route along the track, with cumulative lengths in metres (same length as `pts`). */
export type TrackRoute = { pts: LatLon[]; cum: number[]; lengthM: number };

const EARTH_R = 6371000;
const RAD = Math.PI / 180;
const CELL_DEG = 0.02; // about 2 km
const MAX_SEARCH_RINGS = 15; // about 30 km
/** Parallel tracks (double line) within this distance are all tried when routing. */
export const PARALLEL_TRACK_M = 40;
/** Routing cost factor for service track (sidings, yards, crossovers), so routes keep to the main line where they can. */
export const SERVICE_TRACK_COST = 4;

export function distM(p: LatLon, q: LatLon): number {
  const dLat = (q[0] - p[0]) * RAD;
  const dLon = (q[1] - p[1]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * RAD) * Math.cos(q[0] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Closest point to p on segment a-b, using a local flat projection around p. */
export function projectOnSegment(p: LatLon, a: LatLon, b: LatLon): { t: number; point: LatLon; distM: number } {
  const k = Math.cos(p[0] * RAD);
  const ax = (a[1] - p[1]) * k;
  const ay = a[0] - p[0];
  const bx = (b[1] - p[1]) * k;
  const by = b[0] - p[0];
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : -(ax * dx + ay * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point: LatLon = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { t, point, distM: distM(p, point) };
}

type Edge = { to: number; w: number };

/** Graph and spatial index over a network. Build once, then project and route many times. */
export class RailRouter {
  readonly net: RailNetwork;
  private adj: Edge[][];
  private grid = new Map<string, [number, number][]>(); // cell -> segments [a, b]
  private routeCache = new Map<string, TrackRoute | null>();

  constructor(net: RailNetwork) {
    this.net = net;
    this.adj = net.nodes.map(() => []);
    const seen = new Set<string>();
    const mainCount = net.ways.length;
    const all = [...net.ways, ...(net.service ?? [])];
    for (let wi = 0; wi < all.length; wi++) {
      const way = all[wi];
      for (let i = 1; i < way.length; i++) {
        const a = way[i - 1];
        const b = way[i];
        if (a === b) continue;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        // Route cost only; route lengths are measured again from the geometry in makeRoute.
        const w = distM(net.nodes[a], net.nodes[b]) * (wi < mainCount ? 1 : SERVICE_TRACK_COST);
        this.adj[a].push({ to: b, w });
        this.adj[b].push({ to: a, w });
        if (wi < mainCount) this.indexSegment(a, b);
      }
    }
  }

  private cellKey(i: number, j: number): string {
    return `${i}:${j}`;
  }

  private indexSegment(a: number, b: number) {
    const pa = this.net.nodes[a];
    const pb = this.net.nodes[b];
    const i0 = Math.floor(Math.min(pa[0], pb[0]) / CELL_DEG);
    const i1 = Math.floor(Math.max(pa[0], pb[0]) / CELL_DEG);
    const j0 = Math.floor(Math.min(pa[1], pb[1]) / CELL_DEG);
    const j1 = Math.floor(Math.max(pa[1], pb[1]) / CELL_DEG);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const key = this.cellKey(i, j);
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, (list = []));
        list.push([a, b]);
      }
    }
  }

  /** Nearest point on main-line track, or null when nothing is within about 30 km. */
  project(p: LatLon): TrackPoint | null {
    const ci = Math.floor(p[0] / CELL_DEG);
    const cj = Math.floor(p[1] / CELL_DEG);
    let best: TrackPoint | null = null;
    for (let r = 0; r <= MAX_SEARCH_RINGS; r++) {
      for (let i = ci - r; i <= ci + r; i++) {
        for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue; // ring only
          const list = this.grid.get(this.cellKey(i, j));
          if (!list) continue;
          for (const [a, b] of list) {
            const pr = projectOnSegment(p, this.net.nodes[a], this.net.nodes[b]);
            if (!best || pr.distM < best.distM) best = { a, b, t: pr.t, point: pr.point, distM: pr.distM };
          }
        }
      }
      // Anything in ring r+1 is at least r cells away, so stop once the best is closer than that.
      const found = best as TrackPoint | null; // assigned inside the loops above; TS narrows it to null here
      if (found && found.distM < r * CELL_DEG * 111_000 * Math.cos(p[0] * RAD)) break;
    }
    return best;
  }

  /**
   * Shortest route along the track between two track points, or null when they are on
   * parts of the network that do not connect.
   */
  route(from: TrackPoint, to: TrackPoint): TrackRoute | null {
    const nodes = this.net.nodes;
    // Same segment: go straight along it.
    if ((from.a === to.a && from.b === to.b) || (from.a === to.b && from.b === to.a)) {
      return makeRoute([from.point, to.point]);
    }
    const n = nodes.length;
    const SRC = n;
    const DST = n + 1;
    const dist = new Float64Array(n + 2).fill(Infinity);
    const prev = new Int32Array(n + 2).fill(-1);
    const startEdges: Edge[] = [
      { to: from.a, w: distM(from.point, nodes[from.a]) },
      { to: from.b, w: distM(from.point, nodes[from.b]) },
    ];
    const endW = new Map<number, number>([
      [to.a, distM(nodes[to.a], to.point)],
      [to.b, distM(nodes[to.b], to.point)],
    ]);
    const heap = new MinHeap();
    dist[SRC] = 0;
    heap.push(0, SRC);
    while (heap.size > 0) {
      const [d, u] = heap.pop();
      if (d > dist[u]) continue;
      if (u === DST) break;
      const edges = u === SRC ? startEdges : this.adj[u];
      for (const e of edges) {
        const nd = d + e.w;
        if (nd < dist[e.to]) {
          dist[e.to] = nd;
          prev[e.to] = u;
          heap.push(nd, e.to);
        }
      }
      const ew = u < n ? endW.get(u) : undefined;
      if (ew !== undefined && d + ew < dist[DST]) {
        dist[DST] = d + ew;
        prev[DST] = u;
        heap.push(d + ew, DST);
      }
    }
    if (!Number.isFinite(dist[DST])) return null;
    const path: LatLon[] = [to.point];
    for (let u = prev[DST]; u !== SRC && u !== -1; u = prev[u]) path.push(nodes[u]);
    path.push(from.point);
    path.reverse();
    return makeRoute(path);
  }

  /**
   * Track points for p on every track within `radiusM` of the nearest one, one per segment
   * group. On a double line the two tracks only connect at crossovers, so a station on one
   * track and the next station on the other would otherwise route a long way round.
   */
  projectAll(p: LatLon, radiusM: number = PARALLEL_TRACK_M): TrackPoint[] {
    const nearest = this.project(p);
    if (!nearest) return [];
    const limit = nearest.distM + radiusM;
    const ci = Math.floor(p[0] / CELL_DEG);
    const cj = Math.floor(p[1] / CELL_DEG);
    const found: TrackPoint[] = [];
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const [a, b] of this.grid.get(this.cellKey(i, j)) ?? []) {
          const pr = projectOnSegment(p, this.net.nodes[a], this.net.nodes[b]);
          if (pr.distM <= limit) found.push({ a, b, t: pr.t, point: pr.point, distM: pr.distM });
        }
      }
    }
    // Keep the closest point per track: drop a point on a segment that shares a node with
    // a closer one (same track). Parallel tracks a few metres apart share no node, so they stay.
    found.sort((x, y) => x.distM - y.distM);
    const out: TrackPoint[] = [];
    for (const f of found) {
      if (!out.some((o) => o.a === f.a || o.a === f.b || o.b === f.a || o.b === f.b)) out.push(f);
    }
    return out.slice(0, 4);
  }

  /**
   * Shortest route between two places along the track. Each place is tried on every
   * parallel track near it. Cached by key when one is given.
   */
  routeBetween(p: LatLon, q: LatLon, cacheKey?: string): TrackRoute | null {
    if (cacheKey && this.routeCache.has(cacheKey)) return this.routeCache.get(cacheKey) ?? null;
    let best: TrackRoute | null = null;
    for (const a of this.projectAll(p)) {
      for (const b of this.projectAll(q)) {
        const r = this.route(a, b);
        if (r && (!best || r.lengthM < best.lengthM)) best = r;
      }
    }
    if (cacheKey) this.routeCache.set(cacheKey, best);
    return best;
  }
}

export function makeRoute(pts: LatLon[]): TrackRoute {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distM(pts[i - 1], pts[i]));
  return { pts, cum, lengthM: cum[cum.length - 1] };
}

/** The point a fraction `frac` (0..1) of the way along a route, measured by distance. */
export function pointAlong(route: TrackRoute, frac: number): LatLon {
  const { pts, cum, lengthM } = route;
  if (pts.length === 1 || lengthM === 0) return pts[0];
  const target = Math.max(0, Math.min(1, frac)) * lengthM;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const f = seg === 0 ? 0 : (target - cum[lo]) / seg;
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f];
}

/** Distance from p to the nearest point of a route's polyline. */
export function distToRouteM(p: LatLon, route: TrackRoute): number {
  let best = Infinity;
  for (let i = 1; i < route.pts.length; i++) best = Math.min(best, projectOnSegment(p, route.pts[i - 1], route.pts[i]).distM);
  if (route.pts.length === 1) best = distM(p, route.pts[0]);
  return best;
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(k: number, v: number) {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(k);
    vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = k;
    vals[i] = v;
  }
  pop(): [number, number] {
    const keys = this.keys;
    const vals = this.vals;
    const topK = keys[0];
    const topV = vals[0];
    const lastK = keys.pop() as number;
    const lastV = vals.pop() as number;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lastK) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = lastK;
      vals[i] = lastV;
    }
    return [topK, topV];
  }
}
