/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run with node, not bundled */
// T3 map E2E. Run: node tests/map/e2e/map.e2e.cjs (dev server on T3_BASE, default port 3003).
const { chromium, BASE, TUNIS_0721, newTunisContext, mockServices, check, finish } = require('./common.cjs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  const requests = [];
  const dialogs = [];

  // 1. Map loads, clusters show at zoom 7, train count shows, stale data is labelled.
  {
    const context = await newTunisContext(browser);
    await mockServices(context, { requests });
    const page = await context.newPage();
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.dismiss();
    });
    await page.clock.setFixedTime(TUNIS_0721);
    await page.goto(`${BASE}/map`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.leaflet-container', { timeout: 60000 });
    await page.waitForSelector('.marker-cluster', { timeout: 60000 });
    const clusters = await page.locator('.marker-cluster').count();
    check(results, 'clusters are shown at zoom 7', clusters > 0, `${clusters} clusters`);
    const clusterFont = await page.locator('.marker-cluster span').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    check(results, 'cluster count font is at least 14 px', clusterFont >= 14, `${clusterFont} px`);

    // Fit under the shell at 390x844: no page scroll, map ends at the top of the bottom nav.
    const fit = await page.evaluate(() => {
      const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
      const mapBox = document.querySelector('.map-page').getBoundingClientRect();
      return { scrollH: document.documentElement.scrollHeight, innerH: window.innerHeight, mapBottom: mapBox.bottom, navTop: nav.top };
    });
    check(results, 'map fits the viewport under the shell (no page scroll)', fit.scrollH <= fit.innerH + 1, `scroll ${fit.scrollH} / inner ${fit.innerH}`);
    check(results, 'map bottom is at or above the nav top', fit.mapBottom <= fit.navTop + 0.5, `map ${fit.mapBottom} / nav ${fit.navTop}`);

    // Zoom control: top right, 44x44, translated title, clear of the search box.
    const zoomIn = await page.locator('.leaflet-control-zoom-in').boundingBox();
    const zoomOut = await page.locator('.leaflet-control-zoom-out').boundingBox();
    const searchBox = await page.locator('.map-search').boundingBox();
    const mapBoxNow = await page.locator('.map-canvas').boundingBox();
    check(results, 'zoom buttons are 44x44', zoomIn.width >= 44 && zoomIn.height >= 44 && zoomOut.width >= 44 && zoomOut.height >= 44);
    check(results, 'zoom control is top right', zoomIn.x > mapBoxNow.x + mapBoxNow.width / 2 && zoomIn.y < mapBoxNow.y + 100);
    check(results, 'zoom control does not overlap search', zoomIn.x >= searchBox.x + searchBox.width - 0.5 || zoomIn.y >= searchBox.y + searchBox.height - 0.5);
    check(results, 'zoom titles are translated', (await page.locator('.leaflet-control-zoom-in').getAttribute('title')) === 'تكبير');

    await page.waitForSelector('.map-status', { timeout: 60000 });
    const statusText = await page.locator('.map-status').innerText();
    const countMatch = /(\d+)/.exec(statusText.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
    check(results, 'train count shows at 07:21', countMatch !== null && Number(countMatch[1]) > 0, statusText.trim());
    check(results, 'stale data never says live', !statusText.includes('مباشر'), 'no live badge without fresh data');
    check(results, 'stale note is shown', statusText.includes('غير متوفر (تقدير الجدول فقط)'));

    // 2. Tapping a train opens the card. Zoom into clusters until a train marker is visible.
    let found = false;
    for (let i = 0; i < 10 && !found; i++) {
      if ((await page.locator('.train-marker').count()) > 0) {
        found = true;
        break;
      }
      const cluster = page.locator('.marker-cluster').first();
      if ((await cluster.count()) === 0) break;
      await cluster.click();
      await page.waitForTimeout(400);
    }
    check(results, 'train markers appear after zooming into clusters', found);
    if (found) {
      const marker = page.locator('.train-marker').first();
      const box = await marker.boundingBox();
      check(results, 'train marker tap target is at least 44x44', !!box && box.width >= 44 && box.height >= 44, box ? `${box.width}x${box.height}` : 'no box');
      await marker.click({ force: true });
      await page.waitForSelector('.train-card', { timeout: 10000 });
      const card = await page.locator('.train-card').innerText();
      check(results, 'train card shows the train number and route', /قطار \S+/.test(card) && card.includes('من'), card.split('\n')[0]);
      check(results, 'train card shows the between-stops line', card.includes('الآن بين'));
      check(results, 'train card labels schedule-only', card.includes('حسب الجدول') && !card.includes('مباشر'));
      check(results, 'train card has no Latin station names', !/[A-Za-z]{2,}/.test(card.replace(/Train|Retard/g, '')), card.replace(/\s+/g, ' ').slice(0, 120));

      // With the card open: LiveBadge visible above the nav, and each tab centre hits its own tab.
      const cardBadge = await page.locator('.train-card .live-badge').boundingBox();
      const navTopNow = (await page.locator('.bottom-nav').boundingBox()).y;
      check(results, 'card LiveBadge is fully visible above the nav', !!cardBadge && cardBadge.y + cardBadge.height <= navTopNow && cardBadge.y >= 0);
      // Next.js dev-only indicator (nextjs-portal) sits over the bottom-left corner in dev. Hide it so the test checks the app.
      await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => (e.style.display = 'none')));
      const tabs = page.locator('.bottom-nav__link');
      const tabCount = await tabs.count();
      let tabsOk = tabCount >= 3;
      const tabDetail = [];
      for (let i = 0; i < tabCount; i++) {
        const link = tabs.nth(i);
        const b = await link.boundingBox();
        const hit = await page.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          const a = el && el.closest('a.bottom-nav__link');
          return a ? a.getAttribute('href') : null;
        }, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
        const href = await link.getAttribute('href');
        tabDetail.push(`${href}->${hit}`);
        if (hit !== href) tabsOk = false;
      }
      check(results, 'tab centres are not covered by the open card', tabsOk, tabDetail.join(' '));
      await page.getByRole('button', { name: 'إغلاق البطاقة' }).click();
      check(results, 'train card closes', (await page.locator('.train-card').count()) === 0);
    }

    // 3. Layers panel: one button opens it, satellite toggle switches tiles and attribution.
    await page.getByRole('button', { name: 'الطبقات', exact: true }).click();
    const panel = page.locator('#map-layers-panel');
    check(results, 'layers panel opens from one button', await panel.isVisible());
    const labels = await panel.locator('label').allInnerTexts();
    check(results, 'layers panel has satellite, stations, trains and rails', labels.length === 4, labels.join(' | '));
    const satelliteBefore = requests.filter((r) => r.url && r.url.includes('arcgisonline')).length;
    await panel.locator('label').first().click();
    await page.waitForTimeout(800);
    const satelliteAfter = requests.filter((r) => r.url && r.url.includes('arcgisonline')).length;
    check(results, 'satellite toggle requests Esri tiles', satelliteAfter > satelliteBefore);
    const attribution = await page.locator('.attribution').innerText();
    check(results, 'attribution switches to Esri', attribution.includes('Esri'), attribution.trim());

    // 4. Rail lines load on /map. The alert page below must not request them.
    const railRequests = requests.filter((r) => r.url && r.url.includes('rail-lines.json'));
    check(results, 'rail lines load when /map opens', railRequests.length > 0);

    // 5. Search is debounced to one call, and the result list appears.
    await page.getByRole('button', { name: 'الطبقات', exact: true }).click();
    const searchBefore = requests.filter((r) => r.url && r.url.includes('/api/geocode')).length;
    await page.getByRole('searchbox').pressSequentially('Sfax', { delay: 60 });
    await page.waitForTimeout(1200);
    const searchCalls = requests.filter((r) => r.url && r.url.includes('/api/geocode')).slice(searchBefore);
    check(results, 'search is debounced to one call', searchCalls.length === 1, `${searchCalls.length} calls`);
    check(results, 'search sends the typed query', searchCalls.length === 1 && decodeURIComponent(searchCalls[0].url).includes('q=Sfax'));

    await context.close();
  }

  // 6. Search results come from a stub and choosing one closes the list.
  {
    const context = await newTunisContext(browser);
    await mockServices(context, {
      geocodeResults: [{ display_name: 'Sfax, Tunisie', lat: 34.74, lon: 10.76 }],
    });
    const page = await context.newPage();
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.dismiss();
    });
    await page.clock.setFixedTime(TUNIS_0721);
    await page.goto(`${BASE}/map`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.leaflet-container', { timeout: 60000 });
    await page.getByRole('searchbox').fill('Sfax');
    const option = page.getByRole('button', { name: 'Sfax, Tunisie' });
    await option.waitFor({ timeout: 5000 });
    await option.click();
    await page.waitForTimeout(500);
    check(results, 'choosing a result closes the list', (await page.locator('.map-search__results').count()) === 0);
    await context.close();
  }

  // 7. Locate me without permission shows a toast and no alert dialog.
  {
    const context = await newTunisContext(browser, { geolocation: false });
    await mockServices(context);
    const page = await context.newPage();
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.dismiss();
    });
    await page.clock.setFixedTime(TUNIS_0721);
    await page.goto(`${BASE}/map`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.leaflet-container', { timeout: 60000 });
    await page.getByRole('button', { name: 'موقعي' }).click();
    await page.waitForSelector('.toast', { timeout: 10000 });
    const toast = await page.locator('.toast').innerText();
    check(results, 'denied location shows a toast', toast.includes('لم نتمكن من تحديد موقعك'), toast.trim());
    await context.close();
  }

  // 8. Rail lines do not load on /trip (or any other non-map page).
  {
    const context = await newTunisContext(browser);
    const other = [];
    await mockServices(context, { requests: other });
    const page = await context.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    check(results, 'rail lines are not requested off /map', other.filter((r) => r.url && r.url.includes('rail-lines.json')).length === 0);
    await context.close();
  }

  check(results, 'no browser dialogs were opened', dialogs.length === 0, dialogs.join(' | '));
  await finish(results, browser);
})().catch(async (err) => {
  console.error('E2E crashed:', err);
  process.exit(2);
});
