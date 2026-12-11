// Live SNCFT core: freshness, matching live records to timetable trains, estimated
// position, and track snapping. The pure functions here take explicit inputs so they
// can be tested with fixed clocks. The hook at the bottom polls our own proxy only.

import { useEffect, useState } from 'react';
import type { Train, Stop } from '@/lib/data';
import { normalizeText, trainNumberMatches } from '@/lib/data';
import type { RailLine } from '@/lib/data';
import { haversineM } from '@/lib/geo';
import { pointAlong, type RailRouter } from '@/lib/rail';

export { haversineM };

export type LiveRecord = {
  num: string | null;
  curFr: string | null;
  nextFr: string | null;
  delay: number | null;
  status: string | null;
  id: string | null;
};

export const LIVE_DATA_MAX_AGE_MS = 90_000;
export const MAX_STALE_DELAY_BUFFER_MIN = 10;
export const CONFIRM_PETITE_GARE_M = 3000;
export const TRACK_SNAP_M = 3000;
export const LIVE_POLL_MS = 30_000;
export const LIVE_ENDPOINT = '/api/sncft/live';

const TUNIS_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Tunis',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Fresh means the last successful response had records and is under 90 s old. */
export function isLiveDataFresh(state: { ok: boolean; count: number; lastOkAt: number | null }, now: number): boolean {
  return state.ok && state.count > 0 && state.lastOkAt !== null && now - state.lastOkAt < LIVE_DATA_MAX_AGE_MS;
}

/** Minutes since local midnight in Africa/Tunis, with fractional seconds. */
export function tunisMinuteOfDay(now: Date): number {
  const parts = TUNIS_TIME.formatToParts(now);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return pick('hour') * 60 + pick('minute') + (pick('second') + now.getMilliseconds() / 1000) / 60;
}

function parseHHMM(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Absolute minutes for each timed stop. A train that passes midnight has
 * clock times that go down, so each wrap adds a day (1440 minutes).
 */
export function stopTimeline(stops: Stop[]): (number | null)[] {
  const out: (number | null)[] = [];
  let day = 0;
  let prevRaw: number | null = null;
  for (const stop of stops) {
    const raw = parseHHMM(stop.time);
    if (raw === null) {
      out.push(null);
      continue;
    }
    if (prevRaw !== null && raw < prevRaw) day += 1;
    prevRaw = raw;
    out.push(raw + day * 1440);
  }
  return out;
}

/** Picks the day offset (-1, 0 or +1 days) that puts the clock nearest to the train's span. */
function nearestAbs(minuteOfDay: number, times: number[]): number {
  const first = times[0];
  const last = times[times.length - 1];
  const mid = (first + last) / 2;
  let best = minuteOfDay;
  for (const k of [-1440, 0, 1440]) {
    const candidate = minuteOfDay + k;
    if (Math.abs(candidate - mid) < Math.abs(best - mid)) best = candidate;
  }
  return best;
}

/** Live records for this train: same train number, and a current or next stop on its timetable. */
function matchingRecords(train: Train, live: LiveRecord[]): LiveRecord[] {
  const stopNames = new Set(train.stops.map((s) => normalizeText(s.station)));
  return live.filter((r) => {
    if (!trainNumberMatches(r.num ?? '', train.number)) return false;
    return [r.curFr, r.nextFr].some((name) => name !== null && stopNames.has(normalizeText(name)));
  });
}

/** True when fresh live data confirms this train: number match plus a stop match. */
export function isTrainLiveConfirmed(train: Train, live: LiveRecord[], fresh: boolean): boolean {
  if (!fresh) return false;
  return matchingRecords(train, live).length > 0;
}

/**
 * Delay in minutes for a train from fresh live data. Returns null when the data is not
 * fresh, when nothing matches, or when the last stop plus delay plus 10 minutes is already past.
 */
export function getLiveDelayForTrain(
  train: Train,
  live: LiveRecord[],
  now: Date,
  fresh: boolean,
): { delayMin: number } | null {
  if (!fresh) return null;
  const match = matchingRecords(train, live).find((r) => typeof r.delay === 'number' && Number.isFinite(r.delay));
  if (!match || match.delay === null) return null;
  const times = stopTimeline(train.stops).filter((t): t is number => t !== null);
  if (times.length === 0) return null;
  const nowAbs = nearestAbs(tunisMinuteOfDay(now), times);
  const lastStop = times[times.length - 1];
  if (nowAbs > lastStop + match.delay + MAX_STALE_DELAY_BUFFER_MIN) return null;
  return { delayMin: match.delay };
}

/**
 * Estimated [lat, lon] of the train now. The clock is shifted back by the delay, then the
 * position is interpolated between consecutive timed stops that have coordinates.
 * With a rail router the train moves along the track route between the two stops (the
 * same fraction of the route's length as of the time between them), so it is always on
 * the railway. Without one, or when the stops are not connected by track, it moves on the
 * straight line. Before the first or after the last stop, the endpoint is returned.
 */
export function trainPositionNow(
  train: Train,
  delayMin: number,
  now: Date,
  stationCoords: Map<string, [number, number]>,
  rail?: RailRouter | null,
): [number, number] | null {
  const timeline = stopTimeline(train.stops);
  const points: { t: number; c: [number, number]; name: string }[] = [];
  train.stops.forEach((stop, i) => {
    const t = timeline[i];
    const c = stationCoords.get(stop.station);
    if (t !== null && c) points.push({ t, c, name: stop.station });
  });
  if (points.length === 0) return null;

  const allTimes = timeline.filter((t): t is number => t !== null);
  const t = nearestAbs(tunisMinuteOfDay(now), allTimes) - delayMin;
  if (t <= points[0].t) return points[0].c;
  if (t >= points[points.length - 1].t) return points[points.length - 1].c;

  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k];
    const b = points[k + 1];
    if (t >= a.t && t <= b.t) {
      const frac = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      const route = rail ? rail.routeBetween(a.c, b.c, `${a.name}|${b.name}`) : null;
      if (route) return pointAlong(route, frac);
      return [a.c[0] + (b.c[0] - a.c[0]) * frac, a.c[1] + (b.c[1] - a.c[1]) * frac];
    }
  }
  return points[points.length - 1].c;
}

/** Moves a point onto the nearest rail polyline vertex when that vertex is within maxM. */
export function snapToNearestTrack(lat: number, lon: number, rail: RailLine[], maxM: number = TRACK_SNAP_M): [number, number] {
  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (const line of rail) {
    for (const pt of line.pts) {
      const d = haversineM([lat, lon], pt);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
      }
    }
  }
  if (best && bestDist <= maxM) return best;
  return [lat, lon];
}

/** Turns the upstream JSON into LiveRecords. Anything that is not an array gives no records. */
export function toLiveRecords(json: unknown): LiveRecord[] {
  if (!Array.isArray(json)) return [];
  const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  return json
    .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
    .map((o) => ({
      num: str(o.num),
      curFr: str(o.curFr),
      nextFr: str(o.nextFr),
      delay: num(o.delay),
      status: str(o.status),
      id: str(o.id),
    }));
}

type LiveState = { trains: LiveRecord[]; ok: boolean; count: number; lastOkAt: number | null; offline: boolean; now: number };

/**
 * Polls /api/sncft/live every 30 s. Polling pauses while the document is hidden and
 * resumes when it is visible again. When the network is down, the last good data is kept.
 */
export function useLiveTrains(): { trains: LiveRecord[]; ok: boolean; fresh: boolean; lastUpdated: number | null; offline: boolean } {
  const [state, setState] = useState<LiveState>({
    trains: [],
    ok: false,
    count: 0,
    lastOkAt: null,
    offline: false,
    now: 0,
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = async () => {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offline) {
        if (!cancelled) setState((s) => ({ ...s, ok: false, offline: true, now: Date.now() }));
        return;
      }
      try {
        const res = await fetch(LIVE_ENDPOINT, { cache: 'no-store' });
        if (!res.ok) throw new Error(`live ${res.status}`);
        const records = toLiveRecords(await res.json());
        if (cancelled) return;
        const at = Date.now();
        setState({ trains: records, ok: true, count: records.length, lastOkAt: at, offline: false, now: at });
      } catch {
        if (!cancelled) setState((s) => ({ ...s, ok: false, offline: false, now: Date.now() }));
      }
    };

    const start = () => {
      if (timer === null) timer = setInterval(poll, LIVE_POLL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        void poll();
        start();
      }
    };
    const onOnline = () => void poll();
    const clock = setInterval(() => {
      if (!cancelled) setState((s) => ({ ...s, now: Date.now() }));
    }, 5000);

    if (!document.hidden) {
      void poll();
      start();
    }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      stop();
      clearInterval(clock);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // `now` is refreshed every 5 s by the effect, so freshness is re-evaluated without reading the clock during render.
  const fresh = isLiveDataFresh({ ok: state.ok, count: state.count, lastOkAt: state.lastOkAt }, state.now);
  return { trains: state.trains, ok: state.ok, fresh, lastUpdated: state.lastOkAt, offline: state.offline };
}
