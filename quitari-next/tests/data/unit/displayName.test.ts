import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { displayName, hasArabicName, type Station, type Train } from '@/lib/data';

const dataDir = join(process.cwd(), 'public', 'data');
const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(dataDir, name), 'utf8')) as T;

// Every name a user can see: station names, city names, and every stop on every train.
function allDisplayedNames(): string[] {
  const stations = readJson<{ stations: Station[] }>('stations.json').stations;
  const trains = readJson<{ trains: Train[] }>('timetable.json').trains;
  const names = new Set<string>();
  for (const s of stations) {
    names.add(s.name);
    names.add(s.city);
  }
  for (const t of trains) for (const stop of t.stops) names.add(stop.station);
  return [...names].sort();
}

test('every station, city and stop name resolves to an Arabic display name', () => {
  const names = allDisplayedNames();
  assert.ok(names.length >= 170, `expected at least 170 names, found ${names.length}`);
  const missing = names.filter((n) => !hasArabicName(n));
  assert.deepEqual(missing, [], 'names without an Arabic entry in cityNames.ar.ts');
  for (const n of names) {
    assert.notEqual(displayName(n, 'ar'), '', n);
  }
});

test('Bougatfa resolves to its Arabic name', () => {
  assert.equal(displayName('Bougatfa', 'ar'), 'بوقطفة');
});

test('variant and uppercase SNCFT spellings resolve', () => {
  assert.equal(displayName('Sousse Départ', 'ar'), 'سوسة المغادرة');
  assert.equal(displayName('MANNOUBA', 'ar'), 'المنوبة');
  assert.equal(displayName('BOU SALEM', 'ar'), 'بو سالم');
});

test('French mode returns the raw name, and unknown names fall back to the raw name', () => {
  assert.equal(displayName('Bougatfa', 'fr'), 'Bougatfa');
  assert.equal(displayName('Nowhere Special', 'ar'), 'Nowhere Special');
  assert.equal(hasArabicName('Nowhere Special'), false);
});
