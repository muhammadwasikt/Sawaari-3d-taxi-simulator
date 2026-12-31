// node tools/shots.mjs [level] : pictures of fixed places, several pages beside each other
import fs from 'node:fs';
import { launch, look, open, OUT, play, serve } from './browser.mjs';

export const VIEWS = {
  chowrangi: [585, -190, 1.9], service: [300, -250, -1.5], lane: [95, -60, 0.0], tertiary: [-20, 60, 0.05],
  west: [-400, 40, 0.0], north: [150, 340, -1.5], bazaar: [250, -70, 1.5], flats: [590, 20, 2.6],
};
const level = process.argv[2] ?? 'high';
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch();
const names = (process.argv[3]?.split(',') ?? Object.keys(VIEWS));
await Promise.all([0, 1, 2].map(async (k) => {
  const mine = names.filter((_, i) => i % 3 === k);
  if (!mine.length) return;
  const { page, errors } = await open(browser, s.url, { level });
  await play(page);
  for (const n of mine) {
    const m = await look(page, ...VIEWS[n]);
    await page.screenshot({ path: `${OUT}/${level}-${n}.jpg`, quality: 88, type: 'jpeg' });
    console.log(level, n, JSON.stringify(m));
  }
  if (errors.length) console.log('ERRORS', errors);
}));
await browser.close(); s.stop();
