// Crossing-alert logic. Pure functions only: the screen supplies the clock, the live
// records and the watched station names, so every rule can be tested with fixed inputs.
// The alert is a safety aid. Its estimates are never presented as certain.

import type { Days, StationGroup, Train } from '@/lib/data';
import { normalizeText } from '@/lib/data';
import { haversineM } from '@/lib/geo';
import { getLiveDelayForTrain, stopTimeline, tunisMinuteOfDay, type LiveRecord } from '@/lib/live';

/** A train whose predicted arrival is within this many minutes is announced. */
export const ALERT_LEAD_MIN = 5;
/** Length of the minute-of-day wrap window, used to pick the right day for a clock time. */
export const MINUTES_PER_DAY = 1440;

export type AlertMode = 'live' | 'schedule';

/** A train that is about to reach the watched station. */
export type CrossingAlert = {
  /** Stable across refreshes: train id, station and scheduled minute. Used to announce once. */
  key: string;
  trainId: string;
  trainNumber: string;
  station: string;
  /** Minutes from now until the predicted arrival, rounded to a whole minute. */
  minutesUntil: number;
  /** Predicted arrival as "HH:MM" in Tunis time (scheduled time plus live delay). */
  predictedClock: string;
  mode: AlertMode;
};

/** Weekday in Tunis: 0 = Sunday ... 6 = Saturday. */
export function tunisWeekday(now: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Tunis', weekday: 'short' }).format(now);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}

/**
 * Whether a train runs on this weekday. Public holidays are not in the data, so
 * "except_sun_holidays" is treated as "not on Sunday". Unknown calendars are kept
 * (not hidden), because a missed alert is worse than an extra one.
 */
export function runsOnWeekday(days: Days, weekday: number): boolean {
  switch (days) {
    case 'daily':
      return true;
    case 'weekdays':
      return weekday >= 1 && weekday <= 5;
    case 'except_sun_holidays':
      return weekday !== 0;
    case 'sat':
      return weekday === 6;
    case 'sun':
      return weekday === 0;
    case 'unknown':
      return true;
  }
}

/** "HH:MM" for a minute-of-day value, wrapped into 00:00 to 23:59. */
export function formatClock(minutes: number): string {
  const m = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Candidate day offsets: the clock may be yesterday's, today's or tomorrow's relative to the train span. */
const DAY_OFFSETS = [-MINUTES_PER_DAY, 0, MINUTES_PER_DAY];

/** Name-level match: the watched station list contains this stop's station. */
export function isWatchedStation(stopName: string, watchedNames: string[]): boolean {
  const wanted = normalizeText(stopName);
  return watchedNames.some((n) => normalizeText(n) === wanted);
}

/**
 * Builds every alert that is inside the lead window right now. A train is included when
 * it runs today, stops at the watched station, and its predicted arrival (scheduled time
 * plus fresh live delay when available) is 0 to ALERT_LEAD_MIN minutes away.
 * Without fresh live data the schedule is used and the alert is marked as "schedule".
 */
export function buildCrossingAlerts(input: {
  trains: Train[];
  watchedNames: string[];
  live: LiveRecord[];
  fresh: boolean;
  now: Date;
}): CrossingAlert[] {
  const { trains, watchedNames, live, fresh, now } = input;
  if (watchedNames.length === 0) return [];
  const weekday = tunisWeekday(now);
  const nowMin = tunisMinuteOfDay(now);
  const alerts: CrossingAlert[] = [];

  for (const train of trains) {
    if (!runsOnWeekday(train.days, weekday)) continue;
    const timeline = stopTimeline(train.stops);
    const delay = getLiveDelayForTrain(train, live, now, fresh);
    const delayMin = delay ? delay.delayMin : 0;

    train.stops.forEach((stop, i) => {
      const scheduled = timeline[i];
      if (scheduled === null || !isWatchedStation(stop.station, watchedNames)) return;
      const predicted = scheduled + delayMin;
      for (const offset of DAY_OFFSETS) {
        const minutesUntil = predicted + offset - nowMin;
        if (minutesUntil >= 0 && minutesUntil <= ALERT_LEAD_MIN) {
          alerts.push({
            key: `${train.id}|${normalizeText(stop.station)}|${scheduled}`,
            trainId: train.id,
            trainNumber: train.number,
            station: stop.station,
            minutesUntil: Math.max(0, Math.round(minutesUntil)),
            predictedClock: formatClock(predicted),
            mode: delay ? 'live' : 'schedule',
          });
          break;
        }
      }
    });
  }
  return alerts.sort((a, b) => a.minutesUntil - b.minutesUntil);
}

/** The subset of alerts that have not been announced yet. Sound and vibration fire only for these. */
export function newAlerts(alerts: CrossingAlert[], announced: ReadonlySet<string>): CrossingAlert[] {
  return alerts.filter((a) => !announced.has(a.key));
}

/** Replaces {name} placeholders in a translated template. Unknown placeholders stay as they are. */
export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

/** Id of the station group closest to a GPS fix, or null when there are no groups. */
export function nearestGroupId(groups: StationGroup[], lat: number, lon: number): string | null {
  let best: StationGroup | null = null;
  let bestDist = Infinity;
  for (const g of groups) {
    const d = haversineM([lat, lon], [g.lat, g.lon]);
    if (d < bestDist) {
      bestDist = d;
      best = g;
    }
  }
  return best ? best.id : null;
}
