#!/usr/bin/env node
/**
 * One vehicle from the front, the side, the rear and three-quarter, beside each other, in the
 * light of the garage. For looking at a new model before it goes into the game.
 *
 * Usage: node scripts/render-views.mjs <url of a running build> <vehicle class> <paint,paint> <file.jpg>
 * Needs playwright and sharp (TOOLS_DIR).
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const sharp = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'))('sharp');
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, id, paints, out] = process.argv;
const [W, H] = [640, 480];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.goto(`${url}?debug=1`);
await page.waitForFunction(() => window.__sawariEngine && document.getElementById('loader').hidden, null, { timeout: 60000 });
await page.evaluate(() => {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  e.stopSoftwareGlLoop?.();
  document.querySelector('.menu-item[data-open-modal="garage"]').click();
});
// Front, side, rear, three-quarter
const VIEWS = [[0, 0.08], [Math.PI / 2, 0.08], [Math.PI, 0.1], [0.72, 0.2]];
const tiles = [];
for (const [row, paint] of paints.split(',').entries()) for (const [column, [yaw, pitch]] of VIEWS.entries()) {
  const shot = await page.evaluate(async ([id, paint, yaw, pitch, W, H]) => {
    const e = window.__sawariEngine;
    const room = e.getShowroom();
    // Built anew for each paint; a model may look different with it
    if (window.__paint !== paint) {
      window.__paint = paint;
      const spec = e.getVehicleSpec('compact_hatch');
      await room.show({ ...spec, id, vehicleClass: id }, { paintHex: paint, plateText: 'SWR-742', damage: { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 } }, 1);
    }
    room.setFreeArea(null);
    room.wanted = { yaw, pitch, zoom: 0.74 };
    for (let i = 0; i < 90; i++) {
      room.idle = 0;
      room.update(0.05, W, H);
    }
    e.drawScene();
    return e.renderer.domElement.toDataURL('image/png');
  }, [id, paint, yaw, pitch, W, H]);
  tiles.push({ input: await sharp(Buffer.from(shot.split(',')[1], 'base64')).resize(W, H).toBuffer(), left: column * W, top: row * H });
}
await browser.close();
await sharp({ create: { width: W * VIEWS.length, height: H * paints.split(',').length, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 86 }).toFile(out);
