// Route handlers with a stubbed fetch. No test here reaches a real upstream host.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { GET as radioGET } from '@/app/api/radio/route';
import { GET as prayerGET } from '@/app/api/prayer/route';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubFetch(handler: (url: string) => Response | Promise<Response>): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    return handler(url);
  }) as typeof fetch;
  return calls;
}

test('radio route returns a JSON 502 when every host fails', async () => {
  const calls = stubFetch(() => new Response('down', { status: 500 }));
  const res = await radioGET();
  assert.equal(res.status, 502);
  assert.equal(typeof (await res.json()).error, 'string');
  assert.equal(calls.length, 4, 'all four hosts are tried');
});

test('radio route tries each host in turn, then serves from cache', async () => {
  const stations = [{ name: 'Mosaique FM', url_resolved: 'https://stream.example/m', country: 'Tunisia', favicon: '', clickcount: 5 }];
  const calls = stubFetch((url) => {
    if (url.includes('de1.')) throw new TypeError('network down');
    if (url.includes('de2.')) return new Response('busy', { status: 503 });
    return Response.json(stations);
  });
  const res = await radioGET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), stations);
  assert.equal(calls.length, 3);
  assert.ok(calls[2].startsWith('https://nl1.api.radio-browser.info/json/stations/bycountrycodeexact/TN?'));

  const again = await radioGET();
  assert.equal(again.status, 200);
  assert.equal(calls.length, 3, 'second call is served from the 1 h cache');
});

test('prayer route validates coordinates without calling upstream', async () => {
  const calls = stubFetch(() => Response.json([]));
  for (const qs of ['', 'lat=abc&lon=10', 'lat=95&lon=10', 'lat=35&lon=181']) {
    const res = await prayerGET(new Request(`http://localhost/api/prayer?${qs}`));
    assert.equal(res.status, 400, qs);
    assert.ok(typeof (await res.json()).error === 'string');
  }
  assert.equal(calls.length, 0);
});

test('prayer route maps the nearest mosque within 500 m', async () => {
  const calls = stubFetch(() =>
    Response.json([
      { name: 'Far mosque', latitude: '35.2', longitude: '10.2', times: ['05:00', '12:30', '15:45', '18:10', '19:40'] },
      { name: 'Mosquée Test', latitude: '35.1001', longitude: '10.2001', times: ['05:01', '12:31', '15:46', '18:11', '19:41'] },
    ]),
  );
  const res = await prayerGET(new Request('http://localhost/api/prayer?lat=35.1&lon=10.2'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.mosque.name, 'Mosquée Test');
  assert.deepEqual(body.times, { Fajr: '05:01', Dhuhr: '12:31', Asr: '15:46', Maghrib: '18:11', Isha: '19:41' });
  assert.ok(body.mosque.distanceM <= 500);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith('https://mawaqit.net/api/2.0/mosque/search?'));
  assert.ok(calls[0].includes('lat=35.1') && calls[0].includes('lon=10.2'));
});

test('prayer route answers not_found when no mosque is within 500 m', async () => {
  stubFetch(() => Response.json([{ name: 'Far', latitude: '36', longitude: '11', times: [] }]));
  const res = await prayerGET(new Request('http://localhost/api/prayer?lat=35.3&lon=10.3'));
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not_found' });
});

test('prayer route maps every upstream failure to 503 {error:"unavailable"}', async () => {
  const cases: [string, () => Response | Promise<Response>][] = [
    ['status 401', () => new Response('Unauthorized', { status: 401 })],
    ['status 500', () => new Response('boom at internal-host-x', { status: 500 })],
    ['bad json', () => new Response('<html>', { status: 200 })],
    ['object without mosques', () => Response.json({ nope: true })],
    ['network error', () => { throw new TypeError('getaddrinfo ENOTFOUND mawaqit.net'); }],
  ];
  let n = 0;
  for (const [label, handler] of cases) {
    n++;
    stubFetch(handler);
    const res = await prayerGET(new Request(`http://localhost/api/prayer?lat=35.${50 + n}&lon=10.5`));
    const text = await res.text();
    assert.equal(res.status, 503, label);
    assert.equal(text, '{"error":"unavailable"}', label);
    assert.ok(!/mawaqit|ENOTFOUND|internal-host|401|500/.test(text), label);
  }
});

test('prayer route caches an unavailable result for 10 minutes', async () => {
  const calls = stubFetch(() => new Response('down', { status: 503 }));
  const url = 'http://localhost/api/prayer?lat=36.123&lon=10.456';
  const first = await prayerGET(new Request(url));
  const second = await prayerGET(new Request(url));
  assert.equal(first.status, 503);
  assert.equal(second.status, 503);
  assert.equal(calls.length, 1, 'second request is answered from the negative cache');
});
