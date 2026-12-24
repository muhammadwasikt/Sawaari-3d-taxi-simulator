#!/usr/bin/env node
/**
 * Renders the app icons from the game's own taxi. The smallest are drawn: public/icon.svg, made by hand.
 * The build gives each picture an address with a piece of its content (site/icons.ts).
 *
 * Usage: node scripts/render-icons.mjs <url of a running build> [public-dir]
 * Needs playwright and sharp, outside the game's own dependencies (TOOLS_DIR for sharp).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const sharp = need('sharp');
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, out = 'public'] = process.argv;
const N = 1024;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: N, height: N } });
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.goto(`${url}?debug=1`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'title', null, { timeout: 60000 });
const shots = await page.evaluate(async (n) => {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  e.stopSoftwareGlLoop?.();
  e.setGaragePreviewMode(true);
  const room = e.getShowroom();
  const spec = e.getVehicleSpec('compact_hatch');
  const clean = { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 };
  await room.show(spec, { paintHex: '#ffab0a', plateText: '', damage: clean }, 1);
  e.renderer.setPixelRatio(2);
  e.renderer.setSize(n, n);
  room.update(0.001, n, n);
  const car = room.shown.at(-1);
  car.phase = 1;
  car.holder.position.set(0, 0, 0);
  car.mirror.visible = false;
  car.model.contactShadow.visible = false;
  for (const o of room.scene.children) if (o !== room.table && !o.isLight) o.visible = false;
  // Lamps on, so the face of the car stays readable when the icon is tiny
  for (const m of car.model.headlightMaterials) m.emissiveIntensity = 5;
  room.scene.fog = null;
  room.scene.environmentIntensity = 1.25;
  const cam = room.camera;
  cam.clearViewOffset();
  cam.fov = 34;
  cam.aspect = 1;
  cam.position.set(2.9, 1.7, 5.3);
  cam.lookAt(0.02, 0.74, 0.3);
  cam.updateProjectionMatrix();
  return [0x000000, 0xffffff].map((back) => {
    room.scene.background.setHex(back);
    e.drawScene();
    return e.renderer.domElement.toDataURL('image/png');
  });
}, N);
await browser.close();

const [black, white] = await Promise.all(shots.map((s) => sharp(Buffer.from(s.split(',')[1], 'base64')).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
const { width, height } = black.info;
const rgba = Buffer.alloc(width * height * 4);
for (let i = 0; i < width * height; i++) {
  const a = 255 - Math.max(0, white.data[i * 3 + 1] - black.data[i * 3 + 1]);
  for (let c = 0; c < 3; c++) rgba[i * 4 + c] = a ? Math.min(255, (black.data[i * 3 + c] * 255) / a) : 0;
  rgba[i * 4 + 3] = a;
}
const car = await sharp(rgba, { raw: { width, height, channels: 4 } }).trim({ threshold: 4 }).modulate({ saturation: 1.12, brightness: 1.06 }).png().toBuffer();

/** `radius` rounds the corners, `fit` is the share of the width the car takes. */
async function icon(radius, fit) {
  const S = 1024;
  const cell = 64;
  const squares = [];
  for (let x = 0; x < S / cell; x++) for (let y = 0; y < 2; y++) if ((x + y) % 2) squares.push(`<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}"/>`);
  const ground = 0.79 - (0.9 - fit) * 0.35;
  const back = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}"><defs>
    <radialGradient id="g" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#2fa3b8"/><stop offset=".55" stop-color="#12586b"/><stop offset="1" stop-color="#0a2c38"/></radialGradient>
    <radialGradient id="s"><stop offset=".35" stop-color="#04090c" stop-opacity=".75"/><stop offset="1" stop-color="#04090c" stop-opacity="0"/></radialGradient></defs>
    <rect width="${S}" height="${S}" fill="url(#g)"/>
    <g transform="translate(0 ${S * (ground - 0.075)})"><rect width="${S}" height="${S}" fill="#ffb21a"/><g fill="#14181e">${squares.join('')}</g></g>
    <ellipse cx="${S / 2}" cy="${S * ground}" rx="${S * fit * 0.54}" ry="${S * 0.075}" fill="url(#s)"/></svg>`;
  const w = Math.round(S * fit);
  const top = await sharp(car).resize({ width: w }).toBuffer({ resolveWithObject: true });
  const flat = await sharp(Buffer.from(back)).resize(S, S)
    .composite([{ input: await sharp(top.data).extract({ left: Math.max(0, Math.round((w - S) / 2)), top: 0, width: Math.min(w, S), height: top.info.height }).toBuffer(), left: Math.max(0, Math.round((S - w) / 2)), top: Math.round(S * (ground + 0.025) - top.info.height) }]).png().toBuffer();
  if (!radius) return flat;
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><rect width="${S}" height="${S}" rx="${radius}"/></svg>`;
  return sharp(flat).composite([{ input: Buffer.from(mask), blend: 'dest-in' }]).png().toBuffer();
}

const rounded = await icon(200, 0.9);
const square = await icon(0, 0.74);
/** Browser tabs show 16 to 48 px, so the car fills the whole picture there. */
const tiny = await icon(200, 1.02);
const png = (src, n, sharpen = 0) => {
  const s = sharp(src).resize(n, n, { kernel: 'lanczos3' });
  return (sharpen ? s.sharpen(sharpen) : s).png({ compressionLevel: 9, palette: true, quality: 92, effort: 10 }).toBuffer();
};
const save = (name, data) => {
  fs.writeFileSync(path.join(out, name), data);
  console.log(name, data.length);
};
save('pwa-192x192.png', await png(rounded, 192));
save('pwa-512x512.png', await png(rounded, 512));
save('pwa-maskable-512x512.png', await png(square, 512));
save('apple-touch-icon.png', await png(await icon(0, 0.84), 180));
save('icon-96.png', await png(tiny, 96, 0.6));
// An .ico file may hold PNG pictures
const sizes = [16, 32, 48];
// A photo turns to mush below 48 px, so the smallest two are the drawn version
const flat = fs.readFileSync(path.join(out, 'icon.svg'));
const parts = await Promise.all(sizes.map((n) => (n < 48 ? sharp(flat, { density: 300 }).resize(n, n).png({ compressionLevel: 9 }).toBuffer() : png(tiny, n, 0.8))));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((n, i) => {
  const o = 6 + i * 16;
  head[o] = head[o + 1] = n;
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(parts[i].length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += parts[i].length;
});
save('favicon.ico', Buffer.concat([head, ...parts]));
