import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GEOCODE_MAX_QUERY_LEN,
  geocodeUserAgent,
  normalizeGeocodeQuery,
  nominatimUrl,
  parseGeocodeResults,
} from '@/app/api/geocode/logic';

test('empty or blank queries normalise to an empty string', () => {
  assert.equal(normalizeGeocodeQuery(null), '');
  assert.equal(normalizeGeocodeQuery('   '), '');
  assert.equal(normalizeGeocodeQuery('  Sousse   Medina '), 'Sousse Medina');
  assert.equal(normalizeGeocodeQuery('x'.repeat(500)).length, GEOCODE_MAX_QUERY_LEN);
});

test('the Nominatim URL is limited to Tunisia with five results', () => {
  const url = new URL(nominatimUrl('Tunis'));
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.equal(url.searchParams.get('countrycodes'), 'tn');
  assert.equal(url.searchParams.get('limit'), '5');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('q'), 'Tunis');
});

test('the User-Agent uses the contact from env or a placeholder', () => {
  assert.equal(geocodeUserAgent(undefined), 'Quitari/1.0 (contact: not set)');
  assert.equal(geocodeUserAgent('  ops@example.test '), 'Quitari/1.0 (ops@example.test)');
});

test('results keep only well-formed items and convert coordinates to numbers', () => {
  const parsed = parseGeocodeResults([
    { display_name: 'Tunis, Tunisie', lat: '36.8', lon: '10.18' },
    { display_name: 'broken', lat: 'nan', lon: '10' },
    { lat: '1', lon: '2' },
    null,
    { display_name: 'Sousse', lat: 35.82, lon: 10.6 },
  ]);
  assert.deepEqual(parsed, [
    { display_name: 'Tunis, Tunisie', lat: 36.8, lon: 10.18 },
    { display_name: 'Sousse', lat: 35.82, lon: 10.6 },
  ]);
  assert.deepEqual(parseGeocodeResults({ error: 'nope' }), []);
});
