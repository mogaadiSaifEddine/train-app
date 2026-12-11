import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radioUrl, RADIO_HOSTS, RADIO_MAX_STATIONS, toRadioStations } from '@/app/api/radio/radio';
import {
  mawaqitSearchUrl,
  matchMosque,
  PRAYER_MATCH_THRESHOLD_M,
  toMawaqitMosques,
  toPrayerResponse,
} from '@/app/api/prayer/prayer';
import { registerSecretTap } from '@/components/more/version';

test('five taps within three seconds open the debug menu', () => {
  let taps: number[] = [];
  let result = { taps, open: false };
  for (const at of [1000, 1500, 2000, 2500]) {
    result = registerSecretTap(taps, at);
    taps = result.taps;
    assert.equal(result.open, false);
  }
  result = registerSecretTap(taps, 3000);
  assert.equal(result.open, true);
});

test('taps spread over more than three seconds do not open the debug menu', () => {
  let taps: number[] = [];
  let open = false;
  for (const at of [0, 1000, 2000, 3000, 4500]) {
    const r = registerSecretTap(taps, at);
    taps = r.taps;
    open = open || r.open;
  }
  assert.equal(open, false);
});

test('a slow tap restarts the count', () => {
  const r = registerSecretTap([0, 100, 200, 300], 10_000);
  assert.equal(r.open, false);
  assert.deepEqual(r.taps, [10_000]);
});

test('radioUrl asks radio-browser for Tunisian stations by clicks, limited to 150', () => {
  const url = radioUrl(RADIO_HOSTS[0]);
  assert.ok(url.startsWith('https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/TN?'));
  const qs = new URL(url).searchParams;
  assert.equal(qs.get('hidebroken'), 'true');
  assert.equal(qs.get('order'), 'clickcount');
  assert.equal(qs.get('reverse'), 'true');
  assert.equal(qs.get('limit'), String(RADIO_MAX_STATIONS));
  assert.equal(RADIO_HOSTS.length, 4);
});

test('toRadioStations keeps only named http(s) streams and caps the list', () => {
  const items: unknown[] = [
    { name: ' Mosaique FM ', url_resolved: 'https://stream.example/mosaique', country: 'Tunisia', favicon: 'https://x.example/a.png', clickcount: 9 },
    { name: '', url_resolved: 'https://stream.example/noname' },
    { name: 'No url' },
    { name: 'Bad scheme', url_resolved: 'javascript:alert(1)' },
    { name: 'Bad favicon', url_resolved: 'https://stream.example/b', favicon: 'data:image/png;base64,AAAA' },
    null,
    'text',
  ];
  const out = toRadioStations(items);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    name: 'Mosaique FM',
    url_resolved: 'https://stream.example/mosaique',
    country: 'Tunisia',
    favicon: 'https://x.example/a.png',
    clickcount: 9,
  });
  assert.equal(out[1].favicon, '');
  assert.equal(out[1].clickcount, 0);

  const many = Array.from({ length: 200 }, (_, i) => ({ name: `R${i}`, url_resolved: `https://s.example/${i}` }));
  assert.equal(toRadioStations(many).length, RADIO_MAX_STATIONS);
});

test('mawaqit search URL carries the coordinates and Arabic locale', () => {
  const url = new URL(mawaqitSearchUrl(35.828, 10.606));
  assert.equal(url.origin + url.pathname, 'https://mawaqit.net/api/2.0/mosque/search');
  assert.equal(url.searchParams.get('lat'), '35.828');
  assert.equal(url.searchParams.get('lon'), '10.606');
  assert.equal(url.searchParams.get('locale'), 'ar');
  assert.equal(url.searchParams.get('limit'), '50');
});

test('toMawaqitMosques accepts an array or { mosques } and skips entries without coordinates', () => {
  const entry = { name: 'Mosquée A', latitude: '35.8', longitude: '10.6', times: ['05:00', '12:30', '15:45', '18:10', '19:40'] };
  assert.equal(toMawaqitMosques([entry, { name: 'no coords' }]).length, 1);
  assert.equal(toMawaqitMosques({ mosques: [entry] }).length, 1);
  assert.equal(toMawaqitMosques({ nope: true }).length, 0);
});

test('matchMosque picks the nearest mosque within 500 m and nothing beyond', () => {
  const near = { name: 'Near', lat: 35.8, lon: 10.6, times: [] };
  const far = { name: 'Far', lat: 35.8, lon: 10.61, times: [] }; // about 900 m east
  const origin = { lat: 35.8, lon: 10.6 };
  const hit = matchMosque(origin, [far, near]);
  assert.equal(hit?.mosque.name, 'Near');
  assert.ok((hit?.distanceM ?? Infinity) <= PRAYER_MATCH_THRESHOLD_M);
  assert.equal(matchMosque({ lat: 35.8, lon: 10.62 }, [far]), null);
});

test('toPrayerResponse maps the five adhan times in order and rejects bad times', () => {
  const mosque = { name: 'Mosquée A', lat: 35.8, lon: 10.6, times: ['05:00', '12:30', '15:45', '18:10', '19:40'] };
  const res = toPrayerResponse({ mosque, distanceM: 120.4 });
  assert.deepEqual(res?.times, { Fajr: '05:00', Dhuhr: '12:30', Asr: '15:45', Maghrib: '18:10', Isha: '19:40' });
  assert.equal(res?.mosque.distanceM, 120);
  assert.equal(res?.mosque.name, 'Mosquée A');
  assert.equal(toPrayerResponse({ mosque: { ...mosque, times: ['05:00'] }, distanceM: 1 }), null);
  assert.equal(toPrayerResponse({ mosque: { ...mosque, times: ['05:00', '12:30', 'x', '18:10', '19:40'] }, distanceM: 1 }), null);
});

