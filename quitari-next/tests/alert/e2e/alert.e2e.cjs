/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run with node, not bundled */
// T3 alert E2E. Run: node tests/alert/e2e/alert.e2e.cjs (dev server on T3_BASE, default port 3003).
// Clock is fixed to 07:21 Tunis time. The 07:25 train from Tunis is 4 minutes away and
// stale live data means the alert must say schedule-only.
const { chromium, BASE, TUNIS_0721, newTunisContext, mockServices, check, finish } = require('../../map/e2e/common.cjs');

// Counts AudioContext constructions so the test can prove nothing is built before the Start tap.
const AUDIO_SPY = () => {
  window.__audioCtor = 0;
  const Orig = window.AudioContext;
  if (!Orig) return;
  const Spy = function (...args) {
    window.__audioCtor += 1;
    return new Orig(...args);
  };
  Spy.prototype = Orig.prototype;
  window.AudioContext = Spy;
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  const dialogs = [];
  const requests = [];

  const context = await newTunisContext(browser);
  await mockServices(context, { requests });
  await context.addInitScript(AUDIO_SPY);
  const page = await context.newPage();
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    d.dismiss();
  });
  await page.clock.setFixedTime(TUNIS_0721);
  await page.goto(`${BASE}/alert`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.alert-main', { timeout: 60000 });

  // The alert page must not load the rail lines.
  check(results, 'rail lines are not requested on /alert', requests.filter((r) => r.url && r.url.includes('rail-lines.json')).length === 0);

  const status = page.locator('.alert-status');
  check(results, 'large status says not watching at first', (await status.innerText()).includes('لا تراقب'));
  const startBtn = page.locator('.alert-main');
  check(results, 'start is disabled until a station is chosen', await startBtn.isDisabled());

  // Pick Tunis with the StationPicker.
  await page.getByRole('combobox').fill('Tunis');
  const option = page.getByRole('option').filter({ hasText: /تونس|Tunis/ }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
  check(results, 'start is enabled after picking a station', await startBtn.isEnabled());

  check(results, 'nothing audio is built before the tap', (await page.evaluate(() => window.__audioCtor)) === 0);
  check(results, 'foreground notice is shown', (await page.locator('.alert-note').first().innerText()).includes('اترك هذه الشاشة مفتوحة والهاتف مضاء.'));

  await startBtn.click();
  await page.waitForTimeout(600);
  const audioAfterTap = await page.evaluate(() => window.__audioCtor);
  check(results, 'the AudioContext is created by the Start tap', audioAfterTap === 1, `count ${audioAfterTap}`);
  check(results, 'status says watching', (await status.innerText()).includes('أنت تراقب'));

  // Train 610 reaches Tunis at 07:21 (0 minutes), so the 5-13/57 train is found by its number.
  const alertItem = page.locator('.alert-item').filter({ hasText: 'قطار 5-13/57' }).first();
  await alertItem.waitFor({ timeout: 10000 });
  const text = await alertItem.innerText();
  check(results, 'alert text names number, minutes, station and time', text.includes('قطار 5-13/57 خلال 4 دقيقة') && text.includes('عند محطة تونس') && text.includes('الساعة 07:25'), text);
  check(results, 'alert lines have no Latin station name', !/[A-Za-z]/.test(text), text);
  const allAlerts = await page.locator('.alert-item').count();
  check(results, 'three or more alerts are listed', allAlerts >= 3, `${allAlerts} alerts`);
  // Scroll to the end: the last alert must sit above the bottom nav.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(200);
  const lastBox = await page.locator('.alert-item').last().boundingBox();
  const navTop = (await page.locator('.bottom-nav').boundingBox()).y;
  check(results, 'last alert clears the bottom nav when scrolled to the end', lastBox.y + lastBox.height <= navTop, `last ${lastBox.y + lastBox.height} / nav ${navTop}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  check(results, 'schedule-only alerts say so', text.includes('تقدير الجدول فقط'));
  const listText = await page.locator('.alert-list').innerText();
  check(results, 'stale live data is labelled, never "live"', listText.includes('غير متوفر (تقدير الجدول فقط)') && !listText.includes('مباشر'));

  // Layout: alert text and controls must not overlap at 390x844.
  const boxes = {
    alert: await alertItem.boundingBox(),
    main: await page.locator('.alert-main').boundingBox(),
    silence: await page.locator('.alert-silence').boundingBox(),
  };
  const overlaps = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  check(results, 'alert text does not overlap start or silence', !overlaps(boxes.alert, boxes.main) && !overlaps(boxes.alert, boxes.silence));
  check(results, 'start and silence do not overlap', !overlaps(boxes.main, boxes.silence));
  check(results, 'controls are at least 44 px tall', boxes.main.height >= 44 && boxes.silence.height >= 44);

  // Silence stops the sound but keeps watching.
  await page.locator('.alert-silence').click();
  await page.waitForTimeout(300);
  check(results, 'silence keeps watching', (await status.innerText()).includes('أنت تراقب'));
  check(results, 'silence does not create more audio contexts', (await page.evaluate(() => window.__audioCtor)) === 1);

  // Stop returns to not watching and clears the list.
  await page.locator('.alert-main').click();
  check(results, 'stop returns to not watching', (await status.innerText()).includes('لا تراقب'));
  check(results, 'stop clears the alert list', (await page.locator('.alert-item').count()) === 0);

  // Nearest station: a tap selects the nearest station and says which one. Start needs its own tap.
  await page.getByRole('button', { name: 'الأقرب إليّ' }).click();
  await page.waitForSelector('text=المحطة الأقرب إليك: تونس', { timeout: 10000 });
  check(results, 'nearest station selects and names the station', true);
  check(results, 'start is enabled after the nearest tap', await startBtn.isEnabled());

  check(results, 'no browser dialogs were opened', dialogs.length === 0, dialogs.join(' | '));
  await context.close();

  // Without a Vibrate API or AudioContext, the screen still works. Vibration is optional.
  const bare = await newTunisContext(browser, { geolocation: false });
  await mockServices(bare);
  await bare.addInitScript(() => {
    delete window.AudioContext;
    delete window.webkitAudioContext;
  });
  const bp = await bare.newPage();
  bp.on('dialog', (d) => d.dismiss());
  await bp.clock.setFixedTime(TUNIS_0721);
  await bp.goto(`${BASE}/alert`, { waitUntil: 'domcontentloaded' });
  await bp.waitForSelector('.alert-main', { timeout: 60000 });
  await bp.getByRole('combobox').fill('Tunis');
  await bp.getByRole('option').filter({ hasText: /تونس|Tunis/ }).first().click();
  await bp.locator('.alert-main').click();
  await bp.waitForTimeout(800);
  check(results, 'watching still works without Web Audio', (await bp.locator('.alert-status').innerText()).includes('أنت تراقب'));
  await bare.close();

  await finish(results, browser);
})().catch((err) => {
  console.error('E2E crashed:', err);
  process.exit(2);
});
