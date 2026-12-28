#!/usr/bin/env node
/**
 * What a picture costs at the same places of the same drive: draw calls and triangles, by what they go to,
 * and the processor time of simulation and drawing. Several runs, so that chance can be told from change.
 *
 * Usage: [LOOK=hd] [CAMERA=inside] node scripts/check-budget.mjs <url> [cities] [quality] [runs] [times slower] [seconds of driving]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central', quality = 'lowest', runs = '3', slower = '6', seconds = '12'] = process.argv;
const { LOOK, CAMERA = 'chase' } = process.env;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const city of cities.split(',')) for (let run = 0; run < Number(runs); run++) {
  const page = await browser.newPage({ viewport: { width: 160, height: 74 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log('FAIL', city, e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality, cameraMode: CAMERA });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${LOOK ? `&look=${LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  // Both builds get the time to finish what they build
  await page.waitForFunction(() => window.__sawariEngine.traffic.agents.every((a) => a.resting || a.model || window.__sawariEngine.traffic.onlyFar) && window.__sawariEngine.pedestrians.walkers.every((w) => w.resting || w.rig), null, { timeout: 60000 }).catch(() => console.log('  not all built'));
  await page.evaluate(autodrive);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(slower) });
  const r = await page.evaluate(async (seconds) => {
    const e = window.__sawariEngine;
    const { renderer } = e;
    renderer.setAnimationLoop(null);
    const clock = () => Performance.prototype.now.call(performance);
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    const { info } = renderer;
    const own = renderer.renderBufferDirect;
    let by = null;
    const groups = () => [['taxi', e.playerModel?.root], ['traffic', e.traffic.group], ['people', e.pedestrians.group], ['city', e.cityWorld.worldGroup], ['cabin', e.cockpit?.group]];
    const list = [[], [], [], [], []];
    const sums = {};
    let counted = 0;
    for (let i = 0; i < seconds * 30; i++) {
      const a = clock();
      window.__step(false, 9);
      const b = clock();
      // Counting costs time of its own: only in every tenth picture, and that one is not timed
      const count = i % 10 === 5;
      by = count ? {} : null;
      if (count) renderer.renderBufferDirect = function (c, s, g, m, o) {
        const before = info.render.triangles;
        own.apply(this, arguments);
        let k = 'other';
        const all = groups();
        for (let q = o; q; q = q.parent) { const hit = all.find(([, root]) => root === q); if (hit) k = hit[0]; }
        by[k] ??= [0, 0];
        by[k][0]++;
        by[k][1] += info.render.triangles - before;
      };
      // Mirrors and shadows count as well
      info.autoReset = false;
      info.reset();
      e.drawScene();
      const c = clock();
      renderer.renderBufferDirect = own;
      if (count) {
        counted++;
        for (const [k, [n, t]] of Object.entries(by)) { sums[k] ??= [0, 0]; sums[k][0] += n; sums[k][1] += t; }
      } else { list[0].push(b - a); list[1].push(c - b); }
      list[2].push(info.render.calls);
      list[3].push(info.render.triangles / 1000);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      await new Promise((go) => setTimeout(go, 0));
    }
    const at = (l, k) => [...l].sort((x, y) => x - y)[Math.floor((l.length - 1) * k)];
    const line = (l, digits) => `${at(l, 0.5).toFixed(digits)}/${at(l, 0.95).toFixed(digits)}`;
    return {
      text: `sim ${line(list[0], 1)} draw ${line(list[1], 1)} ms   calls ${line(list[2], 0)}   ktri ${line(list[3], 0)}   textures ${info.memory.textures} programs ${info.programs.length}   end ${Math.round(e.lastPlayerX)},${Math.round(e.lastPlayerZ)}   cars ${e.traffic.agents.filter((x) => !x.resting).length} people ${e.pedestrians.walkers.filter((x) => !x.resting).length}`,
      by: Object.entries(sums).map(([k, [n, t]]) => `${k} ${(n / counted).toFixed(0)}c ${(t / counted / 1000).toFixed(0)}k`).join(', '),
    };
  }, Number(seconds));
  console.log(`${city} ${quality} ${CAMERA} x${slower}  ${r.text}\n   ${r.by}`);
  await page.close();
}
await browser.close();
