import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createThrottle } from '@/lib/server/throttle';
import { createTtlCache } from '@/lib/server/cache';
import { isValidTrainId, detailsUrl } from '@/lib/server/sncft';
import { openMeteoUrl, parseWeatherCoords, toWeatherResponse } from '@/lib/server/weather';
import { requireArray, UpstreamError } from '@/lib/server/upstream';

test('throttle starts each task at least the gap after the previous start', async () => {
  let clock = 0;
  const starts: number[] = [];
  const throttle = createThrottle({
    gapMs: 1100,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  await Promise.all([
    throttle(async () => {
      starts.push(clock);
      return 1;
    }),
    throttle(async () => {
      starts.push(clock);
      return 2;
    }),
    throttle(async () => {
      starts.push(clock);
      return 3;
    }),
  ]);
  assert.deepEqual(starts, [0, 1100, 2200]);
});

test('throttle keeps running after a failed task', async () => {
  let clock = 0;
  const throttle = createThrottle({ gapMs: 10, now: () => clock, sleep: async (ms) => void (clock += ms) });
  await assert.rejects(throttle(async () => Promise.reject(new Error('boom'))));
  assert.equal(await throttle(async () => 'ok'), 'ok');
});

test('ttl cache expires entries and evicts the oldest when full', () => {
  let clock = 0;
  const cache = createTtlCache<string>({ ttlMs: 1000, maxSize: 2, now: () => clock });
  cache.set('a', 'A');
  clock = 999;
  assert.equal(cache.get('a'), 'A');
  clock = 1000;
  assert.equal(cache.get('a'), undefined);

  clock = 0;
  cache.set('b', 'B');
  cache.set('c', 'C');
  cache.set('d', 'D');
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('c'), 'C');
  assert.equal(cache.get('d'), 'D');
  assert.equal(cache.size, 2);
});

test('parseWeatherCoords rounds to two decimals and rejects bad input', () => {
  assert.deepEqual(parseWeatherCoords(new URLSearchParams('lat=36.80651&lon=10.18249')), { lat: 36.81, lon: 10.18 });
  assert.equal(parseWeatherCoords(new URLSearchParams('lat=abc&lon=10')), null);
  assert.equal(parseWeatherCoords(new URLSearchParams('lat=91&lon=10')), null);
  assert.equal(parseWeatherCoords(new URLSearchParams('lat=36')), null);
  assert.equal(parseWeatherCoords(new URLSearchParams('lat=&lon=10')), null);
});

test('openMeteoUrl asks for current temperature and humidity in local time', () => {
  const url = new URL(openMeteoUrl(36.81, 10.18));
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('current'), 'temperature_2m,relative_humidity_2m');
  assert.equal(url.searchParams.get('timezone'), 'auto');
});

test('toWeatherResponse maps the Open-Meteo payload and keeps the attribution', () => {
  const res = toWeatherResponse({
    current: { time: '2026-12-11T12:00', temperature_2m: 17.4, relative_humidity_2m: 62 },
  });
  assert.deepEqual(res, {
    temperature_c: 17.4,
    humidity: 62,
    time: '2026-12-11T12:00',
    attribution: 'Open-Meteo (CC BY 4.0)',
  });
  assert.equal(toWeatherResponse({ current: { relative_humidity_2m: 60 } }), null);
  assert.equal(toWeatherResponse({})?.temperature_c, undefined);
});

test('isValidTrainId accepts digits only', () => {
  assert.equal(isValidTrainId('12345'), true);
  assert.equal(isValidTrainId('12a'), false);
  assert.equal(isValidTrainId('1 2'), false);
  assert.equal(isValidTrainId(''), false);
  assert.equal(isValidTrainId(null), false);
  assert.equal(detailsUrl('42'), 'https://www.sncft.com.tn/wp-content/plugins/sncft-live-tracker/details.php?id=42');
});

test('requireArray rejects non-array upstream bodies', () => {
  assert.deepEqual(requireArray([{ a: 1 }]), [{ a: 1 }]);
  assert.throws(() => requireArray({ error: 'x' }), UpstreamError);
});
