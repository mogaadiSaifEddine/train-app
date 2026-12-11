import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findGroupByStation,
  groupStations,
  normalizeTrainNumber,
  parseDays,
  searchGroups,
  trainNumberMatches,
  type Station,
  type Train,
} from '@/lib/data';

const dataDir = join(process.cwd(), 'public', 'data');
const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(dataDir, name), 'utf8')) as T;

const sample = (name: string, city: string, variant: string, lat: number, lon: number, approx = false): Station => ({
  name,
  city,
  variant,
  lat,
  lon,
  approx,
});

test('groupStations puts every Sousse variant under one city and keeps each station', () => {
  const stations: Station[] = [
    sample('Sousse Arrivée', 'Sousse', 'Arrivée', 35.82853, 10.60592),
    sample('Sousse Départ', 'Sousse', 'Départ', 35.82853, 10.60592),
    sample('Sousse Bab Jedid', 'Sousse', 'Bab Jedid', 35.823063, 10.6415928),
    sample('Sousse Médina', 'Sousse', 'Médina', 35.8313, 10.6318),
    sample('Tozeur', 'Tozeur', '', 33.92464, 8.13391),
  ];
  const groups = groupStations(stations);
  assert.equal(groups.length, 2);
  const sousse = groups.find((g) => g.city === 'Sousse');
  assert.ok(sousse, 'Sousse group exists');
  assert.equal(sousse.variants.length, 4);
  assert.equal(sousse.id, 'sousse');
  assert.equal(sousse.cityAr, 'سوسة');
  assert.equal(findGroupByStation(groups, 'Sousse Départ')?.city, 'Sousse');
  assert.equal(findGroupByStation(groups, 'Nowhere'), undefined);
});

test('groupStations keeps all 170 stations from the extracted data', () => {
  const stations = readJson<{ stations: Station[] }>('stations.json').stations;
  const groups = groupStations(stations);
  const kept = groups.reduce((n, g) => n + g.variants.length, 0);
  assert.equal(kept, stations.length);
  assert.equal(stations.length, 170);
});

test('parseDays reads calendars from the parentheses in a train name', () => {
  assert.equal(parseDays('5-13/57 — Tunis → Tozeur'), 'daily');
  assert.equal(parseDays('5-12/79(A) — Tunis → Sousse (sauf dim. et fêtes)'), 'except_sun_holidays');
  assert.equal(parseDays('1/25(D) — Tunis → Bizerte (lun. au ven. hors fériés)'), 'weekdays');
  assert.equal(parseDays('1/10(B) — Bizerte → Tunis (dim. et fêtes)'), 'sun');
  assert.equal(parseDays('5/97 — Tunis → Gabès (nuit)'), 'unknown');
  assert.equal(parseDays('TM1(A) — Tunis → Annaba (lun/mer/ven)'), 'unknown');
});

test('normalizeTrainNumber strips leading zeros and the day code', () => {
  assert.equal(normalizeTrainNumber('05-13/57'), '5-13/57');
  assert.equal(normalizeTrainNumber('5-12/79(A)'), '5-12/79');
  assert.equal(normalizeTrainNumber('007'), '7');
  assert.equal(normalizeTrainNumber('0'), '0');
});

test('trainNumberMatches is exact after normalisation', () => {
  assert.equal(trainNumberMatches('07', '7'), true);
  assert.equal(trainNumberMatches('5-13/57', '05-13/57'), true);
  assert.equal(trainNumberMatches('1', '12'), false);
  assert.equal(trainNumberMatches('21', '2'), false);
  assert.equal(trainNumberMatches('', '1'), false);
});

test('searchGroups is accent-insensitive and matches French and Arabic names', () => {
  const stations = [
    sample('Le Kef', 'Le Kef', '', 36.1, 8.7),
    sample('Kalaâ Kebira', 'Kalaâ Kebira', '', 35.8, 10.5),
    sample('Sousse Départ', 'Sousse', 'Départ', 35.8, 10.6),
  ];
  const groups = groupStations(stations);
  assert.equal(searchGroups(groups, 'kef', 'fr')[0]?.city, 'Le Kef');
  assert.equal(searchGroups(groups, 'KALAA', 'fr')[0]?.city, 'Kalaâ Kebira');
  assert.equal(searchGroups(groups, 'سوسة', 'ar')[0]?.city, 'Sousse');
  assert.equal(searchGroups(groups, 'الكاف', 'ar')[0]?.city, 'Le Kef');
  assert.equal(searchGroups(groups, 'depart', 'fr')[0]?.city, 'Sousse');
  assert.equal(searchGroups(groups, 'zzz', 'fr').length, 0);
  assert.equal(searchGroups(groups, '', 'fr').length, groups.length);
});

test('extracted timetable has 387 unique trains, all with known stations', () => {
  const trains = readJson<{ trains: Train[] }>('timetable.json').trains;
  const stationNames = new Set(readJson<{ stations: Station[] }>('stations.json').stations.map((s) => s.name));
  assert.equal(trains.length, 387);
  assert.equal(new Set(trains.map((t) => t.id)).size, trains.length);
  for (const train of trains) {
    assert.ok(train.stops.length >= 2, `${train.id} has at least two stops`);
    for (const stop of train.stops) {
      assert.match(stop.time, /^\d{2}:\d{2}$/);
      assert.ok(stationNames.has(stop.station), `${train.id}: unknown station ${stop.station}`);
    }
  }
});

test('extracted rail lines have unique ids and at least two points each', () => {
  const lines = readJson<{ lines: { id: string; pts: [number, number][] }[] }>('rail-lines.json').lines;
  assert.equal(lines.length, 26);
  assert.equal(new Set(lines.map((l) => l.id)).size, lines.length);
  for (const line of lines) assert.ok(line.pts.length >= 2, line.id);
});
