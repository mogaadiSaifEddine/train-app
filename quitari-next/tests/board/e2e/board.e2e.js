/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is loaded at run time from PLAYWRIGHT_MODULE. */
// Browser test for the station board with live data. Run with the dev server up:
//   NEXT_DIST_DIR=.next-t4 npx next dev -p 3004
//   PLAYWRIGHT_MODULE=<path to playwright-core> node tests/board/e2e/board.e2e.js
// Every /api/* call is mocked with page.route, so nothing reaches a real upstream.
const fs = require('fs');
const path = require('path');
// Playwright is not a project dependency. Point PLAYWRIGHT_MODULE at a Playwright or playwright-core
// install (kept outside the repo), and CHROME_PATH at a Chromium binary.
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const CHROME_PATH =
  process.env.CHROME_PATH || 'C:/Users/abour/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';

const BASE = process.env.BASE_URL || 'http://localhost:3004';
const TIMETABLE = path.join(__dirname, '..', '..', '..', 'public', 'data', 'timetable.json');

// Friday 2026-12-11 09:00 in Tunis (UTC+1, no DST).
const FIXED_NOW = new Date('2026-12-11T08:00:00Z');
const NOW_MIN = 9 * 60;
const CITY_PREFIX = 'sousse';

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** Picks a train that leaves Sousse after 09:00 on a Friday, with a plain number that live data can match. */
function pickTrain() {
  const { trains } = JSON.parse(fs.readFileSync(TIMETABLE, 'utf8'));
  const candidates = [];
  for (const tr of trains) {
    if (tr.days !== 'daily' && tr.days !== 'weekdays') continue;
    const idx = tr.stops.reduce((acc, s, i) => (s.station.toLowerCase().startsWith(CITY_PREFIX) && i < tr.stops.length - 1 ? i : acc), -1);
    if (idx < 0 || toMin(tr.stops[idx].time) < NOW_MIN) continue;
    candidates.push({ tr, idx, minute: toMin(tr.stops[idx].time) });
  }
  candidates.sort((a, b) => a.minute - b.minute);
  // Only the first five rows are shown, so the chosen train must be among them.
  const firstFive = candidates.slice(0, 5);
  const pick = firstFive.find((c) => /^\d+$/.test(c.tr.number));
  if (!pick) throw new Error('no plain-number Sousse train in the first five rows');
  return pick;
}

(async () => {
  const { tr, idx } = pickTrain();
  const station = tr.stops[idx].station;
  const nextStation = tr.stops[tr.stops.length - 1].station;
  console.log(`train ${tr.number} leaves ${station} at ${tr.stops[idx].time}`);

  const browser = await chromium.launch({ executablePath: CHROME_PATH });
  const context = await browser.newContext({
    ...devices['Pixel 5'],
    viewport: { width: 390, height: 844 },
    isMobile: true,
    locale: 'ar-TN',
    timezoneId: 'Africa/Tunis',
    geolocation: { latitude: 36.8065, longitude: 10.1815 },
    permissions: ['geolocation'],
  });
  await context.addCookies([{ name: 'qlang', value: 'ar', url: BASE }]);
  await context.clock.setFixedTime(FIXED_NOW);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.route('**/api/sncft/live', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        { num: tr.number, curFr: station.toUpperCase(), nextFr: nextStation.toUpperCase(), delay: 4, status: null, id: null },
      ]),
    }),
  );

  const failures = [];
  const expect = (name, ok, extra = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
    if (!ok) failures.push(name);
  };

  await page.goto(`${BASE}/board`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.click('input[role="combobox"]');
  await page.fill('input[role="combobox"]', 'Sousse');
  await page.waitForSelector('[role="option"]', { timeout: 20000 });
  await page.getByRole('option').first().click();

  const row = page.locator('ol li', { hasText: tr.number }).first();
  await row.waitFor({ timeout: 15000 });
  const rowText = await row.innerText();
  expect('live badge shows مباشر on the delayed train', rowText.includes('مباشر'), JSON.stringify(rowText));
  expect('delay text reads تأخير 4 د', rowText.includes('تأخير 4 د'));
  expect('timetable badge is not shown for that row', !rowText.includes('حسب الجدول'));
  expect('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));

  await browser.close();
  if (failures.length) {
    console.log(`FAILED: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('board live-delay e2e: all checks passed');
})().catch((e) => {
  console.error('SCRIPT ERROR', e);
  process.exit(2);
});
