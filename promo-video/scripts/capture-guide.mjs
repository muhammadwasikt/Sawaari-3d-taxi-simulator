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

async function getBox(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  }, selector);
}

async function waitForState(page, predFn, timeoutMs = 25000, pollMs = 250) {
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

  console.log('Loading Sawari (Metro Central)...');
  await page.goto(`${APP_URL}/?city=metro_central`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-start="true"]', { timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__sawariGuideCapture), { timeout: 30000 });
  await page.waitForTimeout(1400);

  const boxes = {};

  // 1. Title screen + exact Start Shift button box
  boxes.startBtn = await getBox(page, '[data-start="true"]');
  await cdpShot(cdp, 'g01_start.jpg');

  // Click Start Shift (real click!)
  await page.click('[data-start="true"]');
  await waitForState(page, (s) => Boolean(s.offerId), 20000, 300);
  await page.waitForTimeout(900);

  // 2. Real Dispatch Offer card + exact Accept button box
  boxes.dispatchCard = await getBox(page, '#hud-dispatch-offer');
  boxes.acceptBtn = await getBox(page, '[data-action="accept-dispatch"]');
  await cdpShot(cdp, 'g02_dispatch_offer.jpg');

  // Click Accept Ride (real click!)
  await page.click('[data-action="accept-dispatch"]');
  await waitForState(page, (s) => s.jobState === 'EN_ROUTE_PICKUP', 15000, 250);
  await page.waitForTimeout(1200);

  // 3. Real En Route to Pickup (with active GPS nav card + glowing arrows on road!)
  boxes.navCard = await getBox(page, '#hud-nav-card');
  boxes.activeJob = await getBox(page, '#hud-active-job');
  boxes.minimap = await getBox(page, '#hud-minimap');
  boxes.speedArea = await getBox(page, '#hud-speed');
  await cdpShot(cdp, 'g03_enroute_pickup.jpg');

  // Drive a couple frames toward pickup
  await page.evaluate(() => window.__sawariGuideCapture.drive(0.85, 0, 0));
  await page.waitForTimeout(1800);
  await cdpShot(cdp, 'g03b_enroute_driving.jpg');
  await page.evaluate(() => window.__sawariGuideCapture.drive(0, 0, 1));

  // 4. Warp to real Pickup point -> capture REAL Passenger Boarding (door open + human walking in!)
  await page.evaluate(() => window.__sawariTestWarp?.());
  const stPickup = await waitForState(page, (s) => s.jobState === 'BOARDING', 18000, 250);
  console.log('PICKUP_STATE:', stPickup?.jobState);
  await page.waitForTimeout(1100);
  await cdpShot(cdp, 'g04_pickup_boarding.jpg');

  // Wait for passenger to finish boarding -> EN_ROUTE_DROPOFF
  const stEnRouteDrop = await waitForState(page, (s) => s.jobState === 'EN_ROUTE_DROPOFF', 25000, 300);
  console.log('ENROUTE_DROP_STATE:', stEnRouteDrop?.jobState);
  await page.waitForTimeout(900);
  await cdpShot(cdp, 'g05_enroute_dropoff.jpg');

  // Capture driving smoothly with passenger on board
  await page.evaluate(() => window.__sawariGuideCapture.drive(0.95, 0, 0));
  await page.waitForTimeout(2100);
  await cdpShot(cdp, 'g05b_dropoff_driving.jpg');
  await page.evaluate(() => window.__sawariGuideCapture.drive(0, 0, 1));

  // 5. Warp to real Dropoff point -> capture REAL Passenger Exiting!
  await page.evaluate(() => window.__sawariTestWarp?.());
  const stExit = await waitForState(page, (s) => s.jobState === 'EXITING', 18000, 250);
  console.log('EXIT_STATE:', stExit?.jobState);
  await page.waitForTimeout(1000);
  await cdpShot(cdp, 'g06_dropoff_exiting.jpg');

  // 6. Wait for REAL Ride Completed / Fare Summary modal!
  const stFare = await waitForState(page, (s) => s.gameState === 'ride_summary', 25000, 300);
  console.log('FARE_STATE:', stFare?.gameState);
  await page.waitForTimeout(900);
  await cdpShot(cdp, 'g07_fare_earned.jpg');

  // Continue driving after real completed ride
  await page.click('[data-action="continue-after-fare"]');
  await page.waitForTimeout(1200);

  // 7. REAL PROPER ACCIDENT on a clean open street!
  await page.evaluate(() => {
    window.__sawariGuideCapture.moveToClearSpot();
    window.__sawariGuideCapture.drive(0, 0, 0);
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__sawariGuideCapture.placePedAhead(9));
  await page.waitForTimeout(900);
  // Shot showing pedestrian standing ahead on road right before impact!
  await cdpShot(cdp, 'g08_ped_ahead.jpg');

  // Drive straight into the pedestrian at speed!
  await page.evaluate(() => window.__sawariGuideCapture.drive(1, 0, 0));
  let hitCaptured = false;
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(260);
    const st = await page.evaluate(() => window.__sawariGuideCapture.getState());
    if (st?.emergency?.policeActive && !hitCaptured) {
      hitCaptured = true;
      await cdpShot(cdp, 'g09_accident_impact.jpg');
      break;
    }
    if (i === 5) await cdpShot(cdp, 'g08b_approaching_ped.jpg');
  }
  await page.evaluate(() => window.__sawariGuideCapture.drive(0, 0, 1));
  if (!hitCaptured) {
    console.log('Fallback triggerEmergency after drive');
    await page.evaluate(() => window.__sawariGuideCapture.triggerEmergency());
    await page.waitForTimeout(600);
    await cdpShot(cdp, 'g09_accident_impact.jpg');
  }

  // Wait briefly to show Police Cruiser + Ambulance alerted
  await page.waitForTimeout(1400);
  await cdpShot(cdp, 'g10_police_alert.jpg');

  // Capture EVERY crystal-clear Police Stop Cutscene phase on the clear boulevard!
  const phases = [
    { p: 'driver_exit', file: 'g11_driver_exit.jpg', wait: 1300 },
    { p: 'talking', file: 'g12_talking.jpg', wait: 1300 },
    { p: 'paying_fine', file: 'g13_paying_fine.jpg', wait: 1500 },
  ];
  for (const ph of phases) {
    await page.evaluate((phase) => window.__sawariGuideCapture.jumpStopPhase(phase), ph.p);
    await page.waitForTimeout(ph.wait);
    await cdpShot(cdp, ph.file);
  }

  // Wait slightly so toast + wallet deduction are clearly visible
  await page.waitForTimeout(900);
  await cdpShot(cdp, 'g14_fine_paid_toast.jpg');

  fs.writeFileSync(path.join(OUT_DIR, 'guide_boxes.json'), JSON.stringify(boxes, null, 2));
  console.log('GUIDE_BOXES:', JSON.stringify(boxes));
  console.log('GUIDE_CAPTURE_DONE');
  await browser.close();
}

run().catch((err) => {
  console.error('GUIDE_CAPTURE_FAILED:', err);
  process.exit(1);
});
