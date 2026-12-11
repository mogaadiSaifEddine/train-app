/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS Node script, run with node */
// Browser checks for the shell and the Trip planner (T2).
// Run against a dev or start server:
//   BASE_URL=http://localhost:3002 node tests/trip/e2e/trip.e2e.cjs
// Every /api call is mocked with page.route, so no external service is reached.
// Playwright comes from the machine-level install, not from this project.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// PLAYWRIGHT_MODULE overrides the default install path, for machines where it lives elsewhere.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'C:/Users/abour/node_modules/playwright');

const BASE = process.env.BASE_URL || 'http://localhost:3002';
const WEATHER_BODY = JSON.stringify({
  temperature_c: 21.4,
  humidity: 58,
  time: '2026-12-11T07:00',
  attribution: 'Open-Meteo (CC BY 4.0)',
});

async function mockApis(page, counters) {
  await page.route('**/api/sncft/live', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );
  await page.route('**/api/weather**', (route) => {
    counters.weather += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', body: WEATHER_BODY });
  });
}

async function newPage(browser) {
  const context = await browser.newContext({
    locale: 'ar-TN',
    timezoneId: 'Africa/Tunis',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    geolocation: { latitude: 36.8065, longitude: 10.1815 },
    permissions: ['geolocation'],
  });
  const page = await context.newPage();
  // 2026-12-11 07:00 in Tunis (UTC+1).
  await page.clock.setFixedTime(new Date('2026-12-11T06:00:00Z'));
  const counters = { weather: 0 };
  await mockApis(page, counters);
  return { context, page, counters };
}

async function pickCity(page, label, query, optionName) {
  await page.getByLabel(label, { exact: true }).fill(query);
  await page.getByRole('option', { name: optionName }).first().click();
}

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

check('root redirects to /trip with Arabic RTL and the nav', async (browser) => {
  const { context, page } = await newPage(browser);
  try {
    await page.goto(`${BASE}/`);
    await page.waitForURL('**/trip');
    assert.equal(await page.getAttribute('html', 'lang'), 'ar');
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    const links = page.locator('nav.bottom-nav a');
    assert.equal(await links.count(), 4);
    assert.equal(await page.locator('nav.bottom-nav a[aria-current="page"]').getAttribute('href'), '/trip');
    const hrefs = await links.evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    assert.deepEqual(hrefs, ['/trip', '/map', '/alert', '/board']);
    assert.ok(await page.getByRole('link', { name: 'اقرأ المزيد' }).isVisible());
    assert.equal(await page.getByRole('link', { name: 'المزيد', exact: true }).getAttribute('href'), '/more');
  } finally {
    await context.close();
  }
});

check('planner shows a row with 07:25 and 10:10, weather, and no horizontal scroll', async (browser) => {
  const { context, page, counters } = await newPage(browser);
  try {
    await page.goto(`${BASE}/trip`);
    await pickCity(page, 'محطة الانطلاق', 'Tunis', /تونس|Tunis/);
    await pickCity(page, 'محطة الوصول', 'Sousse', /سوسة|Sousse/);
    const rows = page.locator('li.trip-row');
    await rows.first().waitFor();
    const count = await rows.count();
    assert.ok(count >= 3, `expected at least 3 rows, got ${count}`);
    // One row carries both the FEEDBACK departure and arrival.
    const matching = await rows.evaluateAll((els) =>
      els.map((e) => e.textContent).filter((t) => t.includes('07:25') && t.includes('10:10')),
    );
    assert.ok(matching.length >= 1, 'a single row shows 07:25 and 10:10');
    assert.ok(await page.getByText('Open-Meteo').first().isVisible());
    assert.equal(counters.weather, 2, 'one weather request per station');
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(scroll <= 0, `horizontal scroll of ${scroll}px`);
    const small = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('main p, main span, main label, main li, main h1, main h2, nav span, footer span')) {
        if (!el.textContent.trim() || el.closest('.visually-hidden')) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < 14) out.push(`${size}px ${el.textContent.trim().slice(0, 30)}`);
      }
      return out;
    });
    assert.deepEqual(small, []);
    const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.app-main')).paddingBottom));
    const navH = await page.evaluate(() => document.querySelector('nav.bottom-nav').getBoundingClientRect().height);
    assert.ok(pad >= navH, `main padding ${pad}px must cover nav ${navH}px`);
  } finally {
    await context.close();
  }
});

check('attribution link is at least 44 by 44 px on /trip', async (browser) => {
  const { context, page } = await newPage(browser);
  try {
    await page.goto(`${BASE}/trip`);
    await pickCity(page, 'محطة الانطلاق', 'Tunis', /تونس|Tunis/);
    const link = page.locator('footer.attribution a').first();
    await link.waitFor();
    const box = await link.boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44, `attribution link is ${box.width}x${box.height}`);
  } finally {
    await context.close();
  }
});

check('only-from and both-empty show the matching notes', async (browser) => {
  const { context, page } = await newPage(browser);
  try {
    await page.goto(`${BASE}/trip`);
    assert.ok(await page.getByText('📋 كل القطارات (اختر محطة انطلاق و/أو وصول لتضييق البحث)').isVisible());
    await pickCity(page, 'محطة الانطلاق', 'Sousse', /سوسة|Sousse/);
    assert.ok(await page.getByText('📋 كل القطارات المنطلقة من محطة').isVisible());
  } finally {
    await context.close();
  }
});

check('language switch to French sets ltr and keeps the choice after reload', async (browser) => {
  const { context, page } = await newPage(browser);
  try {
    await page.goto(`${BASE}/trip`);
    await page.getByRole('button', { name: 'Français' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'fr');
    assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
    await page.reload();
    assert.equal(await page.getAttribute('html', 'lang'), 'fr');
    assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
    assert.ok(await page.getByRole('heading', { name: 'Planifier votre trajet' }).isVisible());
  } finally {
    await context.close();
  }
});

check('about page body text matches the extracted legal source', async (browser) => {
  const { context, page } = await newPage(browser);
  try {
    const legal = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../scripts/legal.json'), 'utf8'));
    await page.goto(`${BASE}/about`);
    const body = await page.locator('main').innerText();
    assert.ok(body.includes(legal.title), 'title matches the source');
    for (const section of legal.sections) {
      assert.ok(body.includes(section.heading), `heading matches: ${section.heading}`);
      for (const p of section.paragraphs) {
        assert.ok(body.includes(p), `paragraph matches for "${section.heading}"`);
      }
    }
    assert.ok(body.includes('قِطَاري أداة معلومات'), 'Arabic summary is shown');
  } finally {
    await context.close();
  }
});

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const c of checks) {
      try {
        await c.fn(browser);
        console.log(`ok   ${c.name}`);
      } catch (err) {
        failed += 1;
        console.log(`FAIL ${c.name}\n     ${err.message.split('\n')[0]}`);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(failed === 0 ? `all ${checks.length} checks passed` : `${failed} of ${checks.length} checks failed`);
  process.exitCode = failed === 0 ? 0 : 1;
})();
