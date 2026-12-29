#!/usr/bin/env node
/**
 * Takes the pictures that show the game elsewhere, from the game itself: city cards, the
 * screenshots of the install dialogue and the picture for shared links.
 *
 * Usage: node scripts/render-screens.mjs <url of a running build> [public folder] [only: loading, cards, shared, screens, menus]
 * `menus` are the last two of `screens`. The screenshot of the city list shows the cards, so build again between the two.
 * Needs playwright and sharp, outside the game's own dependencies (TOOLS_DIR for sharp).
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const sharp = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'))('sharp');
const [, , url, out = 'public', only = 'loading,cards,shared,screens'] = process.argv;
const wanted = (name) => only.split(',').includes(name);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(city, { w = 1280, h = 720, ...settings } = {}, start = true) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript((s) => {
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'high', limitFps: false, trafficDensity: 1, ...s }));
  }, settings);
  await page.goto(`${url}?debug=1${start ? '&autostart=1' : ''}&city=${city}`);
  await page.waitForFunction((s) => window.__sawariEngine && document.body.dataset.state === s, start ? 'playing' : 'title', { timeout: 90000 });
  await page.waitForTimeout(9000);
  return page;
}

/** The taxi from ahead at the kerb, with the street behind it. */
const portrait = (page, [angle, distance, height, fov, aside, up = 1.55]) => page.evaluate(([angle, distance, height, fov, aside, up]) => {
  const e = window.__sawariEngine;
  e.stopSoftwareGlLoop();
  document.getElementById('ui-fit').style.display = 'none';
  const p = e.playerModel.root.position;
  const h = e.getPlayerHeadingRad();
  const side = e.currentCity.drivingSide === 'left' ? -1 : 1;
  const a = h + angle * side;
  e.camera.clearViewOffset();
  e.camera.fov = fov;
  e.camera.position.set(p.x + Math.sin(a) * distance, height, p.z + Math.cos(a) * distance);
  const b = a + Math.PI / 2;
  e.camera.lookAt(p.x + Math.sin(b) * aside * side, up, p.z + Math.cos(b) * aside * side);
  e.camera.updateProjectionMatrix();
  e.camera.updateMatrixWorld(true);
  e.cityWorld.setAllRound?.(true);
  for (let i = 0; i < 90; i++) e.cityWorld.updateStreaming(p.x, p.z, e.camera, 2);
  e.shadeAhead();
  e.renderer.render(e.scene, e.camera);
}, [angle, distance, height, fov, aside, up]);

/** The sun on the taxi's face, and nobody parked between it and the camera. */
const sunOnTaxi = async (page) => {
  await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.atmosphere.sunAzimuth = e.getPlayerHeadingRad() + 0.95 * (e.currentCity.drivingSide === 'left' ? -1 : 1);
    e.applyAtmosphere();
    e.traffic.fleet?.park([]);
  });
  await page.waitForTimeout(1500);
};

/** The picture and the logo of the loading screen: broad daylight, the sun on the taxi's face. */
if (wanted('loading')) {
  const page = await open('metro_central', { w: 2400, h: 1200, graphicsQuality: 'ultra', timeOfDay: 'day' });
  await sunOnTaxi(page);
  await portrait(page, [0.3, 6.2, 1.05, 54, -1.7, 2.1]);
  const shot = await page.screenshot();
  for (const [name, width, quality] of [['large', 2200, 62], ['small', 1200, 66]]) await sharp(shot).resize(width).webp({ quality, effort: 6 }).toFile(`${out}/assets/ui/loading-${name}.webp`);
  const tiny = await sharp(shot).resize(20, 10).webp({ quality: 40 }).toBuffer();
  console.log(`preview for index.html: data:image/webp;base64,${tiny.toString('base64')}`);
  await page.evaluate(() => {
    // The game's own logo, alone on nothing
    const logo = document.createElement('div');
    logo.id = 'only-logo';
    logo.innerHTML = '<span>SAWARI</span><i class="g-checker"></i>';
    logo.style.cssText = 'position:fixed;left:20px;top:40px;width:max-content;font:italic 800 300px/0.78 "Sawari Display";letter-spacing:-0.01em;z-index:99999;padding:20px 40px 20px 20px;color:#fff';
    logo.querySelector('i').style.cssText = 'display:block;height:32px;background:repeating-conic-gradient(#ffb21a 0 25%, #14161a 0 50%) 0 0 / 32px 32px;margin-top:34px;transform:skewX(-12deg)';
    document.body.append(logo);
    for (const o of document.querySelectorAll('#stage, pre')) o.style.display = 'none';
    document.documentElement.style.background = document.body.style.background = 'transparent';
  });
  await page.waitForTimeout(300);
  await sharp(await page.locator('#only-logo').screenshot({ omitBackground: true })).trim().resize(900).webp({ quality: 88, alphaQuality: 90 }).toFile(`${out}/assets/ui/logo.webp`);
  await page.close();
}

const VIEW = [0.5, 6.4, 1.5, 52, 0.6];
for (const city of wanted('cards') ? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile'] : []) {
  const page = await open(city, { timeOfDay: 'day' });
  // Cairo shows what only Cairo has
  if (city === 'cairo_nile') {
    await page.evaluate(() => {
      const [ui, e, id] = [window.__sawariUi, window.__sawariEngine, 'city_tuk_tuk'];
      const save = ui.saveData;
      ui.onSaveUpdated({ ...save, selectedVehicleId: id, ownedVehicles: { ...save.ownedVehicles, [id]: { ...Object.values(save.ownedVehicles)[0], id, paintHex: e.getVehicleSpec(id).defaultPaintHex } } });
      e.refreshPlayerAppearance(ui.saveData);
    });
    await page.waitForFunction(() => window.__sawariEngine.carFrame?.spec.id === 'city_tuk_tuk', null, { timeout: 30000 });
    await page.waitForTimeout(3000);
  }
  await sunOnTaxi(page);
  await portrait(page, VIEW);
  await sharp(await page.screenshot()).resize(960, 540).webp({ quality: 80 }).toFile(`${out}/assets/ui/cities/${city}.webp`);
  await page.close();
}

if (wanted('shared')) {
  const shared = await open('tokyo_shibuya', { w: 1200, h: 630, timeOfDay: 'day', trafficDensity: 0 });
  await sunOnTaxi(shared);
  await portrait(shared, [0.5, 6.9, 1.5, 50, 2.1]);
  await shared.evaluate(() => {
    const card = document.createElement('div');
    card.innerHTML = '<b>Sawari</b><span>3D taxi game</span><i>New York · London · Tokyo · Cairo</i>';
    card.style.cssText = "position:fixed;left:44px;bottom:40px;z-index:99;padding:18px 28px 20px;background:rgb(14 17 22 / 0.88);border-left:10px solid #ffb21a;color:#f4f1ea;font:600 30px/1.15 'Sawari Display';display:grid";
    card.querySelector('b').style.cssText = 'font:800 italic 92px/0.95 "Sawari Display"';
    card.querySelector('i').style.cssText = 'font-style:normal;color:#ffb21a;margin-top:6px';
    document.body.append(card);
  });
  await shared.waitForTimeout(600);
  await sharp(await shared.screenshot()).jpeg({ quality: 84, mozjpeg: true }).toFile(`${out}/social-preview.jpg`);
  await shared.close();
}

const save = async (page, name) => {
  const shot = await page.screenshot();
  await sharp(shot).webp({ quality: 82 }).toFile(`${out}/assets/ui/screens/${name}.webp`);
  await sharp(shot).resize(640).webp({ quality: 74 }).toFile(`${out}/assets/site/640/${name}.webp`);
  await sharp(shot).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/social/${name}.jpg`);
  await page.close();
};
const ride = async (page) => {
  await page.waitForFunction(() => window.__sawariEngine.jobs.pendingDispatchOffer, null, { timeout: 60000 });
  await page.evaluate(() => window.__sawariEngine.acceptDispatchOffer());
  await page.waitForTimeout(5000);
};
if (wanted('screens') || wanted('menus')) {
  if (wanted('screens')) {
    const drive = await open('london_thames');
    await ride(drive);
    await save(drive, 'drive');
    const inside = await open('tokyo_shibuya', { cameraMode: 'inside' });
    await inside.waitForFunction(() => document.body.dataset.view === 'inside');
    await ride(inside);
    await save(inside, 'inside');
  }
  for (const name of ['garage', 'cities']) {
    const page = await open('metro_central', {}, false);
    await page.click(`[data-open-modal=${name}]`);
    await page.waitForTimeout(5000);
    await save(page, name);
  }
}
await browser.close();
