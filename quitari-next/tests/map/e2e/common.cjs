/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run with node, not bundled */
// Shared Playwright helpers for T3 browser tests. Every external host is blocked or
// answered with a stub, so the tests never reach real services (tiles, Nominatim, SNCFT).
// Run with a dev server already listening on T3_BASE (default http://localhost:3003).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'C:/Users/abour/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');

const BASE = process.env.T3_BASE || 'http://localhost:3003';
// 1x1 transparent PNG used for every map tile request.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
// 2026-12-11 07:21 in Tunis (UTC+1), a Friday.
const TUNIS_0721 = new Date('2026-12-11T06:21:00Z');

async function newTunisContext(browser, { geolocation = true } = {}) {
  return browser.newContext({
    timezoneId: 'Africa/Tunis',
    locale: 'ar-TN',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    geolocation: geolocation ? { latitude: 36.8065, longitude: 10.1815 } : undefined,
    permissions: geolocation ? ['geolocation'] : [],
  });
}

/**
 * Blocks all external traffic, stubs tiles, and answers the browser-side API calls.
 * Routes registered later win, so the API stubs are added after the catch-all.
 */
async function mockServices(context, { live = [], geocodeResults = [], requests = [] } = {}) {
  await context.route(/^https?:\/\//, (route) => {
    const url = route.request().url();
    if (url.startsWith(BASE)) return route.fallback();
    requests.push({ url, external: true });
    if (/tile\.openstreetmap\.org|arcgisonline\.com/.test(url)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    }
    return route.abort();
  });
  await context.route(`${BASE}/api/sncft/live*`, (route) => {
    requests.push({ url: route.request().url() });
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(live) });
  });
  await context.route(`${BASE}/api/geocode*`, (route) => {
    requests.push({ url: route.request().url() });
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(geocodeResults) });
  });
  await context.route(`${BASE}/data/rail-lines.json*`, (route) => {
    requests.push({ url: route.request().url() });
    route.continue();
  });
  return requests;
}

function check(results, name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

async function finish(results, browser) {
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

module.exports = { BASE, TUNIS_0721, chromium, newTunisContext, mockServices, check, finish };
