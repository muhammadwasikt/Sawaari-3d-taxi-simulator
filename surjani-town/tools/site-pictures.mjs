// Takes the pictures of the website from the running game. node tools/site-pictures.mjs -> site/media/*.jpg (made to webp by site-pictures.py)
import fs from 'node:fs';
import { freeze, launch, open, OUT, play, serve, still } from './browser.mjs';

const LIST = { // x, z, yaw, pitch, height; hour, grey
  hero: [[-49.5, 232, 3.1, 0.03, 2.3], 9, 0.1], bazaar: [[-47.6, 219, 3.2, 0.04, 1.7], 10, 0.1], lane: [[358, -106, 3.12, 0.0, 1.6], 9, 0.15], pavers: [[429, 117, -1.63, 0.0, 1.6], 11, 0.1],
  evening: [[-325, -89, 1.51, 0.0, 1.9], 17.6, 0.25], trees: [[-414, -121, 3.07, 0.0, 1.8], 9, 0.15], roofs: [[-49, 262, 3.1, 0.22, 13], 9, 0.1], chowrangi: [[585, -190, 1.9, 0.05, 4], 9, 0.2],
};
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch(), { page } = await open(browser, s.url, { level: 'high', width: 1600, height: 900, query: 'debug=1' });
await freeze(page);
for (const [n, [at, hour, grey]] of Object.entries(LIST)) { await still(page, `${OUT}/site-${n}.jpg`, at, { hour, grey }); console.log(n); }
await browser.close();
// What a player sees, with the interface
const b2 = await launch();
for (const [n, width, height, touch] of [['play', 1600, 900, false], ['phone', 844, 390, true]]) {
  const { page } = await open(b2, s.url, { level: 'high', width, height, touch, query: '', scale: n === 'phone' ? 2 : 1 });
  await page.screenshot({ path: `${OUT}/site-title.jpg`, type: 'jpeg', quality: 90 });
  await play(page); await page.waitForTimeout(2500); await freeze(page);
  await page.screenshot({ path: `${OUT}/site-${n}.jpg`, type: 'jpeg', quality: 90 });
}
await b2.close(); s.stop();
