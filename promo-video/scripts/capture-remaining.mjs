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

async function cdpShot(cdp, filename, quality = 88) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality });
  const filePath = path.join(OUT_DIR, filename);
  fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  console.log('SAVED', filename);
  return filePath;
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

  console.log('Opening Sawari (part 2)...');
  await page.goto(`${APP_URL}/?city=metro_central`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-start="true"]', { timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__sawariPromo), { timeout: 30000 });

  await page.evaluate(() => {
    window.__sawariPromo.setVehicle('modern_taxi', '#eab308');
    window.__sawariPromo.setState('playing');
    window.__sawariPromo.setEnv('day', 'clear');
    window.__sawariPromo.setCamera('chase');
  });
  await page.waitForTimeout(2400);

  // Capture crisp full 10-frame driving sequence on Metro Central with active GPS route
  await page.evaluate(() => {
    window.__sawariAcceptDispatch?.();
    window.__sawariPromo.setDrive(1, 0, 0);
  });
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(280);
    await cdpShot(cdp, `drive_${String(i).padStart(2, '0')}.jpg`, 85);
  }

  // Camera modes while cruising
  await page.evaluate(() => window.__sawariPromo.setDrive(0.4, 0, 0));
  await page.evaluate(() => window.__sawariPromo.setCamera('far'));
  await page.waitForTimeout(1400);
  await cdpShot(cdp, 'cam_far.jpg');

  await page.evaluate(() => window.__sawariPromo.setCamera('hood'));
  await page.waitForTimeout(1400);
  await cdpShot(cdp, 'cam_hood.jpg');

  await page.evaluate(() => window.__sawariPromo.setCamera('cinematic'));
  await page.waitForTimeout(1400);
  await cdpShot(cdp, 'cam_cinematic.jpg');

  await page.evaluate(() => window.__sawariPromo.setCamera('chase'));
  await page.waitForTimeout(1200);
  await cdpShot(cdp, 'gps_route.jpg');

  // Touch 3-spoke steering wheel
  await page.evaluate(() => window.__sawariPromo.setSteeringMode('wheel'));
  await page.waitForTimeout(1000);
  await cdpShot(cdp, 'controls_wheel.jpg');
  await page.evaluate(() => window.__sawariPromo.setSteeringMode('buttons'));

  // Weather & Day / Sunset / Night + Rain
  await page.evaluate(() => {
    window.__sawariPromo.setDrive(0.25, 0, 0);
    window.__sawariPromo.setEnv('day', 'clear');
  });
  await page.waitForTimeout(1200);
  await cdpShot(cdp, 'env_day.jpg');

  await page.evaluate(() => window.__sawariPromo.setEnv('sunset', 'clear'));
  await page.waitForTimeout(1500);
  await cdpShot(cdp, 'env_sunset.jpg');

  await page.evaluate(() => window.__sawariPromo.setEnv('night', 'rain'));
  await page.waitForTimeout(1600);
  await cdpShot(cdp, 'env_night_rain.jpg');

  // Brake & reset for Police + Stop Cutscene + Ambulance Rescue
  await page.evaluate(() => {
    window.__sawariPromo.setDrive(0, 0, 1);
    window.__sawariPromo.setEnv('day', 'clear');
    window.__sawariPromo.setCamera('chase');
  });
  await page.waitForTimeout(1400);
  await page.evaluate(() => {
    window.__sawariPromo.setDrive(0, 0, 0);
    window.__sawariPromo.triggerEmergency();
  });
  await page.waitForTimeout(1400);
  await cdpShot(cdp, 'police_chase.jpg');

  // Poll emergency state until we capture stop cutscene phases & ambulance rescue!
  const captured = new Set();
  const deadline = Date.now() + 115000;
  let tick = 0;
  while (Date.now() < deadline) {
    const status = await page.evaluate(() => window.__sawariPromo?.getEmergencyStatus?.());
    const phase = status?.policeStopPhase ?? 'none';
    const ambState = status?.ambulanceState ?? 'idle';
    const pDist = Math.round(status?.policeDistanceM ?? -1);
    const aDist = Math.round(status?.ambulanceDistanceM ?? -1);
    console.log('EM_TICK', tick++, { phase, pDist, ambState, aDist });

    if (phase !== 'none' && !captured.has(phase)) {
      captured.add(phase);
      await page.waitForTimeout(450);
      await cdpShot(cdp, `police_phase_${phase}.jpg`, 90);
    } else if (ambState === 'rescuing' && !captured.has('amb_rescuing')) {
      captured.add('amb_rescuing');
      await cdpShot(cdp, 'ambulance_rescue.jpg', 90);
    } else if (tick <= 6 && phase === 'none') {
      await cdpShot(cdp, `emergency_seq_${String(tick).padStart(2, '0')}.jpg`, 84);
    }
    if (captured.has('paying_fine') && (captured.has('returning') || captured.has('amb_rescuing'))) {
      break;
    }
    await page.waitForTimeout(750);
  }

  // Real Fare Summary modal
  await page.evaluate(() => window.__sawariPromo.showFare());
  await page.waitForTimeout(800);
  await cdpShot(cdp, 'fare_summary.jpg');

  // Remaining 3 global cities
  for (const c of [
    { id: 'london_thames', file: 'city_london.jpg', env: 'day' },
    { id: 'tokyo_shibuya', file: 'city_tokyo.jpg', env: 'sunset' },
    { id: 'cairo_nile', file: 'city_cairo.jpg', env: 'day' },
  ]) {
    await page.evaluate(async ({ id, env }) => {
      await window.__sawariPromo.setCity(id);
      window.__sawariPromo.setEnv(env, 'clear');
      window.__sawariPromo.setState('playing');
      window.__sawariPromo.setCamera('far');
      window.__sawariPromo.setDrive(0, 0, 0);
    }, c);
    await page.waitForTimeout(2600);
    await cdpShot(cdp, c.file);
  }

  console.log('PART2_DONE');
  await browser.close();
}

run().catch((err) => {
  console.error('PART2_FAILED:', err);
  process.exit(1);
});
