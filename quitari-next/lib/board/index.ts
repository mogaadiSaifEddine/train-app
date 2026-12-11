// Station board logic: which trains serve a city, whether they run on the given weekday,
// and the next few departures or arrivals in Tunis time. Pure functions only, so each
// one can be tested with a fixed clock.

import { normalizeText, type Days, type StationGroup, type Train } from '@/lib/data';
import { getLiveDelayForTrain, type LiveRecord } from '@/lib/live';

export const BOARD_ROWS = 5;

const TUNIS_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Tunis',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export type BoardMode = 'departures' | 'arrivals';

/** Current minute of the day and weekday (0 = Sunday) in Africa/Tunis. */
export type TunisClock = { minuteOfDay: number; weekday: number };

export type DayStatus = 'runs' | 'uncertain' | 'no';

export type BoardRow = {
  trainId: string;
  number: string;
  /** Scheduled time at this station, "HH:MM". */
  time: string;
  minute: number;
  /** Final stop for departures, first stop for arrivals (French station name). */
  station: string;
  days: DayStatus;
  dayNote: string;
  live: boolean;
  delayMin: number | null;
};

export type BuildBoardInput = {
  trains: Train[];
  group: StationGroup;
  mode: BoardMode;
  now: Date;
  live: LiveRecord[];
  fresh: boolean;
  limit?: number;
};

export function tunisClock(now: Date): TunisClock {
  const parts = TUNIS_CLOCK.formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = Number(pick('hour')) % 24;
  const minute = Number(pick('minute'));
  return { minuteOfDay: hour * 60 + minute, weekday: WEEKDAY_INDEX[pick('weekday')] ?? 0 };
}

/** "HH:MM" to minutes since midnight. Returns null for anything else. */
export function timeToMinute(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Whether a train runs on the given weekday. Public holidays are not in the data, so
 * "except Sundays and holidays" counts as running on every other day. Trains whose day
 * code was not recognised are "uncertain" and are shown with a note, not hidden.
 */
export function dayStatus(days: Days, weekday: number): DayStatus {
  switch (days) {
    case 'daily':
      return 'runs';
    case 'weekdays':
      return weekday >= 1 && weekday <= 5 ? 'runs' : 'no';
    case 'except_sun_holidays':
      return weekday !== 0 ? 'runs' : 'no';
    case 'sat':
      return weekday === 6 ? 'runs' : 'no';
    case 'sun':
      return weekday === 0 ? 'runs' : 'no';
    default:
      return 'uncertain';
  }
}

/** Normalised names of every station in a city group (all variants). */
export function groupStationNames(group: StationGroup): Set<string> {
  return new Set(group.variants.map((v) => normalizeText(v.name)));
}

/**
 * Index of the stop that represents the city on this train. For departures it is the last
 * city stop that is followed by another stop. For arrivals it is the first city stop after
 * the origin. Returns null when the train does not serve the city in that direction.
 */
export function pickStopIndex(train: Train, names: Set<string>, mode: BoardMode): number | null {
  const stops = train.stops;
  let found: number | null = null;
  if (mode === 'departures') {
    for (let i = 0; i < stops.length - 1; i++) {
      if (names.has(normalizeText(stops[i].station))) found = i;
    }
  } else {
    for (let i = 1; i < stops.length; i++) {
      if (names.has(normalizeText(stops[i].station))) {
        found = i;
        break;
      }
    }
  }
  return found;
}

/**
 * Rows for one city, sorted by scheduled time, starting from the current Tunis minute.
 * Returns an empty array when nothing is left today.
 */
export function buildBoard(input: BuildBoardInput): BoardRow[] {
  const names = groupStationNames(input.group);
  const clock = tunisClock(input.now);
  const limit = input.limit ?? BOARD_ROWS;
  const rows: BoardRow[] = [];

  for (const train of input.trains) {
    const days = dayStatus(train.days, clock.weekday);
    if (days === 'no') continue;

    const index = pickStopIndex(train, names, input.mode);
    if (index === null) continue;
    const stop = train.stops[index];
    const minute = timeToMinute(stop.time);
    if (minute === null || minute < clock.minuteOfDay) continue;

    const delay = getLiveDelayForTrain(train, input.live, input.now, input.fresh);
    const otherStop = input.mode === 'departures' ? train.stops[train.stops.length - 1] : train.stops[0];
    rows.push({
      trainId: train.id,
      number: train.number,
      time: stop.time.trim(),
      minute,
      station: otherStop.station,
      days,
      dayNote: train.dayNote,
      live: delay !== null,
      delayMin: delay ? delay.delayMin : null,
    });
  }

  rows.sort((a, b) => a.minute - b.minute || a.number.localeCompare(b.number));
  return rows.slice(0, limit);
}
