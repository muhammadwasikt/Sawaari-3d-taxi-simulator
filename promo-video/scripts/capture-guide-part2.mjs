import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright-core');

const OUT_DIR = path.resolve(process.cwd(), 'promo-video/public/captures');
fs.mkdirSync(OUT_DIR, { recursive: true });

const APP_URL = 'http://127.0.0.1:3000';
const CHROME_PATH =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

async function cdpShot(cdp, filename, quality = 90) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality });
  fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, 'base64'));
  console.log('SAVED', filename);
}

async function waitForState(page, predFn, timeoutMs = 45000, pollMs = 300) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = await page.evaluate(() => window.__sawariGuideCapture?.getState?.());
    if (st && predFn(st)) return st;
    await page.waitForTimeout(pollMs);
  }
  return page.evaluate(() => window.__sawariGuideCapture?.getState?.());
}

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const cdp = await page.context().newCDPSession(page);
  page.on('pageerror', (e) => console.log('PAGEERR:', e.message));
  await page.route('**/sw.js', (r) => r.abort());
  await page.route('**/registerSW.js', (r) => r.abort());

  console.log('Opening Sawari (Part 2: Dropoff + Real Accident + Full Cutscene)...');
  await page.goto(`${APP_URL}/?city=metro_central`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-start="true"]', { timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__sawariGuideCapture), { timeout: 30000 });
  await page.click('[data-start="true"]');

  // Save exact Start/Accept bounding boxes if missing
  await waitForState(page, (s) => Boolean(s.offerId), 20000, 300);
  await page.click('[data-action="accept-dispatch"]');
  await waitForState(page, (s) => s.jobState === 'EN_ROUTE_PICKUP', 15000, 250);

  // Stop completely (no reverse!), warp to Pickup, let passenger finish boarding cleanly!
  await page.evaluate(() => {
    window.__sawariGuideCapture.drive(0, 0, 0);
    window.__sawariTestWarp?.();
  });
  const stDropRoute = await waitForState(page, (s) => s.jobState === 'EN_ROUTE_DROPOFF', 60000, 400);
  console.log('AFTER_BOARDING_STATE:', stDropRoute?.jobState);
  await page.waitForTimeout(1000);
  await cdpShot(cdp, 'g05_dropoff_route.jpg');

  // Warp to Dropoff (no reverse!), capture EXITING & REAL RIDE COMPLETED!
  await page.evaluate(() => {
    window.__sawariGuideCapture.drive(0, 0, 0);
    window.__sawariTestWarp?.();
  });
  const stExit = await waitForState(page, (s) => s.jobState === 'EXITING', 25000, 300);
  console.log('EXITING_STATE:', stExit?.jobState);
  await page.waitForTimeout(1200);
  await cdpShot(cdp, 'g06_dropoff_exiting.jpg');

  const stFare = await waitForState(page, (s) => s.gameState === 'ride_summary', 45000, 400);
  console.log('FARE_STATE:', stFare?.gameState);
  await page.waitForTimeout(800);
  await cdpShot(cdp, 'g07_fare_earned.jpg');

  // Close fare summary if open
  const hasContinue = await page.locator('[data-action="continue-after-fare"]').count();
  if (hasContinue > 0) {
    await page.click('[data-action="continue-after-fare"]');
    await page.waitForTimeout(1000);
  }

  // Real Accident sequence on open boulevard (x=0, z=-12, heading=0)
  await page.evaluate(() => {
    window.__sawariGuideCapture.moveToClearSpot();
    window.__sawariGuideCapture.drive(0, 0, 0);
    window.__sawariGuideCapture.placePedAhead(9.5);
  });
  await page.waitForTimeout(1100);
  await cdpShot(cdp, 'g08_ped_ahead.jpg');

  // Accelerate straight into the real pedestrian!
  await page.evaluate(() => window.__sawariGuideCapture.drive(1, 0, 0));
  let hit = false;
  for (let i = 0; i < 18; i++) {
    await page.waitForTimeout(260);
    const st = await page.evaluate(() => window.__sawariGuideCapture.getState());
    if (st?.emergency?.policeActive && !hit) {
      hit = true;
      await cdpShot(cdp, 'g09_accident_impact.jpg');
      console.log('REAL_ACCIDENT_HIT_AT_TICK', i);
      break;
    }
    if (i === 5) await cdpShot(cdp, 'g08b_approaching_ped.jpg');
  }
  await page.evaluate(() => window.__sawariGuideCapture.drive(0, 0, 0));
  if (!hit) {
    await page.evaluate(() => window.__sawariGuideCapture.triggerEmergency());
    await page.waitForTimeout(800);
    await cdpShot(cdp, 'g09_accident_impact.jpg');
  }

  await page.waitForTimeout(1200);
  await cdpShot(cdp, 'g10_police_alert.jpg');

  // Jump cleanly through every cutscene phase on the open street (zero lamp post!)
  for (const ph of [
    { p: 'driver_exit', file: 'g11_driver_exit.jpg', wait: 1500 },
    { p: 'talking', file: 'g12_talking.jpg', wait: 1500 },
    { p: 'paying_fine', file: 'g13_paying_fine.jpg', wait: 1700 },
  ]) {
    await page.evaluate((phase) => window.__sawariGuideCapture.jumpStopPhase(phase), ph.p);
    await page.waitForTimeout(ph.wait);
    await cdpShot(cdp, ph.file);
  }

  // Wait for live fine payment toast + wallet deduction!
  await page.waitForTimeout(1600);
  await cdpShot(cdp, 'g14_fine_paid_toast.jpg');

  console.log('GUIDE_PART2_DONE');
  await browser.close();
}

run().catch((err) => {
  console.error('GUIDE_PART2_FAILED:', err);
  process.exit(1);
});
