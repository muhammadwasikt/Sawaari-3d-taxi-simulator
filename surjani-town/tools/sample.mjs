// Pictures and film of the sample. node tools/sample.mjs [name|film|all] [width] [level] -> $OUT/sample-*.jpg
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { freeze, launch, open, OUT, serve } from './browser.mjs';

/** time, eye and aim (along the lane, to its right, height), angle */
export const VIEWS = {
  lane: [3, [-3.5, 0, 1.62], [9, 0, 1.5], 0.9], back: [3, [18, -0.4, 1.62], [6, 0, 1.5], 0.9],
  elder: [9, [7.45, 0.25, 1.6], [8.35, 1.05, 1.56], 0.5], player: [17, [7.95, 0.95, 1.6], [7.1, 0.35, 1.57], 0.5], woman: [6, [10.2, -1.0, 1.55], [11.74, -0.95, 1.45], 0.55],
  gate: [6, [11.0, -1.0, 1.7], [12.6, -3.2, 1.6], 0.7], ground: [9, [3, 0.4, 1.3], [5.5, 0.9, 0], 0.8],
  three: [7.2, [5.4, -1.9, 1.55], [8.2, 0.6, 1.1], 0.8], full: [9, [5.2, -1.4, 1.3], [7.7, 0.75, 0.95], 0.75], rickshaw: [9, [6.6, -1.6, 1.4], [10.3, 1.4, 0.95], 0.8],
};
const what = process.argv[2] ?? 'all', W = +(process.argv[3] ?? 1280), H = Math.round(W * 9 / 16 / 2) * 2;
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch();
const level = process.argv[4] ?? 'high';
const start = async () => { const o = await open(browser, s.url, { level, width: W, height: H, query: 'debug&sample' }); await freeze(o.page); return o; };
const shot = (page, t, view) => page.evaluate(([t, view]) => {
  const g = globalThis.surjani; g.sample.view = view; g.sample.seek(t);
  g.frame(0); const a = performance.now(); g.frame(0); // twice: who is near is known from the eye before if (!globalThis.warm) { for (let i = 0; i < 3; i++) g.frame(0); globalThis.warm = 1; }
  return [document.getElementById('view').toDataURL('image/jpeg', 0.93), Math.round(performance.now() - a), Math.round(g.scene.getActiveIndices() / 3000)];
}, [t, view]);
const put = (f, d) => fs.writeFileSync(f, Buffer.from(d.split(',')[1], 'base64'));
if (what === 'film') {
  const FPS = 24, N = FPS * 24, hands = 3;
  const pages = []; // one after the other: three starts at once starve each other
  for (let h = 0; h < hands; h++) pages.push((await start()).page);
  await Promise.all(pages.map(async (page, h) => { for (let i = Math.floor(N * h / hands); i < Math.floor(N * (h + 1) / hands); i++) put(`${OUT}/sf-${String(i).padStart(4, '0')}.jpg`, (await shot(page, i / FPS, null))[0]); }));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${OUT}/sf-%04d.jpg`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', `${OUT}/sample.mp4`]);
} else {
  const { page, errors } = await start();
  const list = Object.entries(VIEWS).filter(([n]) => what === 'all' || what.split(',').includes(n)).sort((a, b) => a[1][0] - b[1][0]);
  for (const [n, [t, eye, to, fov]] of list) { const [d, ms, k] = await shot(page, t, { eye, to, fov }); put(`${OUT}/sample-${n}${level === 'high' ? '' : '-' + level}.jpg`, d); console.log(n, ms, 'ms', k, 'k triangles'); }
  if (errors.length) console.log('ERRORS', errors.slice(0, 6));
}
await browser.close(); s.stop();
