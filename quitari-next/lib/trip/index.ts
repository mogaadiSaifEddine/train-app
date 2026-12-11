// Trip planner logic. Pure functions only: no React, no fetch, no clock reads.
// Times are absolute minutes from midnight of the chosen service day. A train that
// passes midnight adds 1440 per wrap, the same convention as lib/live.

import { normalizeText, type Days, type StationGroup, type Stop, type Train } from '@/lib/data';

export type DayMatch = 'yes' | 'no' | 'unknown';

/** Whether a train runs on a weekday (0 = Sunday). Public holidays are not in the data, so they are not checked. */
export function dayMatch(days: Days, weekday: number): DayMatch {
  switch (days) {
    case 'daily':
      return 'yes';
    case 'weekdays':
      return weekday >= 1 && weekday <= 5 ? 'yes' : 'no';
    case 'except_sun_holidays':
      return weekday !== 0 ? 'yes' : 'no';
    case 'sat':
      return weekday === 6 ? 'yes' : 'no';
    case 'sun':
      return weekday === 0 ? 'yes' : 'no';
    default:
      return 'unknown';
  }
}

/** Absolute minutes for each stop, or null when the time is not "HH:MM". */
export function stopMinutes(stops: Stop[]): (number | null)[] {
  const out: (number | null)[] = [];
  let day = 0;
  let prev: number | null = null;
  for (const stop of stops) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(stop.time.trim());
    if (!m) {
      out.push(null);
      continue;
    }
    const raw = Number(m[1]) * 60 + Number(m[2]);
    if (prev !== null && raw < prev) day += 1;
    prev = raw;
    out.push(raw + day * 1440);
  }
  return out;
}

/** Normalised station names for a city group, used for matching train stops. */
export function groupNames(group: StationGroup): Set<string> {
  return new Set(group.variants.map((v) => normalizeText(v.name)));
}

export type Leg = {
  train: Train;
  fromIndex: number;
  toIndex: number;
  fromName: string;
  toName: string;
  depTime: string; // "HH:MM" as written in the timetable
  arrTime: string;
  depMin: number;
  arrMin: number;
};

export type Trip = {
  legs: Leg[];
  depMin: number;
  arrMin: number;
  durationMin: number;
  hasUnknownDays: boolean;
};

/** Endpoint filters as sets of normalised station names. null means "any station". */
type Endpoints = { from: Set<string> | null; to: Set<string> | null };

type Prepared = {
  train: Train;
  dm: DayMatch;
  names: string[];
  times: (number | null)[];
};

const MIN_CHANGE_MIN = 5;
const MAX_WAIT_MIN = 120;
const MAX_TRANSFER_RESULTS = 200;

function prepare(trains: Train[], weekday: number): Prepared[] {
  const out: Prepared[] = [];
  for (const train of trains) {
    const dm = dayMatch(train.days, weekday);
    if (dm === 'no') continue;
    out.push({
      train,
      dm,
      names: train.stops.map((s) => normalizeText(s.station)),
      times: stopMinutes(train.stops),
    });
  }
  return out;
}

function makeLeg(p: Prepared, i: number, j: number): Leg | null {
  const depMin = p.times[i];
  const arrMin = p.times[j];
  if (depMin === null || arrMin === null || arrMin < depMin) return null;
  return {
    train: p.train,
    fromIndex: i,
    toIndex: j,
    fromName: p.train.stops[i].station,
    toName: p.train.stops[j].station,
    depTime: p.train.stops[i].time,
    arrTime: p.train.stops[j].time,
    depMin,
    arrMin,
  };
}

/**
 * Last stop of the run of consecutive stops in the destination city that starts at `start`.
 * A city can have several stations on one line (for example Sousse Arrivée and Sousse Départ).
 * Taking the end of the run gives the stop where the train leaves the city, as the
 * timetable shows it.
 */
function destinationRunEnd(names: string[], set: Set<string>, start: number): number {
  let k = start;
  while (k + 1 < names.length && set.has(names[k + 1])) k++;
  return k;
}

/** The leg of a train between the endpoints, or null when the train does not serve them in order. */
function findLeg(p: Prepared, ep: Endpoints): Leg | null {
  const last = p.names.length - 1;
  let i = 0;
  if (ep.from) {
    i = p.names.findIndex((n) => ep.from!.has(n));
    if (i < 0) return null;
  }
  let j = last;
  if (ep.to) {
    j = -1;
    for (let k = i + 1; k <= last; k++) {
      if (ep.to.has(p.names[k])) {
        j = destinationRunEnd(p.names, ep.to, k);
        break;
      }
    }
    if (j < 0) return null;
  }
  if (j <= i) return null;
  return makeLeg(p, i, j);
}

function directTrips(prepared: Prepared[], ep: Endpoints, minuteOfDay: number): Trip[] {
  const out: Trip[] = [];
  for (const p of prepared) {
    const leg = findLeg(p, ep);
    if (!leg || leg.depMin < minuteOfDay) continue;
    out.push({
      legs: [leg],
      depMin: leg.depMin,
      arrMin: leg.arrMin,
      durationMin: leg.arrMin - leg.depMin,
      hasUnknownDays: p.dm === 'unknown',
    });
  }
  return out;
}

/**
 * Trips with one change. The first train leaves from the origin group and reaches a station
 * that is in neither group. The second train leaves from that same station (matched by name)
 * after a change of 5 to 120 minutes and reaches the destination group.
 */
function transferTrips(prepared: Prepared[], ep: Endpoints, minuteOfDay: number): Trip[] {
  if (!ep.from || !ep.to) return [];
  const fromSet = ep.from;
  const toSet = ep.to;
  // Positions of each station name per train, so the change station is found without rescanning.
  const indexByTrain = prepared.map((p) => {
    const map = new Map<string, number[]>();
    p.names.forEach((n, k) => {
      const list = map.get(n);
      if (list) list.push(k);
      else map.set(n, [k]);
    });
    return map;
  });
  const seen = new Set<string>();
  const out: Trip[] = [];

  for (let a = 0; a < prepared.length; a++) {
    const p1 = prepared[a];
    const i = p1.names.findIndex((n) => fromSet.has(n));
    if (i < 0) continue;
    const startMin = p1.times[i];
    if (startMin === null || startMin < minuteOfDay) continue;
    for (let j = i + 1; j < p1.names.length; j++) {
      const change = p1.names[j];
      if (toSet.has(change) || fromSet.has(change)) continue;
      const leg1 = makeLeg(p1, i, j);
      if (!leg1) continue;
      for (let b = 0; b < prepared.length; b++) {
        if (b === a) continue;
        const starts = indexByTrain[b].get(change);
        if (!starts) continue;
        const p2 = prepared[b];
        for (const k of starts) {
          const dep2 = p2.times[k];
          if (dep2 === null) continue;
          const wait = dep2 - leg1.arrMin;
          if (wait < MIN_CHANGE_MIN || wait > MAX_WAIT_MIN) continue;
          let m = -1;
          for (let x = k + 1; x < p2.names.length; x++) {
            if (toSet.has(p2.names[x])) {
              m = destinationRunEnd(p2.names, toSet, x);
              break;
            }
          }
          if (m < 0) continue;
          const leg2 = makeLeg(p2, k, m);
          if (!leg2) continue;
          const key = `${leg1.train.id}|${leg1.fromIndex}|${leg1.toIndex}|${leg2.train.id}|${leg2.depMin}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            legs: [leg1, leg2],
            depMin: leg1.depMin,
            arrMin: leg2.arrMin,
            durationMin: leg2.arrMin - leg1.depMin,
            hasUnknownDays: p1.dm === 'unknown' || p2.dm === 'unknown',
          });
          break; // the earliest change for this pair of trains is enough
        }
      }
    }
  }
  out.sort((x, y) => x.arrMin - y.arrMin);
  return out.slice(0, MAX_TRANSFER_RESULTS);
}

export type PlanInput = {
  trains: Train[];
  from: StationGroup | null;
  to: StationGroup | null;
  weekday: number;
  minuteOfDay: number;
};

/**
 * Departures for a search, sorted by departure time. Empty from/to means any station.
 * Both set gives direct trains plus one-change routes. Trains that do not run on the
 * chosen weekday are left out. Trains with unknown days are kept and flagged.
 */
export function planTrips(input: PlanInput): Trip[] {
  const ep: Endpoints = {
    from: input.from ? groupNames(input.from) : null,
    to: input.to ? groupNames(input.to) : null,
  };
  const prepared = prepare(input.trains, input.weekday);
  const direct = directTrips(prepared, ep, input.minuteOfDay);
  const transfers = transferTrips(prepared, ep, input.minuteOfDay);
  return [...direct, ...transfers].sort((a, b) => a.depMin - b.depMin || a.arrMin - b.arrMin);
}
