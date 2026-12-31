#!/usr/bin/env node
/**
 * Films shots from the running game, picture by picture on a clock of its own, so that a slow machine gives the same
 * smooth film as a fast one. Everything in them happens in the game; only the camera may stand elsewhere than the
 * player's, and the buttons over the picture are left out where a shot does not ask for them.
 *
 * Usage: [SIZE=1280x720] [FPS=24] [SOUND=1] node scripts/film-shots.mjs <url of the game> <folder> <list> [shot,shot] [quality]
 * `list` is a file in scripts/shots. Gives <folder>/<shot>/0000.jpg …, and <shot>.wav with SOUND.
 * With DENSE=2 the page is half as large and twice as dense: the game's own signs and cards are then twice as big.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { startSound, takeSound } from './lib/gameSound.mjs';
import { stage } from './lib/stage.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, folder, list, only, quality = 'high'] = process.argv;
const { SHOTS } = await import(pathToFileURL(path.resolve(list)).href);
const [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const FPS = Number(process.env.FPS ?? 24);
const dense = Number(process.env.DENSE ?? 1);
fs.mkdirSync(folder, { recursive: true });
let bad = 0;
for (const name of only?.split(',') ?? Object.keys(SHOTS)) {
  const shot = SHOTS[name];
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W / dense, height: H / dense }, deviceScaleFactor: dense, serviceWorkers: 'block' });
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  page.on('console', (m) => m.text().startsWith('film') && console.log(name, m.text()));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality, trafficDensity: shot.traffic ?? 0.8, pedestrianDensity: 1, timeOfDay: shot.time ?? 'day', weather: shot.weather ?? 'clear', ...shot.settings });
  await page.goto(`${url}?debug=1${shot.title ? '' : '&autostart=1'}&city=${shot.city}`);
  await page.waitForFunction((s) => window.__sawariEngine && document.body.dataset.state === s, shot.title ? 'title' : 'playing');
  if (shot.car) {
    await page.evaluate((v) => {
      const ui = window.__sawariUi;
      const save = ui.saveData;
      ui.onSaveUpdated({ ...save, selectedVehicleId: v, ownedVehicles: { ...save.ownedVehicles, [v]: { ...save.ownedVehicles.compact_hatch, id: v, paintHex: window.__sawariEngine.getVehicleSpec(v).defaultPaintHex } } });
      window.__sawariEngine.refreshPlayerAppearance(ui.saveData);
    }, shot.car);
    if (!shot.title) await page.waitForFunction((v) => window.__sawariEngine.carFrame?.spec.id === v, shot.car);
  }
  await page.waitForTimeout(shot.title ? 4000 : 6000);
  await page.evaluate(autodrive);
  await page.evaluate(stage);
  const setup = await page.evaluate(([shot, prepare]) => window.__stage.prepare(shot, (0, eval)(prepare)), [{ title: shot.title, at: shot.at, pace: shot.pace }, String(shot.prepare ?? null)]);
  // What has just come near is still being built
  await page.waitForTimeout(shot.settle ?? 4000);
  await page.evaluate((cam) => { window.__stage.cam = (0, eval)(cam); }, String(shot.cam ?? null));
  if (shot.lead) await page.evaluate(([lead, dt]) => { for (let t = 0; t < lead; t += dt) window.__stage.step(dt, false); }, [shot.lead, 1 / FPS]);
  if (shot.from) await page.evaluate(([from, dt]) => { const f = (0, eval)(from); for (let i = 0; i < 90 / dt && !f(window.__sawariEngine); i++) window.__stage.step(dt, false); }, [String(shot.from), 1 / FPS]);
  await page.waitForTimeout(1500);
  const dir = path.join(folder, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const n = Math.round(shot.sec * FPS);
  if (process.env.SOUND) await page.evaluate(startSound, [n / FPS, FPS]);
  const events = Object.entries(shot.events ?? {}).map(([t, f]) => [Math.round(Number(t) * FPS), String(f)]);
  // STEP=6 takes every sixth picture only, to see a shot before it is made
  const every = Number(process.env.STEP ?? 1);
  let back = 0;
  for (let i = 0; i < n; i++) {
    if (process.env.SOUND) await page.evaluate((i) => window.__sound.at(i), i);
    for (const [t, f] of events) if (t === i) await page.evaluate((f) => (0, eval)(f)(window.__sawariEngine), f);
    const shown = i % every === 0;
    const file = path.join(dir, `${String(i / every).padStart(4, '0')}.jpg`);
    const r = await page.evaluate(([dt, shown, hud]) => {
      const moved = window.__stage.step(dt, shown);
      return { moved, data: shown && !hud ? window.__sawariEngine.renderer.domElement.toDataURL('image/jpeg', 0.95) : null };
    }, [1 / FPS, shown, Boolean(shot.hud)]);
    // Nothing in a film may roll backwards by mistake
    if (r.moved < -0.004) back++;
    if (process.env.SOUND) await page.evaluate(() => window.__sound.go());
    if (r.data) fs.writeFileSync(file, Buffer.from(r.data.split(',')[1], 'base64'));
    else if (shown) await page.screenshot({ path: file, type: 'jpeg', quality: 94 });
  }
  if (process.env.SOUND) fs.writeFileSync(path.join(folder, `${name}.wav`), Buffer.from(await page.evaluate(takeSound), 'base64'));
  if (back) bad++;
  console.log(back ? 'FAIL' : 'ok  ', name, `${n} pictures`, back ? `${back} of them with the taxi rolling back` : '', setup ?? '');
  await browser.close();
}
process.exit(bad ? 1 : 0);
