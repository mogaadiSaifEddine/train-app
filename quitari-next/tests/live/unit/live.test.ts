import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Train } from '@/lib/data';
import {
  getLiveDelayForTrain,
  haversineM,
  isLiveDataFresh,
  isTrainLiveConfirmed,
  snapToNearestTrack,
  stopTimeline,
  toLiveRecords,
  trainPositionNow,
  type LiveRecord,
} from '@/lib/live';

// Tunis local time is UTC+1 with no DST: 06:10Z is 07:10 in Tunis.
const at = (iso: string) => new Date(iso);

const train: Train = {
  id: 'w-test-1',
  number: '5-13/57',
  name: '5-13/57 — Tunis → Tozeur',
  family: 'L5',
  days: 'daily',
  dayNote: '',
  stops: [
    { station: 'Tunis', time: '07:00' },
    { station: 'Hammam Lif', time: '07:30' },
  ],
};

const live = (over: Partial<LiveRecord> = {}): LiveRecord => ({
  num: '05-13/57',
  curFr: 'Tunis',
  nextFr: 'Hammam Lif',
  delay: 5,
  status: 'en route',
  id: '1',
  ...over,
});

test('haversineM gives the straight-line distance between Tunis and Sousse (about 116 km; the rail route is longer)', () => {
  const d = haversineM([36.8065, 10.1815], [35.8256, 10.6369]);
  assert.ok(d > 112_000 && d < 120_000, `distance was ${d}`);
  assert.equal(Math.round(haversineM([36.8, 10.2], [36.8, 10.2])), 0);
});

test('isLiveDataFresh uses a 90 second window and needs ok and records', () => {
  const t0 = 1_000_000;
  const base = { ok: true, count: 3, lastOkAt: t0 };
  assert.equal(isLiveDataFresh(base, t0 + 89_000), true);
  assert.equal(isLiveDataFresh(base, t0 + 91_000), false);
  assert.equal(isLiveDataFresh({ ...base, count: 0 }, t0 + 1), false);
  assert.equal(isLiveDataFresh({ ...base, ok: false }, t0 + 1), false);
  assert.equal(isLiveDataFresh({ ...base, lastOkAt: null }, t0 + 1), false);
});

test('getLiveDelayForTrain matches by number and stop, and needs fresh data', () => {
  const now = at('2026-12-11T06:10:00Z'); // 07:10 Tunis
  assert.deepEqual(getLiveDelayForTrain(train, [live()], now, true), { delayMin: 5 });
  assert.equal(getLiveDelayForTrain(train, [live()], now, false), null);
  assert.equal(getLiveDelayForTrain(train, [live({ num: '5-13/58' })], now, true), null);
  assert.equal(getLiveDelayForTrain(train, [live({ curFr: 'Bardo', nextFr: 'Mannouba' })], now, true), null);
  assert.equal(getLiveDelayForTrain(train, [live({ delay: null })], now, true), null);
});

test('getLiveDelayForTrain expires at last stop + delay + 10 min', () => {
  // Last stop 07:30 with delay 5 gives a limit of 07:45 Tunis (06:45Z).
  assert.notEqual(getLiveDelayForTrain(train, [live()], at('2026-12-11T06:45:00Z'), true), null);
  assert.equal(getLiveDelayForTrain(train, [live()], at('2026-12-11T06:45:30Z'), true), null);
});

test('stop matching ignores case and accents', () => {
  const t: Train = {
    ...train,
    stops: [
      { station: 'Bir Bou Regba', time: '07:00' },
      { station: 'Enfidha', time: '07:30' },
    ],
  };
  const now = at('2026-12-11T06:10:00Z');
  assert.equal(isTrainLiveConfirmed(t, [live({ curFr: 'BIR BOU REGBA', nextFr: null })], true), true);
  assert.notEqual(getLiveDelayForTrain(t, [live({ curFr: 'bir bou regba', nextFr: null })], now, true), null);
});

test('isTrainLiveConfirmed requires fresh data and a match', () => {
  assert.equal(isTrainLiveConfirmed(train, [live()], true), true);
  assert.equal(isTrainLiveConfirmed(train, [live()], false), false);
  assert.equal(isTrainLiveConfirmed(train, [live({ num: '99' })], true), false);
});

test('stopTimeline adds a day when the clock wraps past midnight', () => {
  const tl = stopTimeline([
    { station: 'A', time: '23:50' },
    { station: 'B', time: '00:20' },
  ]);
  assert.deepEqual(tl, [1430, 1460]);
});

const coords = new Map<string, [number, number]>([
  ['Tunis', [36.8, 10.2]],
  ['Hammam Lif', [36.7, 10.3]],
]);

test('trainPositionNow interpolates at the midpoint', () => {
  const pos = trainPositionNow(train, 0, at('2026-12-11T06:15:00Z'), coords); // 07:15 Tunis
  assert.ok(pos);
  assert.ok(Math.abs(pos[0] - 36.75) < 1e-9);
  assert.ok(Math.abs(pos[1] - 10.25) < 1e-9);
});

test('trainPositionNow shifts the clock back by the delay', () => {
  // 07:15 minus a 15 minute delay is 07:00, the first stop.
  assert.deepEqual(trainPositionNow(train, 15, at('2026-12-11T06:15:00Z'), coords), [36.8, 10.2]);
});

test('trainPositionNow handles a train that passes midnight', () => {
  const night: Train = {
    ...train,
    stops: [
      { station: 'Tunis', time: '23:50' },
      { station: 'Hammam Lif', time: '00:30' },
    ],
  };
  // 00:05 Tunis is 15 minutes into a 40 minute run: 15/40 of the way.
  const pos = trainPositionNow(night, 0, at('2026-12-10T23:05:00Z'), coords);
  assert.ok(pos);
  assert.ok(Math.abs(pos[0] - (36.8 - 0.1 * (15 / 40))) < 1e-9);
});

test('trainPositionNow clamps to the endpoints outside the schedule', () => {
  assert.deepEqual(trainPositionNow(train, 0, at('2026-12-11T05:00:00Z'), coords), [36.8, 10.2]);
  assert.deepEqual(trainPositionNow(train, 0, at('2026-12-11T08:00:00Z'), coords), [36.7, 10.3]);
});

test('trainPositionNow returns null when no stop has coordinates', () => {
  assert.equal(trainPositionNow(train, 0, at('2026-12-11T06:15:00Z'), new Map()), null);
});

const rail = [{ id: '1', name: 'L 1', pts: [[36.8, 10.18], [36.9, 10.3]] as [number, number][] }];

test('snapToNearestTrack snaps within 3000 m and leaves farther points alone', () => {
  assert.deepEqual(snapToNearestTrack(36.809, 10.18, rail), [36.8, 10.18]); // about 1 km away
  assert.deepEqual(snapToNearestTrack(36.845, 10.18, rail), [36.845, 10.18]); // about 5 km away
  assert.deepEqual(snapToNearestTrack(36.84, 10.18, rail), [36.84, 10.18]); // about 4.4 km away
});

test('toLiveRecords tolerates bad payloads', () => {
  assert.deepEqual(toLiveRecords({ error: 'x' }), []);
  assert.deepEqual(toLiveRecords(null), []);
  const [rec] = toLiveRecords([{ num: 12, curFr: 'Tunis', delay: '4' }, 'junk']);
  assert.deepEqual(rec, { num: '12', curFr: 'Tunis', nextFr: null, delay: 4, status: null, id: null });
});
