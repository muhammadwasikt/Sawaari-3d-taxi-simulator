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

async function waitFrames(page, ms = 1200) {
  await page.waitForTimeout(ms);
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
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log('NAV:', f.url()); });
  await page.route('**/sw.js', (r) => r.abort());
  await page.route('**/registerSW.js', (r) => r.abort());

  console.log('Opening Sawari...');
  await page.goto(`${APP_URL}/?city=metro_central`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-start="true"]', { timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__sawariPromo), { timeout: 30000 });
  await waitFrames(page, 1600);

  // 1. Title screen (Metro Central)
  await cdpShot(cdp, 'title_screen.jpg');

  // 2. Title modals: Cities, Career, Settings, Feedback
  await page.evaluate(() => window.__sawariPromo.openModal('cities'));
  await waitFrames(page, 500);
  await cdpShot(cdp, 'modal_cities.jpg');

  await page.evaluate(() => window.__sawariPromo.openModal('career'));
  await waitFrames(page, 500);
  await cdpShot(cdp, 'modal_career.jpg');

  await page.evaluate(() => window.__sawariPromo.openModal('settings'));
  await waitFrames(page, 500);
  await cdpShot(cdp, 'modal_settings.jpg');

  await page.evaluate(() => window.__sawariPromo.openModal('feedback'));
  await waitFrames(page, 500);
  await cdpShot(cdp, 'modal_feedback.jpg');

  // 3. 3D Garage showcase with multiple real playable taxis
  const garageVehicles = [
    { file: 'garage_hatch.jpg', id: 'compact_hatch', paint: '#f59e0b', rot: 0.45 },
    { file: 'garage_hybrid.jpg', id: 'modern_taxi', paint: '#eab308', rot: 0.9 },
    { file: 'garage_jeep.jpg', id: 'rubicon_4x4', paint: '#d97706', rot: 0.5 },
    { file: 'garage_coupe.jpg', id: 'gt_sport_coupe', paint: '#dc2626', rot: 0.65 },
    { file: 'garage_tuktuk.jpg', id: 'city_tuk_tuk', paint: '#15803d', rot: 0.6 },
  ];
  await page.evaluate(() => window.__sawariPromo.openModal('garage'));
  await waitFrames(page, 900);
  for (const v of garageVehicles) {
    await page.evaluate(({ id, paint, rot }) => {
      window.__sawariPromo.setVehicle(id, paint);
      window.__sawariPromo.rotateGarage(rot);
    }, v);
    await waitFrames(page, 1800);
    await cdpShot(cdp, v.file);
  }

  // Close modal and switch to Apex Modern Hybrid Cab for hero driving shots
  await page.evaluate(() => {
    window.__sawariPromo.setVehicle('modern_taxi', '#eab308');
    window.__sawariPromo.openModal('none');
    window.__sawariPromo.setState('playing');
    window.__sawariPromo.setEnv('day', 'clear');
    window.__sawariPromo.setCamera('chase');
  });
  await waitFrames(page, 2200);

  // 4. Metro Central Day clear + Dispatch Offer
  await cdpShot(cdp, 'city_metro.jpg');
  await cdpShot(cdp, 'dispatch_offer.jpg');

  // 5. Real moving driving sequence (10 real frames driving straight down Metro Central)
  await page.evaluate(() => {
    window.__sawariAcceptDispatch?.();
    window.__sawariPromo.setDrive(1, 0, 0);
  });
  for (let i = 0; i < 10; i++) {
    await waitFrames(page, 250);
    await cdpShot(cdp, `drive_${String(i).padStart(2, '0')}.jpg`, 84);
  }
  await page.evaluate(() => window.__sawariPromo.setDrive(0.4, 0, 0));

  // 6. Camera modes while actively driving with GPS route
  await page.evaluate(() => window.__sawariPromo.setCamera('far'));
  await waitFrames(page, 1400);
  await cdpShot(cdp, 'cam_far.jpg');

  await page.evaluate(() => window.__sawariPromo.setCamera('hood'));
  await waitFrames(page, 1400);
  await cdpShot(cdp, 'cam_hood.jpg');

  await page.evaluate(() => window.__sawariPromo.setCamera('cinematic'));
  await waitFrames(page, 1400);
  await cdpShot(cdp, 'cam_cinematic.jpg');

  await page.evaluate(() => window.__sawariPromo.setCamera('chase'));
  await waitFrames(page, 1200);
  await cdpShot(cdp, 'gps_route.jpg');

  // 7. Touch steering wheel & controls
  await page.evaluate(() => window.__sawariPromo.setSteeringMode('wheel'));
  await waitFrames(page, 1000);
  await cdpShot(cdp, 'controls_wheel.jpg');

  await page.evaluate(() => window.__sawariPromo.setSteeringMode('buttons'));
  await waitFrames(page, 600);

  // 8. Dynamic Weather & Day / Sunset / Night + Rain
  await page.evaluate(() => {
    window.__sawariPromo.setDrive(0.3, 0, 0);
    window.__sawariPromo.setEnv('day', 'clear');
  });
  await waitFrames(page, 1200);
  await cdpShot(cdp, 'env_day.jpg');

  await page.evaluate(() => window.__sawariPromo.setEnv('sunset', 'clear'));
  await waitFrames(page, 1600);
  await cdpShot(cdp, 'env_sunset.jpg');

  await page.evaluate(() => window.__sawariPromo.setEnv('night', 'rain'));
  await waitFrames(page, 1800);
  await cdpShot(cdp, 'env_night_rain.jpg');

  // Reset to crisp day clear for emergency & cities
  await page.evaluate(() => {
    window.__sawariPromo.setDrive(0, 0, 1);
    window.__sawariPromo.setEnv('day', 'clear');
    window.__sawariPromo.setCamera('chase');
  });
  await waitFrames(page, 1200);

  // 9. REAL Police Pursuit + Officer/Driver Stop Cutscene + Fine Handover + Ambulance Rescue!
  await page.evaluate(() => {
    window.__sawariPromo.setDrive(0, 0, 0);
    window.__sawariPromo.triggerEmergency();
  });
  await waitFrames(page, 1500);
  await cdpShot(cdp, 'police_chase.jpg');

  // Poll emergency status until police stop cutscene transitions through phases
  const capturedPhases = new Set();
  const stopDeadline = Date.now() + 95000;
  let emergencySeq = 0;
  while (Date.now() < stopDeadline && emergencySeq < 18) {
    const status = await page.evaluate(() => window.__sawariPromo?.getEmergencyStatus?.());
    const phase = status?.policeStopPhase ?? 'none';
    const policeActive = status?.policeActive ?? false;
    const ambActive = status?.ambulanceActive ?? false;
    const ambState = status?.ambulanceState ?? 'idle';
    console.log('EMERGENCY_TICK:', emergencySeq, { phase, policeActive, ambActive, ambState });

    if (phase !== 'none' && !capturedPhases.has(phase)) {
      capturedPhases.add(phase);
      await waitFrames(page, 450);
      await cdpShot(cdp, `police_phase_${phase}.jpg`, 90);
      emergencySeq++;
    } else if (ambState === 'rescuing' && !capturedPhases.has('amb_rescuing')) {
      capturedPhases.add('amb_rescuing');
      await cdpShot(cdp, 'ambulance_rescue.jpg', 90);
      emergencySeq++;
    } else if (phase === 'none' && emergencySeq < 3) {
      await cdpShot(cdp, `emergency_seq_${String(emergencySeq).padStart(2, '0')}.jpg`, 85);
      emergencySeq++;
    } else if (capturedPhases.has('paying_fine') && capturedPhases.has('returning')) {
      break;
    }
    await waitFrames(page, 700);
  }

  // 10. Real Fare Summary modal
  await page.evaluate(() => window.__sawariPromo.showFare());
  await waitFrames(page, 800);
  await cdpShot(cdp, 'fare_summary.jpg');

  // 11. Other 3 global cities (real rendered views!)
  const otherCities = [
    { id: 'london_thames', file: 'city_london.jpg', env: 'day' },
    { id: 'tokyo_shibuya', file: 'city_tokyo.jpg', env: 'sunset' },
    { id: 'cairo_nile', file: 'city_cairo.jpg', env: 'day' },
  ];
  for (const c of otherCities) {
    await page.evaluate(async ({ id, env }) => {
      await window.__sawariPromo.setCity(id);
      window.__sawariPromo.setEnv(env, 'clear');
      window.__sawariPromo.setState('playing');
      window.__sawariPromo.setCamera('far');
      window.__sawariPromo.setDrive(0, 0, 0);
    }, c);
    await waitFrames(page, 2600);
    await cdpShot(cdp, c.file);
  }

  console.log('ALL_CAPTURES_DONE');
  await browser.close();
}

run().catch((err) => {
  console.error('CAPTURE_FAILED:', err);
  process.exit(1);
});
