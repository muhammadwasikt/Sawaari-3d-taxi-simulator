#!/usr/bin/env node
/**
 * Renders the small pictures in the garage strip from the game's own models.
 *
 * Usage: node scripts/render-car-pictures.mjs <url of a running build> [out-dir]
 * Needs playwright and sharp, outside the game's own dependencies (TOOLS_DIR for sharp).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const sharp = need('sharp');
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, out = 'public/assets/ui/cars'] = process.argv;
const [W, H] = [264, 168];

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W * 3, height: H * 3 } });
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.goto(`${url}?debug=1`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'title', null, { timeout: 60000 });
const ids = await page.evaluate(() => {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  e.stopSoftwareGlLoop?.();
  document.querySelector('[data-open-modal="garage"]').click();
  return [...document.querySelectorAll('.gar-strip button')].map((b) => b.dataset.value);
});
fs.mkdirSync(out, { recursive: true });
for (const id of ids) {
  const shots = await page.evaluate(async (car) => {
    const e = window.__sawariEngine;
    const room = e.getShowroom();
    document.querySelector(`.gar-strip [data-value="${car}"]`).click();
    for (let i = 0; i < 100 && room.currentId !== car; i++) await new Promise((r) => setTimeout(r, 50));
    room.setFreeArea(null);
    room.wanted = { yaw: 0.72, pitch: 0.17, zoom: 0.92 };
    for (let i = 0; i < 80; i++) room.update(0.05, innerWidth, innerHeight);
    const sign = room.shown.at(-1).holder.getObjectByName('taxi_sign_group');
    for (const o of room.scene.children) if (o !== room.table && !o.isLight) o.visible = false;
    room.shown.at(-1).mirror.visible = false;
    void sign;
    return [0x000000, 0xffffff].map((back) => {
      room.scene.background.setHex(back);
      room.scene.fog = null;
      e.drawScene();
      return e.renderer.domElement.toDataURL('image/png');
    });
  }, id);
  const [black, white] = await Promise.all(shots.map((s) => sharp(Buffer.from(s.split(',')[1], 'base64')).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  const { width, height } = black.info;
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const a = 255 - Math.max(0, white.data[i * 3 + 1] - black.data[i * 3 + 1]);
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = a ? Math.min(255, (black.data[i * 3 + c] * 255) / a) : 0;
    rgba[i * 4 + 3] = a;
  }
  const file = path.join(out, `${id}.webp`);
  await sharp(rgba, { raw: { width, height, channels: 4 } }).trim({ threshold: 4 }).resize(W, H, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 82 }).toFile(file);
  console.log(id, fs.statSync(file).size);
}
await browser.close();
