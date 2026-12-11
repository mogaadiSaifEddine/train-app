import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Train } from '@/lib/data';
import type { LiveRecord } from '@/lib/live';
import { activeTrains } from '@/components/map/activeTrains';

// Tunis is UTC+1. 2026-12-11 is a Friday.
const tunis = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, 11, h - 1, m, 0));
};

const train: Train = {
  id: 'w-test',
  number: '9-1',
  name: 'test',
  family: 'L9',
  days: 'daily',
  dayNote: '',
  stops: [
    { station: 'A', time: '08:00' },
    { station: 'B', time: '08:30' },
    { station: 'C', time: '09:00' },
  ],
};

const coords = new Map<string, [number, number]>([
  ['A', [36.0, 10.0]],
  ['B', [36.0, 10.5]],
  ['C', [36.0, 11.0]],
]);

test('a running train gets an interpolated position and the stops it is between', () => {
  const [a] = activeTrains([train], [], false, tunis('08:15'), coords);
  assert.ok(a, 'train should be active at 08:15');
  assert.equal(a.from.station, 'A');
  assert.equal(a.to.station, 'B');
  assert.ok(Math.abs(a.position[1] - 10.25) < 1e-9, `lon should be halfway, got ${a.position[1]}`);
  assert.equal(a.delayMin, null);
});

test('trains that have not started or have finished are not shown', () => {
  assert.equal(activeTrains([train], [], false, tunis('07:50'), coords).length, 0);
  assert.equal(activeTrains([train], [], false, tunis('09:10'), coords).length, 0);
});

test('a fresh live delay shifts the train later on the map', () => {
  const live: LiveRecord[] = [{ num: '9-1', curFr: 'A', nextFr: 'B', delay: 20, status: null, id: 'x' }];
  // At 08:10 an undelayed train is 10 minutes into its run. With a 20-minute delay it is still before A.
  assert.equal(activeTrains([train], live, true, tunis('08:10'), coords).length, 0);
  const [a] = activeTrains([train], live, true, tunis('08:25'), coords);
  assert.ok(a, 'delayed train should be running at 08:25');
  assert.equal(a.delayMin, 20);
});

test('stale live data is ignored for positions', () => {
  const live: LiveRecord[] = [{ num: '9-1', curFr: 'A', nextFr: 'B', delay: 20, status: null, id: 'x' }];
  assert.equal(activeTrains([train], live, false, tunis('08:10'), coords).length, 1);
});

test('trains without enough timed stops or coordinates are skipped', () => {
  const noCoords = new Map<string, [number, number]>();
  assert.equal(activeTrains([train], [], false, tunis('08:15'), noCoords).length, 0);
  const oneStop: Train = { ...train, stops: [{ station: 'A', time: '08:00' }] };
  assert.equal(activeTrains([oneStop], [], false, tunis('08:00'), coords).length, 0);
});
