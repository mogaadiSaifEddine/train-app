import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Train } from '@/lib/data';
import { trainNumberMatches } from '@/lib/data';
import { getLiveDelayForTrain, isTrainLiveConfirmed, type LiveRecord } from '@/lib/live';

// Caveat: live code 0005076 decodes to "5/76" (see normalizeTrainNumber), so the number
// matches timetable train 5/76. The record below comes from a different station pair,
// KERKER to SOUSSE, so the stop-name check in matchingRecords must reject it. A number
// match alone must never produce live data.
const train576: Train = {
  id: 'w-t5-76-test',
  number: '5/76',
  name: '5/76 — Gabès → Tunis',
  family: 'L5',
  days: 'daily',
  dayNote: '',
  stops: [
    { station: 'Gabes', time: '00:05' },
    { station: 'Ghraiba', time: '01:22' },
    { station: 'Sfax Arrivée', time: '02:16' },
  ],
};

const record: LiveRecord = {
  num: '0005076',
  curFr: 'KERKER',
  nextFr: 'SOUSSE',
  delay: 83,
  status: 'EN_ROUTE',
  id: 'x',
};

test('live 0005076 matches train 5/76 by number', () => {
  assert.equal(trainNumberMatches(record.num ?? '', train576.number), true);
});

test('a number match without a stop match gives no live delay or confirmation', () => {
  const now = new Date('2026-12-11T00:30:00Z');
  assert.equal(getLiveDelayForTrain(train576, [record], now, true), null);
  assert.equal(isTrainLiveConfirmed(train576, [record], true), false);
});
