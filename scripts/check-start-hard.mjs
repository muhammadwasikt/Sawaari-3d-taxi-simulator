#!/usr/bin/env node
/**
 * Starts the game on imitated phones that refuse things: the 3D graphics once, several times, only
 * with smooth edges or for ever; the memory of the physics engine; a graphics context lost at some
 * moment of the start; storage refused; a page closed by the phone. The taxi must drive in the end,
 * with Drive pressed once. Only "for ever" may end in the page with the reason.
 *
 * Usage: node scripts/check-start-hard.mjs <folder of a build> [part of a scenario's name]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(process.argv[2]);
const only = process.argv[3] ?? '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp' };

/** gl: refusals; edges: refuses smooth edges; wasm: refusals; lose: at this step of the start; back: context returns */
const all = [];
const add = (name, how, end = 'drives') => all.push({ name, how, end });
for (const n of [1, 2, 3, 5]) add(`graphics refused ${n} times`, { gl: n, upright: n === 2 });
add('graphics refused for ever', { gl: 1e9 }, 'GL-1');
add('no WebGL 2 at all', { gl: 1e9, bare: true }, 'GL-0');
add('graphics only without smooth edges', { edges: true });
add('graphics refused twice, back after Try again', { gl: 1e9, mends: true }, 'mends');
for (const n of [1, 2]) add(`physics memory refused ${n} times`, { wasm: n, upright: n === 1 });
add('physics memory refused for ever', { wasm: 1e9 }, 'MEM-1');
add('memory refused 3 times for all programs, at every load', { wasm: 3, each: true });
for (const ms of [0, 150, 600, 1200]) for (const back of [true, false]) add(`graphics lost ${ms} ms after they were opened, ${back ? 'come back' : 'gone'}`, { soon: ms, back });
add('graphics lost at 150 ms at every load', { soon: 150, back: false, each: true });
add('graphics lost at 600 ms at every load', { soon: 600, back: false, each: true });
add('Drive tapped while the page loads again', { reloads: true });
for (const step of ['car', 'streets', 'traffic', 'light', 'ready']) for (const back of [true, false]) add(`graphics lost at ${step}, ${back ? 'come back' : 'gone'}`, { lose: step, back, upright: back });
add('an error while the city is built', { breaks: 1 });
add('errors for ever', { breaks: 1e9 }, 'MEM-2');
add('graphics refused 3 times, files fail', { gl: 3, net: true });
add('physics refused twice, files fail', { wasm: 2, net: true });
add('no storage, an error while the city is built', { breaks: 1, storage: false });
add('returning, graphics refused twice', { gl: 2, returning: true });
add('returning, graphics lost and gone', { lose: 'streets', back: false, returning: true });
add('the phone closed the last start', { closed: true });

const breakThings = ({ soon, each, reloads, gl = 0, edges, bare, wasm = 0, lose, back, breaks = 0, storage, closed, mends }) => {
  if (each) window.name = '';
  const count = (key, most) => {
    // Counted over reloads, as a phone does not begin anew with the page
    const n = Number((window.name.match(new RegExp(`${key}:(\\d+)`)) ?? [0, 0])[1]) + 1;
    window.name = window.name.replace(new RegExp(`${key}:\\d+;`), '') + `${key}:${n};`;
    return n <= most;
  };
  if (storage === false) for (const what of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) Object.defineProperty(window, what, { get: () => { throw new DOMException('Access is denied', 'SecurityError'); } });
  if (closed && !window.name.includes('closed')) {
    window.name += 'closed;';
    localStorage.setItem('sawari_running_v1', String(Date.now() - 20000));
  }
  if (bare) delete window.WebGL2RenderingContext;
  // What is open at once
  const opened = [];
  Object.defineProperty(window, '__contexts', { get: () => opened.filter((c) => !c.isContextLost()).length });
  const real = HTMLCanvasElement.prototype.getContext;
  const known = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (kind, how) {
    if (kind !== 'webgl2' || known.has(this)) return real.call(this, kind, how);
    if (bare || (edges && how?.antialias) || (!(mends && window.name.includes('mended')) && gl && count('gl', gl))) {
      this.dispatchEvent(new WebGLContextEvent('webglcontextcreationerror', { statusMessage: 'imitated refusal' }));
      return null;
    }
    known.add(this);
    const made = real.call(this, kind, how);
    if (made) opened.push(made);
    if (made && soon !== undefined && count('soon', 1)) setTimeout(() => {
      const ext = made.getExtension('WEBGL_lose_context');
      ext.loseContext();
      if (back) setTimeout(() => ext.restoreContext(), 700);
    }, soon);
    return made;
  };
  const make = WebAssembly.instantiate;
  WebAssembly.instantiate = async (...a) => {
    if (wasm && count('wasm', wasm)) throw new RangeError('WebAssembly.instantiate(): Out of memory: Cannot allocate Wasm memory for new instance');
    return make(...a);
  };
  // The finger comes down in the moment in which the page is on its way out, and nothing after that arrives
  if (reloads && count('reload', 1)) {
    const seen = setInterval(() => {
      const button = document.querySelector('.title-play');
      if (!button || !window.__sawariLoader) return;
      clearInterval(seen);
      location.reload();
      button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    }, 5);
  }
  addEventListener('DOMContentLoaded', () => {
    if (!lose && !breaks) return;
    const seen = setInterval(() => {
      const loader = window.__sawariLoader;
      if (!loader) return;
      clearInterval(seen);
      const step = loader.step;
      loader.step = function (name) {
        step.call(this, name);
        if (breaks && name === 'traffic' && count('breaks', breaks)) throw new RangeError('Array buffer allocation failed');
        if (name !== lose || !count('lose', 1)) return;
        const ext = document.getElementById('sawari-canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
        ext.loseContext();
        if (back) setTimeout(() => ext.restoreContext(), 1200);
      };
    }, 1);
  });
};

let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function run({ name, how, end }) {
  const failed = new Map();
  let broken = how.net;
  const server = http.createServer((q, r) => {
    const file = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html').replace(/^\/play$/, '/play.html');
    const full = path.join(root, file);
    if (!fs.existsSync(full)) return r.writeHead(404).end();
    if (broken && file !== '/play.html' && !failed.has(file)) return failed.set(file, 1), r.destroy();
    r.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(fs.readFileSync(full));
  });
  await new Promise((done) => server.listen(0, done));
  const context = await browser.newContext({ viewport: how.upright ? { width: 390, height: 844 } : { width: 844, height: 390 }, isMobile: true, hasTouch: true, serviceWorkers: how.returning ? 'allow' : 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const url = `http://localhost:${server.address().port}/play?debug=1`;
  const page = await context.newPage();
  const start = Date.now();
  let [state, detail, presses] = ['', '', 0];
  const says = new Set();
  try {
    if (how.returning) {
      await page.goto(url);
      await page.waitForFunction(() => window.__sawariEngine && document.getElementById('loader').hidden, null, { timeout: 90000 });
      await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 60000 });
      await page.goto('about:blank');
    }
    await page.addInitScript(breakThings, how);
    await page.goto(url);
    while (Date.now() - start < 150000) {
      const s = await page.evaluate(() => ({ state: document.body.dataset.state, hidden: document.getElementById('loader')?.hidden, says: document.querySelector('.ld-step')?.textContent, drive: Boolean(document.querySelector('.title-play')) })).catch(() => null);
      if (s?.says) says.add(s.says);
      if (s?.state === 'plain' && (await page.$('.why'))) {
        detail = await page.evaluate(() => document.querySelector('.why').textContent);
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.why')).borderLeftStyle === 'solid', null, { timeout: 5000 });
        const at = await page.evaluate(() => document.querySelector('.why').getBoundingClientRect().top);
        state = /Code: (\S+)/.exec(detail)[1];
        if (at > 330) state += ' too far down';
        if (end === 'mends' && presses === 1) {
          presses++;
          await page.evaluate(() => (window.name += 'mended;'));
          await Promise.all([page.waitForEvent('load', { timeout: 40000 }), page.click('.notice .cta')]);
          continue;
        }
        break;
      }
      if (s?.state === 'title' && s.drive && (presses === 0 || presses === 2) && !how.reloads) {
        await page.tap('.title-play', { timeout: 2000 }).then(() => presses++, () => {});
      }
      if (s?.state === 'playing' && s.hidden) {
        state = 'drives';
        break;
      }
      await new Promise((go) => setTimeout(go, 150));
    }
    if (state === 'drives') {
      const r = await page.evaluate(async () => {
        const e = window.__sawariEngine;
        await e.nextPicture();
        return { contexts: window.__contexts, light: window.__sawariLight, tier: e.tier, ratio: e.renderer.getPixelRatio(), lost: e.renderer.getContext().isContextLost(), told: window.dataLayer?.filter((d) => /^game_/.test(d.event)).map((d) => d.event).join() };
      });
      detail = JSON.stringify(r);
      if (r.lost) state = 'black';
      if (r.contexts > 1 && !how.edges) state = `${r.contexts} contexts`;
      if (how.closed && !r.light) state = 'not light';
    }
  } catch (err) {
    detail = err.message.split('\n')[0];
  }
  const good = state === (end === 'mends' ? 'drives' : end);
  if (!good) bad++;
  console.log(good ? 'ok  ' : 'FAIL', `${name}: ${state || 'nothing'} after ${Math.round((Date.now() - start) / 1000)} s`, detail, says.has('Preparing 3D, one moment') ? '(said it prepares 3D)' : '');
  await context.close();
  server.close();
}
const queue = all.filter((s) => s.name.includes(only));
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'It drives on every phone that gives anything at all.');
process.exit(bad ? 1 : 0);
