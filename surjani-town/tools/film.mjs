// A short film from the running game, three scenes made side by side. node tools/film.mjs site/media/film.mp4 [scene to make anew] ; needs ffmpeg
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { freeze, launch, open, OUT, play, serve } from './browser.mjs';

const FPS = 24, SECONDS = 6, s = await serve(), browser = await launch();
const SCENES = [
  { from: [-49.6, 236, 3.1], will: { y: 1 } },
  { from: [358, -106, 3.12], ride: 'motorcycle', at: [357.5, -100, 3.12], will: { y: 1 }, seconds: 3.6 }, // the lane ends there
  { from: [-414, -121, 3.07], ride: 'rickshaw', at: [-414, -100, 3.07], will: { y: 1 } },
];
await Promise.all(SCENES.map(async (scene, n) => {
  if (process.argv[3] && +process.argv[3] !== n) return;
  const { page } = await open(browser, s.url, { level: 'high', width: 960, height: 540, query: '' });
  await freeze(page);
  await play(page);
  await page.evaluate(async (scene) => {
    const g = globalThis.surjani, l = g.life;
    g.engine.stopRenderLoop(); g.started = true; g.glide = 0; // the slow camera of the title is not wanted
    const [x, z, yaw] = scene.at ?? scene.from, rest = { x: 0, y: 0, run: false, jump: false, use: false, brake: false, yaw };
    g.walker.place(x, 0.1, z); g.follow.yaw = yaw; l.heading = yaw; l.eye = { x, z, yaw };
    for (const d of l.traffic.list) d.car.free();
    l.traffic.list.length = l.walkers.list.length = 0;
    l.arrive();
    for (let i = 0; i < 60; i++) l.step(1 / 60, rest);
    if (scene.ride) {
      const p = g.town.plan.streets.parked.find((q) => q.kind === scene.ride);
      g.walker.place(p.x + Math.cos(p.yaw) * 1.2, 0.1, p.z - Math.sin(p.yaw) * 1.2);
      for (let i = 0; i < 40; i++) l.step(1 / 60, rest);
      l.enter(l.parked.find((c) => c.kind === scene.ride));
      for (let i = 0; i < 40; i++) l.step(1 / 60, rest);
      l.car.body.setTranslation({ x, y: 1, z }, true); l.car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true); l.car.read(1);
      l.arrive();
    }
    await g.settle();
    g.scene.render();
    globalThis.next = () => {
      const w = { ...rest, ...scene.will, yaw: g.follow.yaw };
      for (let i = 0; i < 60 / 24 + (globalThis.odd = !globalThis.odd) * 0.5 - 0.5; i++) l.step(1 / 60, w);
      g.rest = 0; if (l.car) g.follow.settle(l.car.yaw, 2.5, 1 / 24);
      g.draw(1 / 24); g.slow(); g.scene.render();
      return document.getElementById('view').toDataURL('image/jpeg', 0.9);
    };
  }, scene);
  for (let i = 0; i < FPS * SECONDS; i++) {
    const d = await page.evaluate(() => globalThis.next());
    fs.writeFileSync(`${OUT}/film-${n}-${String(i).padStart(3, '0')}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
  }
}));
await browser.close(); s.stop();
fs.writeFileSync(`${OUT}/film.txt`, SCENES.flatMap((_, n) => Array.from({ length: Math.round(FPS * (SCENES[n].seconds ?? SECONDS)) }, (_, i) => `file 'film-${n}-${String(i).padStart(3, '0')}.jpg'\nduration ${1 / FPS}`)).join('\n'));
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', `${OUT}/film.txt`, '-r', String(FPS), '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '28', '-preset', 'slow', '-movflags', '+faststart', process.argv[2]]);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', `${OUT}/film.txt`, '-r', String(FPS), '-pix_fmt', 'yuv420p', '-c:v', 'libvpx-vp9', '-row-mt', '1', '-cpu-used', '3', '-b:v', '0', '-crf', '45', process.argv[2].replace(/mp4$/, 'webm')]);
