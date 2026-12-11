import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Train } from '@/lib/data';
import type { LiveRecord } from '@/lib/live';
import {
  ALERT_LEAD_MIN,
  buildCrossingAlerts,
  fillTemplate,
  formatClock,
  nearestGroupId,
  newAlerts,
  runsOnWeekday,
  tunisWeekday,
  type CrossingAlert,
} from '@/lib/alert';

// Tunis is UTC+1 with no DST. 2026-12-11 is a Friday (weekday 5).
const tunis = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, 11, h - 1, m, 0));
};

const tunisTrain: Train = {
  id: 'w-t5-13-57',
  number: '5-13/57',
  name: '5-13/57 — Tunis → Tozeur',
  family: 'L5',
  days: 'daily',
  dayNote: '',
  stops: [
    { station: 'Tunis', time: '07:25' },
    { station: 'Hammam Lif', time: '07:54' },
    { station: 'Grombalia', time: '08:19' },
  ],
};

const watched = ['Tunis'];

test('formatClock wraps into a 24-hour clock', () => {
  assert.equal(formatClock(7 * 60 + 25), '07:25');
  assert.equal(formatClock(1440 + 1), '00:01');
  assert.equal(formatClock(-1), '23:59');
});

test('tunisWeekday uses the Tunis calendar day', () => {
  assert.equal(tunisWeekday(tunis('07:21')), 5);
  // 23:30 UTC on Friday is 00:30 on Saturday in Tunis, so the zone offset is applied.
  assert.equal(tunisWeekday(new Date(Date.UTC(2026, 11, 11, 23, 30))), 6);
});

test('runsOnWeekday follows the day codes', () => {
  assert.equal(runsOnWeekday('daily', 0), true);
  assert.equal(runsOnWeekday('weekdays', 6), false);
  assert.equal(runsOnWeekday('weekdays', 5), true);
  assert.equal(runsOnWeekday('except_sun_holidays', 0), false);
  assert.equal(runsOnWeekday('sat', 6), true);
  assert.equal(runsOnWeekday('sun', 1), false);
  assert.equal(runsOnWeekday('unknown', 3), true);
});

test('a train 4 minutes away is announced in schedule mode with the scheduled clock', () => {
  const alerts = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live: [], fresh: false, now: tunis('07:21') });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].minutesUntil, 4);
  assert.equal(alerts[0].predictedClock, '07:25');
  assert.equal(alerts[0].station, 'Tunis');
  assert.equal(alerts[0].mode, 'schedule');
  assert.equal(alerts[0].trainNumber, '5-13/57');
});

test('nothing is announced outside the lead window', () => {
  const early = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live: [], fresh: false, now: tunis('07:10') });
  const late = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live: [], fresh: false, now: tunis('07:26') });
  assert.equal(early.length, 0, 'more than the lead window away');
  assert.equal(late.length, 0, 'already past the station');
  assert.equal(ALERT_LEAD_MIN, 5);
});

test('the lead window includes exactly ALERT_LEAD_MIN minutes', () => {
  const edge = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live: [], fresh: false, now: tunis('07:20') });
  assert.equal(edge.length, 1);
  assert.equal(edge[0].minutesUntil, 5);
});

test('other stations and unrelated trains are ignored', () => {
  const none = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: ['Sousse Départ'], live: [], fresh: false, now: tunis('07:21') });
  assert.equal(none.length, 0);
  const sunday = { ...tunisTrain, id: 'sun', days: 'sun' as const };
  const notToday = buildCrossingAlerts({ trains: [sunday], watchedNames: watched, live: [], fresh: false, now: tunis('07:21') });
  assert.equal(notToday.length, 0, 'a Sunday-only train does not run on a Friday');
});

test('fresh live delay moves the predicted arrival and marks live mode', () => {
  const live: LiveRecord[] = [
    { num: '5-13/57', curFr: 'Tunis', nextFr: 'Hammam Lif', delay: -2, status: null, id: 'x' },
  ];
  // Scheduled 07:25, delay -2 => predicted 07:23. At 07:19 that is 4 minutes away.
  const alerts = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live, fresh: true, now: tunis('07:19') });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].mode, 'live');
  assert.equal(alerts[0].predictedClock, '07:23');
  assert.equal(alerts[0].minutesUntil, 4);
});

test('stale live data falls back to the schedule even when a delay record exists', () => {
  const live: LiveRecord[] = [
    { num: '5-13/57', curFr: 'Tunis', nextFr: 'Hammam Lif', delay: 15, status: null, id: 'x' },
  ];
  const alerts = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live, fresh: false, now: tunis('07:21') });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].mode, 'schedule');
  assert.equal(alerts[0].predictedClock, '07:25');
});

test('alerts already announced are filtered out, and keys are stable across refreshes', () => {
  const first = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live: [], fresh: false, now: tunis('07:21') });
  const later = buildCrossingAlerts({ trains: [tunisTrain], watchedNames: watched, live: [], fresh: false, now: tunis('07:22') });
  assert.equal(first[0].key, later[0].key);
  const announced = new Set(first.map((a) => a.key));
  assert.deepEqual(newAlerts(later, announced), []);
  const other: CrossingAlert = { ...first[0], key: 'other' };
  assert.deepEqual(newAlerts([other], announced), [other]);
});

test('fillTemplate replaces named placeholders and leaves unknown ones', () => {
  assert.equal(fillTemplate('قطار خلال {minutes} دقيقة {x}', { minutes: 3 }), 'قطار خلال 3 دقيقة {x}');
});

test('nearestGroupId picks the closest city group to a GPS fix', () => {
  const groups = [
    { id: 'tunis', city: 'Tunis', variants: [], lat: 36.8, lon: 10.18 },
    { id: 'sfax', city: 'Sfax', variants: [], lat: 34.74, lon: 10.76 },
  ];
  assert.equal(nearestGroupId(groups, 36.81, 10.19), 'tunis');
  assert.equal(nearestGroupId(groups, 34.7, 10.7), 'sfax');
  assert.equal(nearestGroupId([], 36.8, 10.2), null);
});
