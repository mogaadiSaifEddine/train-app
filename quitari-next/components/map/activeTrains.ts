// Works out which trains are running now and where, for the map. Pure: the caller passes
// the clock, live records and station coordinates.

import type { Stop, Train } from '@/lib/data';
import { getLiveDelayForTrain, stopTimeline, trainPositionNow, tunisMinuteOfDay, type LiveRecord } from '@/lib/live';
import { runsOnWeekday, tunisWeekday } from '@/lib/alert';
import type { RailRouter } from '@/lib/rail';

export type ActiveTrain = {
  train: Train;
  position: [number, number];
  /** Delay from fresh live data, or null when the position is schedule-only. */
  delayMin: number | null;
  /** The stops the train is currently between. */
  from: Stop;
  to: Stop;
};

const DAY_OFFSETS = [-1440, 0, 1440];

/**
 * Trains whose scheduled span (plus live delay) contains the current Tunis time and that
 * have coordinates for the estimated position. A train that has not started or has finished is left out.
 * With a rail router, positions follow the track between stops.
 */
export function activeTrains(
  trains: Train[],
  live: LiveRecord[],
  fresh: boolean,
  now: Date,
  stationCoords: Map<string, [number, number]>,
  rail?: RailRouter | null,
): ActiveTrain[] {
  const weekday = tunisWeekday(now);
  const nowMin = tunisMinuteOfDay(now);
  const out: ActiveTrain[] = [];

  for (const train of trains) {
    if (!runsOnWeekday(train.days, weekday)) continue;
    const timeline = stopTimeline(train.stops);
    const times = timeline.filter((t): t is number => t !== null);
    if (times.length < 2) continue;
    const first = times[0];
    const last = times[times.length - 1];
    const mid = (first + last) / 2;
    const delay = getLiveDelayForTrain(train, live, now, fresh);
    const delayMin = delay ? delay.delayMin : 0;

    // Choose the day offset whose clock time is closest to the train's span, as trainPositionNow does.
    const clock = DAY_OFFSETS.map((k) => nowMin + k).reduce((best, c) => (Math.abs(c - mid) < Math.abs(best - mid) ? c : best));
    const t = clock - delayMin;
    if (t < first || t > last) continue;

    const position = trainPositionNow(train, delayMin, now, stationCoords, rail);
    if (!position) continue;

    let fromIdx = 0;
    for (let i = 0; i < timeline.length; i++) {
      const ti = timeline[i];
      if (ti !== null && ti <= t) fromIdx = i;
    }
    let toIdx = train.stops.length - 1;
    for (let i = 0; i < timeline.length; i++) {
      const ti = timeline[i];
      if (ti !== null && ti >= t) {
        toIdx = i;
        break;
      }
    }
    out.push({
      train,
      position,
      delayMin: delay ? delay.delayMin : null,
      from: train.stops[fromIdx],
      to: train.stops[Math.max(toIdx, fromIdx)],
    });
  }
  return out;
}
