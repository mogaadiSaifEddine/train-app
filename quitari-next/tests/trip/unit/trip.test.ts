import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { groupStations, findGroupByStation, type Station, type StationGroup, type Train, type Days } from '@/lib/data';
import { dayMatch, planTrips, stopMinutes, type Trip } from '@/lib/trip';
import { formatClock, parseSelection, splitDuration, tunisDateTime } from '@/lib/trip/time';

// Weekday numbers: 0 = Sunday. 2024-01-01 was a Monday.
const MON = 1;
const SAT = 6;
const SUN = 0;

function train(id: string, days: Days, stops: [string, string][]): Train {
  return {
    id,
    number: id,
    name: id,
    family: 'T',
    days,
    dayNote: '',
    stops: stops.map(([station, time]) => ({ station, time })),
  };
}

function group(id: string, city: string, names: string[]): StationGroup {
  const variants = names.map((name) => ({ name, city, variant: name, lat: 36, lon: 10, approx: false }));
  return { id, city, variants, lat: 36, lon: 10 };
}

const A = group('a', 'Alpha', ['Alpha Départ']);
const B = group('b', 'Beta', ['Beta Départ']);

function times(trips: Trip[]) {
  return trips.map((t) => t.legs.map((l) => `${l.train.id}:${l.depTime}-${l.arrTime}`).join(' + '));
}

test('dayMatch covers every day code', () => {
  assert.equal(dayMatch('daily', SUN), 'yes');
  assert.equal(dayMatch('weekdays', MON), 'yes');
  assert.equal(dayMatch('weekdays', SAT), 'no');
  assert.equal(dayMatch('weekdays', SUN), 'no');
  assert.equal(dayMatch('except_sun_holidays', SAT), 'yes');
  assert.equal(dayMatch('except_sun_holidays', SUN), 'no');
  assert.equal(dayMatch('sat', SAT), 'yes');
  assert.equal(dayMatch('sat', MON), 'no');
  assert.equal(dayMatch('sun', SUN), 'yes');
  assert.equal(dayMatch('sun', MON), 'no');
  assert.equal(dayMatch('unknown', MON), 'unknown');
});

test('stopMinutes adds a day after midnight and keeps null for bad times', () => {
  const stops = [
    { station: 'A', time: '23:50' },
    { station: 'B', time: '00:20' },
    { station: 'C', time: '??' },
    { station: 'D', time: '01:05' },
  ];
  assert.deepEqual(stopMinutes(stops), [1430, 1460, null, 1505]);
});

test('parseSelection gives the weekday and minute of day for a Tunis wall-clock choice', () => {
  assert.deepEqual(parseSelection('2024-01-01', '07:30'), { weekday: MON, minuteOfDay: 450 });
  assert.equal(parseSelection('2024-13-01', '07:30'), null);
  assert.equal(parseSelection('2024-01-01', '25:00'), null);
  assert.equal(parseSelection('', ''), null);
});

test('tunisDateTime reads the Africa/Tunis calendar (UTC+1)', () => {
  assert.deepEqual(tunisDateTime(new Date('2026-12-11T08:30:00Z')), { date: '2026-12-11', time: '09:30' });
  // Just before Tunis midnight, the date is still the previous day in UTC.
  assert.deepEqual(tunisDateTime(new Date('2026-12-10T23:30:00Z')), { date: '2026-12-11', time: '00:30' });
});

test('formatClock wraps past midnight and splitDuration gives hours and minutes', () => {
  assert.equal(formatClock(1505), '01:05');
  assert.equal(formatClock(7 * 60 + 25), '07:25');
  assert.deepEqual(splitDuration(165), { h: 2, m: 45 });
});

test('direct trips: from and to set, next departures only, sorted by time', () => {
  const trains = [
    train('t1', 'daily', [['Alpha Départ', '07:25'], ['Beta Départ', '10:10']]),
    train('t2', 'daily', [['Alpha Départ', '06:00'], ['Beta Départ', '08:00']]),
    train('t3', 'daily', [['Beta Départ', '07:00'], ['Alpha Départ', '09:00']]), // wrong direction
    train('t4', 'daily', [['Alpha Départ', '08:40'], ['Beta Départ', '11:00']]),
  ];
  const trips = planTrips({ trains, from: A, to: B, weekday: MON, minuteOfDay: 7 * 60 });
  assert.deepEqual(times(trips), ['t1:07:25-10:10', 't4:08:40-11:00']);
  assert.equal(trips[0].durationMin, 165);
  assert.equal(trips[0].hasUnknownDays, false);
});

test('day filter removes trains that do not run on the chosen weekday', () => {
  const trains = [
    train('wk', 'weekdays', [['Alpha Départ', '07:00'], ['Beta Départ', '08:00']]),
    train('sat', 'sat', [['Alpha Départ', '07:10'], ['Beta Départ', '08:10']]),
  ];
  assert.deepEqual(times(planTrips({ trains, from: A, to: B, weekday: MON, minuteOfDay: 0 })), ['wk:07:00-08:00']);
  assert.deepEqual(times(planTrips({ trains, from: A, to: B, weekday: SAT, minuteOfDay: 0 })), ['sat:07:10-08:10']);
  assert.deepEqual(times(planTrips({ trains, from: A, to: B, weekday: SUN, minuteOfDay: 0 })), []);
});

test('unknown days are kept and flagged', () => {
  const trains = [train('odd', 'unknown', [['Alpha Départ', '07:00'], ['Beta Départ', '08:00']])];
  const trips = planTrips({ trains, from: A, to: B, weekday: MON, minuteOfDay: 0 });
  assert.equal(trips.length, 1);
  assert.equal(trips[0].hasUnknownDays, true);
});

test('only from lists departures to the train terminus', () => {
  const trains = [
    train('t1', 'daily', [['Alpha Départ', '07:25'], ['Beta Départ', '10:10'], ['Xi Gare', '11:00']]),
    train('t2', 'daily', [['Beta Départ', '07:00'], ['Xi Gare', '09:00']]),
  ];
  const trips = planTrips({ trains, from: A, to: null, weekday: MON, minuteOfDay: 0 });
  assert.deepEqual(times(trips), ['t1:07:25-11:00']);
});

test('only to lists arrivals from the train origin', () => {
  const trains = [
    train('t1', 'daily', [['Alpha Départ', '07:25'], ['Beta Départ', '10:10']]),
    train('t2', 'daily', [['Xi Gare', '07:00'], ['Beta Départ', '09:00']]),
  ];
  const trips = planTrips({ trains, from: null, to: B, weekday: MON, minuteOfDay: 0 });
  assert.deepEqual(times(trips), ['t2:07:00-09:00', 't1:07:25-10:10']);
});

test('no endpoints lists every train from its first stop to its last', () => {
  const trains = [
    train('t1', 'daily', [['Alpha Départ', '07:25'], ['Beta Départ', '10:10']]),
    train('t2', 'daily', [['Xi Gare', '06:00'], ['Beta Départ', '09:00'], ['Alpha Départ', '12:00']]),
  ];
  const trips = planTrips({ trains, from: null, to: null, weekday: MON, minuteOfDay: 0 });
  assert.deepEqual(times(trips), ['t2:06:00-12:00', 't1:07:25-10:10']);
});

test('one-change routes: connection window is 5 to 120 minutes', () => {
  const trains = [
    train('first', 'daily', [['Alpha Départ', '08:00'], ['Xi Gare', '08:30']]),
    train('good', 'daily', [['Xi Gare', '08:40'], ['Beta Départ', '09:30']]), // 10 min change: ok
    train('tooQuick', 'daily', [['Xi Gare', '08:33'], ['Beta Départ', '09:10']]), // 3 min: rejected
    train('tooLate', 'daily', [['Xi Gare', '11:00'], ['Beta Départ', '12:00']]), // 150 min: rejected
  ];
  const trips = planTrips({ trains, from: A, to: B, weekday: MON, minuteOfDay: 7 * 60 });
  assert.deepEqual(times(trips), ['first:08:00-08:30 + good:08:40-09:30']);
  assert.equal(trips[0].legs.length, 2);
  assert.equal(trips[0].durationMin, 90);
});

test('one-change routes never reuse the same train twice', () => {
  const trains = [train('loop', 'daily', [['Alpha Départ', '08:00'], ['Xi Gare', '08:30'], ['Beta Départ', '09:30']])];
  const trips = planTrips({ trains, from: A, to: B, weekday: MON, minuteOfDay: 0 });
  // The direct trip is listed. A second leg from the same train as a "change" is not.
  assert.deepEqual(times(trips), ['loop:08:00-09:30']);
});

test('the example from FEEDBACK is found in the real data: Tunis to Sousse Départ at 07:00', () => {
  const stations = JSON.parse(readFileSync(resolve(process.cwd(), 'public/data/stations.json'), 'utf8'))
    .stations as Station[];
  const timetable = JSON.parse(readFileSync(resolve(process.cwd(), 'public/data/timetable.json'), 'utf8'))
    .trains as Train[];
  const groups = groupStations(stations);
  const from = findGroupByStation(groups, 'Tunis');
  const to = findGroupByStation(groups, 'Sousse Départ');
  assert.ok(from && to, 'Tunis and Sousse groups exist');

  // 2024-01-01 is a Monday. The FEEDBACK trip runs daily.
  const trips = planTrips({ trains: timetable, from, to, weekday: MON, minuteOfDay: 7 * 60 });
  assert.ok(trips.length >= 3, `expected at least 3 results, got ${trips.length}`);
  const example = trips.find((t) => t.legs[0].depTime === '07:25' && t.legs[0].arrTime === '10:10');
  assert.ok(example, 'the 07:25 to 10:10 trip is listed');
  assert.equal(example!.legs[0].train.number, '5-13/57');
  // Results are sorted by departure time and all start at or after 07:00.
  for (let k = 1; k < trips.length; k++) assert.ok(trips[k].depMin >= trips[k - 1].depMin);
  assert.ok(trips.every((t) => t.depMin >= 420));
});
