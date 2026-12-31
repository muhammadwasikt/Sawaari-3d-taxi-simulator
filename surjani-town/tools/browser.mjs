// Shared by the checks: serves dist/ and opens the game in Chromium.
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
export async function open(browser, url, { width = 1280, height = 720, touch = false, level = 'high', language = 'roman', query = 'debug=1', scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale });
  await context.addInitScript((s) => { if (!localStorage.getItem('surjani-settings')) localStorage.setItem('surjani-settings', s); }, JSON.stringify({ level, language }));
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|GL Driver/.test(m.text()))) errors.push(m.text().slice(0, 600)); });
  page.on('pageerror', (e) => errors.push(String(e.stack).slice(0, 600)));
  await page.goto(`${url}?${query}`);
  await page.waitForSelector('.menu, .name .tag[dir=ltr]', { timeout: 60000 });
  if (await page.$('.name .tag[dir=ltr]')) throw new Error('the game shows its error page: ' + errors.join('\n'));
  return { page, errors, context };
}

export async function play(page) {
  await page.click('.main');
  await page.waitForSelector('.hud');
}

/** Puts the player somewhere and draws frames until all chunks stand. yaw 0 looks north, turning right. */
export const look = (page, x, z, yaw, pitch = 0.05) => page.evaluate(async ([x, z, yaw, pitch]) => {
  const g = globalThis.surjani;
  g.walker.place(x, 0.1, z);
  g.follow.yaw = yaw; g.follow.pitch = pitch;
  await g.settle?.();
  await new Promise((r) => { let n = 6; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); });
  const c = g.counters, s = g.scene;
  return { draws: c?.drawCallsCounter.current, tris: Math.round(s.getActiveIndices() / 3) };
}, [x, z, yaw, pitch]);
