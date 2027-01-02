#!/usr/bin/env node
/**
 * Every car in the showroom, from four sides, while the rickshaw is the player's own car: parts of it share their
 * surfaces with the one on the street, which are plain on the lowest step. Nothing may be missing, as it is when a
 * shader cannot be built.
 *
 * Usage: node scripts/check-garage.mjs <url of a running build> [folder for pictures] [qualities]      Needs playwright.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots, qualities = 'lowest,low'] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
const OWN = 'city_tuk_tuk';
const failures = [];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const graphicsQuality of qualities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
  page.on('console', (m) => /GL_INVALID|has been removed/.test(m.text()) && failures.push(`${graphicsQuality}: ${m.text().slice(0, 400)}`));
  page.on('pageerror', (e) => failures.push(`${graphicsQuality}: page error: ${e.message}`));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality });
  await page.goto(`${url}?debug=1&autostart=1&city=cairo_nile`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 200000 });
  const cars = await page.evaluate(async (own) => {
    const [e, ui] = [window.__sawariEngine, window.__sawariUi];
    const s = structuredClone(e.saveData);
    s.ownedVehicles[own] = { ...Object.values(s.ownedVehicles)[0], id: own };
    const before = e.playerModel;
    e.refreshPlayerAppearance({ ...s, selectedVehicleId: own });
    for (let i = 0; i < 200 && e.playerModel === before; i++) await new Promise((go) => setTimeout(go, 200));
    ui.activeModal = 'garage';
    ui.render();
    return 9;
  }, OWN);
  const seen = new Set();
  for (let i = 0; i < cars; i++) {
    await page.waitForFunction((seen) => { const id = window.__sawariEngine.showroom?.currentId; return id && !seen.includes(id); }, [...seen], { timeout: 60000 });
    const id = await page.evaluate(() => window.__sawariEngine.showroom.currentId);
    seen.add(id);
    for (const [side, yaw] of [0.62, 2.2, 3.76, 5.33].entries()) {
      const picture = await page.evaluate((yaw) => {
        const e = window.__sawariEngine;
        const s = e.showroom;
        s.calm = true;
        s.setFreeArea({ x: 0, y: 0, width: 640, height: 360 });
        s.wanted.yaw = s.yaw = yaw;
        s.wanted.pitch = s.pitch = 0.2;
        for (let i = 0; i < 40; i++) s.update(0.05, 640, 360);
        s.yaw = s.wanted.yaw = yaw;
        s.update(0, 640, 360);
        e.drawScene();
        return e.renderer.domElement.toDataURL();
      }, yaw);
      if (shots) fs.writeFileSync(`${shots}/${id}_${graphicsQuality}_${side}.png`, Buffer.from(picture.split(',')[1], 'base64'));
    }
    await page.evaluate(() => window.__sawariUi.garage.step(1));
  }
  const [own, faults] = await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.lookForFaults();
    return [e.saveData.selectedVehicleId, [...new Set(e.shaderFaults)]];
  });
  for (const f of faults) failures.push(`${graphicsQuality}: shader: ${f}`);
  if (own !== OWN) failures.push(`${graphicsQuality}: the own car is ${own}, nothing was tested`);
  console.log(`${graphicsQuality}: ${[...seen].join(', ')}`);
  await page.close();
}
await browser.close();
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `${failures.length} faults` : 'every car is whole');
process.exit(failures.length ? 1 : 0);
