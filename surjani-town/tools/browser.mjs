// Shared by the checks: serves dist/ and opens the game in Chromium.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
export const OUT = process.env.OUT || new URL('../dist-shots/', import.meta.url).pathname;

export async function serve(port = 3101) {
  const url = `http://localhost:${port}/`;
  const up = () => fetch(url).then((r) => r.ok, () => false);
  if (await up()) return { url, stop() {} };
  const child = spawn('npx', ['vite', 'preview', `--port=${port}`, '--strictPort'], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore', detached: true });
  for (let i = 0; i < 80 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
  return { url, stop: () => { try { process.kill(-child.pid); } catch { /* gone */ } } };
}

export const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** A page with the game loaded and the start screen up. `errors` collects everything the console complains about. */
export async function open(browser, url, { width = 1280, height = 720, touch = false, level = 'high', query = 'debug=1', scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale, reducedMotion: 'reduce' });
  await context.addInitScript((s) => { if (!localStorage.getItem('surjani-settings')) localStorage.setItem('surjani-settings', s); }, JSON.stringify({ level }));
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|GL Driver/.test(m.text()))) errors.push(m.text().slice(0, 600)); });
  page.on('pageerror', (e) => errors.push(String(e.stack).slice(0, 600)));
  await page.goto(`${url}play/?${query}`);
  await page.waitForSelector('.title, .fail', { timeout: 60000 });
  if (await page.$('.fail')) throw new Error('the game shows its error page: ' + errors.join('\n'));
  return { page, errors, context };
}

export async function play(page) {
  await page.evaluate(() => document.querySelector('.title')?.click());
  await page.waitForSelector('.menu');
  await page.evaluate(() => document.querySelector('.menu button').click());
  await page.waitForSelector('.hud');
}

/** Stops the clock of the game: from here on it draws only when asked, which spares this machine. */
export const freeze = (page) => page.evaluate(() => globalThis.surjani.engine.stopRenderLoop());

/** A still of a place without the menus. at = [x, z, yaw (0 north, turning right), pitch, height of the eye]; hour and grey set the sky. */
export async function still(page, file, at, { hour, grey, body = false } = {}) {
  const [data, m] = await page.evaluate(async ([[x, z, yaw, pitch = 0.02, high = 1.6], hour, grey, body]) => {
    const g = globalThis.surjani;
    g.walker.place(x, 0.1, z);
    if (hour !== undefined) { g.sky.hour = hour; g.sky.grey = grey; g.sky.apply(); }
    await g.settle();
    g.life.eye = { x, z, yaw };
    for (const d of g.life.traffic.list) d.car.free();
    g.life.traffic.list.length = g.life.walkers.list.length = 0;
    g.life.arrive();
    for (let i = 0; i < 240; i++) g.life.step(1 / 60, { x: 0, y: 0, run: false, jump: false, use: false, brake: false, yaw });
    g.free = { x, y: high, z, yaw, pitch }; g.hidden = !body;
    for (let i = 0; i < 50; i++) g.draw(0); // the circle of full detail settles
    g.frame(0.016); g.frame(0.016);
    const url = document.getElementById('view').toDataURL('image/jpeg', 0.92);
    const m = { draws: g.counters.drawCallsCounter.current, ktris: Math.round(g.scene.getActiveIndices() / 3000) };
    g.free = null;
    return [url, m];
  }, [at, hour, grey, body]);
  if (file) fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  return m;
}
