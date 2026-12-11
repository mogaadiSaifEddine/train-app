import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupStations, type Station, type Train } from '@/lib/data';
import { buildBoard, dayStatus, groupStationNames, pickStopIndex, timeToMinute, tunisClock } from '@/lib/board';

const station = (name: string, city: string, variant: string): Station => ({
  name,
  city,
  variant,
  lat: 35.8,
  lon: 10.6,
  approx: false,
});

const stations: Station[] = [
  station('Sousse Arrivée', 'Sousse', 'Arrivée'),
  station('Sousse Départ', 'Sousse', 'Départ'),
  station('Tunis', 'Tunis', ''),
  station('Sfax Départ', 'Sfax', 'Départ'),
  station('Gafsa', 'Gafsa', ''),
];
const groups = groupStations(stations);
const sousse = groups.find((g) => g.city === 'Sousse')!;

const train = (id: string, number: string, days: Train['days'], stops: [string, string][]): Train => ({
  id,
  number,
  name: `${number} — test`,
  family: 'L5',
  days,
  dayNote: days === 'unknown' ? '(nuit)' : '',
  stops: stops.map(([s, time]) => ({ station: s, time })),
});

// 2026-12-11 is a Friday. 08:00 UTC is 09:00 in Africa/Tunis (UTC+1, no DST).
const FRIDAY_0900_TUNIS = new Date('2026-12-11T08:00:00Z');
const SATURDAY_0900_TUNIS = new Date('2026-12-12T08:00:00Z');
const NO_LIVE = { live: [], fresh: false };

test('tunisClock reads the Tunis weekday and minute, not the machine zone', () => {
  assert.deepEqual(tunisClock(FRIDAY_0900_TUNIS), { minuteOfDay: 540, weekday: 5 });
  // 23:30 UTC on Thursday is 00:30 Friday in Tunis.
  assert.deepEqual(tunisClock(new Date('2026-12-10T23:30:00Z')), { minuteOfDay: 30, weekday: 5 });
});

test('timeToMinute accepts HH:MM only', () => {
  assert.equal(timeToMinute('07:25'), 445);
  assert.equal(timeToMinute('7:05'), 425);
  assert.equal(timeToMinute('24:00'), null);
  assert.equal(timeToMinute('nope'), null);
});

test('dayStatus maps each day code to the weekday', () => {
  assert.equal(dayStatus('daily', 0), 'runs');
  assert.equal(dayStatus('weekdays', 5), 'runs');
  assert.equal(dayStatus('weekdays', 6), 'no');
  assert.equal(dayStatus('except_sun_holidays', 0), 'no');
  assert.equal(dayStatus('except_sun_holidays', 3), 'runs');
  assert.equal(dayStatus('sat', 6), 'runs');
  assert.equal(dayStatus('sat', 5), 'no');
  assert.equal(dayStatus('sun', 0), 'runs');
  assert.equal(dayStatus('sun', 1), 'no');
  assert.equal(dayStatus('unknown', 2), 'uncertain');
});

test('pickStopIndex uses any variant of the city and respects direction', () => {
  const names = groupStationNames(sousse);
  const t = train('a', '1', 'daily', [
    ['Tunis', '07:00'],
    ['Sousse Arrivée', '08:00'],
    ['Sousse Départ', '08:10'],
    ['Sfax Départ', '09:00'],
  ]);
  // Departures: the last city stop that has a following stop (Sousse Départ, index 2).
  assert.equal(pickStopIndex(t, names, 'departures'), 2);
  // Arrivals: the first city stop after the origin (Sousse Arrivée, index 1).
  assert.equal(pickStopIndex(t, names, 'arrivals'), 1);
  // A train whose only city stop is the last one does not depart from the city.
  const ends = train('b', '2', 'daily', [
    ['Tunis', '07:00'],
    ['Sousse Arrivée', '08:00'],
  ]);
  assert.equal(pickStopIndex(ends, names, 'departures'), null);
  // A train that starts in the city does not arrive there.
  const starts = train('c', '3', 'daily', [
    ['Sousse Départ', '08:00'],
    ['Sfax Départ', '09:00'],
  ]);
  assert.equal(pickStopIndex(starts, names, 'arrivals'), null);
});

test('buildBoard returns the next five departures sorted by time, from now on', () => {
  const trains = [
    train('t1', '1', 'daily', [['Sousse Départ', '08:50'], ['Tunis', '10:00']]),
    train('t2', '2', 'daily', [['Sousse Départ', '09:30'], ['Sfax Départ', '11:00']]),
    train('t3', '3', 'daily', [['Sousse Départ', '09:00'], ['Tunis', '10:30']]),
    train('t4', '4', 'daily', [['Sousse Départ', '09:10'], ['Tunis', '10:40']]),
    train('t5', '5', 'daily', [['Sousse Départ', '09:20'], ['Tunis', '10:50']]),
    train('t6', '6', 'daily', [['Sousse Départ', '09:40'], ['Tunis', '11:50']]),
    train('t7', '7', 'daily', [['Sousse Départ', '12:00'], ['Tunis', '13:00']]),
  ];
  const rows = buildBoard({ trains, group: sousse, mode: 'departures', now: FRIDAY_0900_TUNIS, ...NO_LIVE });
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((r) => r.time),
    ['09:00', '09:10', '09:20', '09:30', '09:40'],
  );
  // Departures show the final stop as the destination.
  assert.equal(rows[0].station, 'Tunis');
  assert.equal(rows[1].station, 'Tunis');
  assert.equal(rows[3].station, 'Sfax Départ');
});

test('buildBoard skips trains that do not run on this weekday', () => {
  const trains = [
    train('w', 'W', 'weekdays', [['Sousse Départ', '09:30'], ['Tunis', '10:30']]),
    train('s', 'S', 'sat', [['Sousse Départ', '09:31'], ['Tunis', '10:31']]),
    train('d', 'D', 'daily', [['Sousse Départ', '09:32'], ['Tunis', '10:32']]),
  ];
  const friday = buildBoard({ trains, group: sousse, mode: 'departures', now: FRIDAY_0900_TUNIS, ...NO_LIVE });
  assert.deepEqual(friday.map((r) => r.number), ['W', 'D']);
  const saturday = buildBoard({ trains, group: sousse, mode: 'departures', now: SATURDAY_0900_TUNIS, ...NO_LIVE });
  assert.deepEqual(saturday.map((r) => r.number), ['S', 'D']);
});

test('buildBoard keeps trains with unknown day codes but marks them uncertain', () => {
  const trains = [train('u', 'U', 'unknown', [['Sousse Départ', '09:30'], ['Tunis', '10:30']])];
  const rows = buildBoard({ trains, group: sousse, mode: 'departures', now: FRIDAY_0900_TUNIS, ...NO_LIVE });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].days, 'uncertain');
  assert.equal(rows[0].dayNote, '(nuit)');
});

test('buildBoard returns an empty list when no more trains run today', () => {
  const trains = [train('t1', '1', 'daily', [['Sousse Départ', '08:00'], ['Tunis', '09:00']])];
  const rows = buildBoard({ trains, group: sousse, mode: 'departures', now: FRIDAY_0900_TUNIS, ...NO_LIVE });
  assert.deepEqual(rows, []);
});

test('buildBoard arrivals show the origin and only trains that stop at the city', () => {
  const trains = [
    train('a1', '10', 'daily', [['Tunis', '09:40'], ['Sousse Arrivée', '10:30'], ['Sfax Départ', '11:30']]),
    train('a2', '11', 'daily', [['Tunis', '09:20'], ['Sfax Départ', '11:30']]),
  ];
  const rows = buildBoard({ trains, group: sousse, mode: 'arrivals', now: FRIDAY_0900_TUNIS, ...NO_LIVE });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].number, '10');
  assert.equal(rows[0].time, '10:30');
  assert.equal(rows[0].station, 'Tunis');
});

test('buildBoard adds live delay only when fresh live data confirms the train', () => {
  const trains = [train('t1', '185', 'daily', [['Sousse Départ', '09:30'], ['Tunis', '10:30']])];
  const live = [{ num: '185', curFr: 'SOUSSE DÉPART', nextFr: 'TUNIS', delay: 7, status: null, id: null }];
  const withLive = buildBoard({ trains, group: sousse, mode: 'departures', now: FRIDAY_0900_TUNIS, live, fresh: true });
  assert.equal(withLive[0].live, true);
  assert.equal(withLive[0].delayMin, 7);
  const stale = buildBoard({ trains, group: sousse, mode: 'departures', now: FRIDAY_0900_TUNIS, live, fresh: false });
  assert.equal(stale[0].live, false);
  assert.equal(stale[0].delayMin, null);
});
