import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeTrainNumber, trainNumberMatches, type Train } from '@/lib/data';

// The 7-digit live code AABBCCC decodes to line AA (omitted when "00"), BB and CCC.
// This rule is inferred from 13 live samples. The "00" rule rests on 6 of them.
// TA and TM codes cannot be matched: the timetable has no TA entries.
const decodeCases: [string, string][] = [
  ['0005073', '5/73'],
  ['0006065', '6/65'],
  ['0006076', '6/76'],
  ['0512079', '5-12/79'],
  ['0510061', '5-10/61'],
  ['0522085', '5-22/85'],
  ['0608069', '6-8/69'],
  ['0513057', '5-13/57'],
  ['1305072', '13-5/72'],
  ['0015077', '15/77'],
  ['0005087', '5/87'],
  ['0005076', '5/76'],
];

test('seven-digit live codes decode to the timetable number form', () => {
  for (const [live, expected] of decodeCases) {
    assert.equal(normalizeTrainNumber(live), expected, live);
  }
});

test('the day code on a timetable number is still removed', () => {
  assert.equal(normalizeTrainNumber('5-12/79(A)'), '5-12/79');
  assert.equal(trainNumberMatches('0512079', '5-12/79(A)'), true);
});

test('plain numbers keep the legacy rule', () => {
  assert.equal(trainNumberMatches('185', '185'), true);
  assert.equal(trainNumberMatches('0185', '185'), true);
  assert.equal(normalizeTrainNumber(' 0185 '), '185');
});

test('TA codes are not decoded and match no timetable number', () => {
  const trains = JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'data', 'timetable.json'), 'utf8'),
  ).trains as Train[];
  for (const train of trains) {
    assert.equal(trainNumberMatches('00TA014', train.number), false, train.number);
  }
});

test('0015078 decodes to 15/78, which has no timetable entry', () => {
  assert.equal(normalizeTrainNumber('0015078'), '15/78');
  const trains = JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'data', 'timetable.json'), 'utf8'),
  ).trains as Train[];
  assert.equal(
    trains.some((t) => trainNumberMatches('0015078', t.number)),
    false,
  );
});
