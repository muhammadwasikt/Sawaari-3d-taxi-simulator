// Contact sheets from inside the game. node tools/stage.mjs people|moves|cars|near [name] -> $OUT/stage-*.jpg
import fs from 'node:fs';
import { freeze, launch, open, OUT, serve } from './browser.mjs';

const [what = 'people', one = 'man_kameez'] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch();
const { page, errors } = await open(browser, s.url, { level: 'high', width: 1400, height: 520 });
await freeze(page);
const shots = await page.evaluate(async ([what, one]) => {
  const g = globalThis.surjani, X = 575, Z = -175, out = [];
  g.walker.place(X, 0.1, Z); await g.settle(); g.hidden = true;
  const kinds = g.crowd.kinds, cloth = [[0.9, 0.88, 0.82], [0.45, 0.4, 0.36], [0.3, 0.45, 0.62], [1, 1, 1], [1, 1, 1], [0.92, 0.92, 0.9], [0.75, 0.3, 0.42], [0.5, 0.5, 0.5], [0.8, 0.42, 0.3], [0.35, 0.55, 0.5], [0.72, 0.62, 0.3], [0.6, 0.68, 0.74], [1, 1, 1], [0.85, 0.4, 0.5]];
  const man = (kind, i, n, heading, clip, t) => ({ kind, x: X + (i - (n - 1) / 2) * 0.86, y: 0, z: Z, heading, clip, t, from: 'idle', fade: 0, fromT: 0, dye: cloth[kinds.indexOf(kind)] ?? [1, 1, 1], second: [0, -0.4, 0.8, 0.5][i % 4], skin: 1, size: 1 });
  const shoot = (list, far, wide = 1) => {
    g.stage = list; g.free = { x: X, y: 0.98, z: Z - far, yaw: 0, pitch: 0.02 }; g.camera.fov = 0.5 * wide;
    g.frame(0.01); g.frame(0.01);
    out.push(document.getElementById('view').toDataURL('image/jpeg', 0.92));
  };
  if (what === 'people') {
    for (const turn of [Math.PI, Math.PI * 1.5, 0]) for (const half of [kinds.slice(0, 6), kinds.slice(6)]) shoot(half.map((k, i) => man(k, i, half.length, turn, 'idle', 0.3)), 4.4);
  } else if (what === 'near') { // one figure large, from all sides and in the middle of a step
    const p = g.crowd.table.people[one].clips.walk[2];
    shoot([0, 0.5, 1, 1.5].map((q, i) => man(one, i, 6, Math.PI * (1 + q), 'idle', 0.3)).concat([0.1, 0.6].map((t, i) => man(one, i + 4, 6, Math.PI * 0.85, 'walk', t * p))), 4.0, 0.95);
  } else if (what === 'cars') {
    const all = ['motorcycle', 'rickshaw', 'hatchback', 'van'], xs = [-3.3, -1.5, 0.7, 3.2], dyes = [[0.75, 0.08, 0.06], [1, 0.72, 0.1], [0.9, 0.9, 0.88], [0.25, 0.6, 0.2]];
    for (const [turn, up, down] of [[Math.PI * 0.8, 1.2, 0.04], [Math.PI / 2, 0.9, 0.02], [Math.PI * -0.2, 1.4, 0.06], [Math.PI, 0.9, 0.02]]) {
      g.stageCars = all.map((kind, i) => ({ kind, x: X + xs[i] * (turn === Math.PI / 2 ? 1.05 : 0.8), y: 0, z: Z, yaw: turn, pitch: 0, roll: 0, steer: 0.3, spin: 0.4, dye: dyes[i] }));
      g.stage = [];
      for (const c of g.stageCars) for (const [clip, sx, sy, sz] of g.fleet.table[c.kind].seats.slice(0, 2)) {
        const kind = clip === 'sit' || clip === 'pillion' ? 'woman_dupatta2' : 'man_kameez', h = g.crowd.table.people[kind].clips[clip][4], cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), z = sz - h[1];
        g.stage.push({ ...man(kind, 0, 1, c.yaw, clip, 0), x: c.x + cs * sx + sn * z, y: sy - h[0], z: c.z - sn * sx + cs * z });
      }
      shoot(g.stage, 6.2, 1.15); 
    }
  } else {
    const p = g.crowd.table.people[one].clips.walk[2], r = g.crowd.table.people[one].clips.run[2];
    shoot([0, 0.25, 0.5, 0.75].map((t, i) => man(one, i, 7, Math.PI / 2 , 'walk', t * p)).concat([0, 0.25, 0.5].map((t, i) => man(one, i + 4, 7, Math.PI / 2, 'run', t * r * 0.7))), 4.4);
    shoot([0, 0.25, 0.5, 0.75].map((t, i) => man(one, i, 7, Math.PI, 'walk', t * p)).concat([0, 0.25, 0.5].map((t, i) => man(one, i + 4, 7, Math.PI, 'run', t * r * 0.7))), 4.4);
    shoot(['talk', 'sit', 'jump', 'ride', 'pillion', 'drive', 'rickshaw'].map((c, i) => man(one, i, 7, Math.PI * 0.72, c, 0.35)), 4.4);
  }
  return out;
}, [what, one]);
shots.forEach((d, i) => fs.writeFileSync(`${OUT}/stage-${what}${what === 'moves' || what === 'near' ? `-${one}` : ''}-${i}.jpg`, Buffer.from(d.split(',')[1], 'base64')));
if (errors.length) console.log('ERRORS', errors.slice(0, 4));
await browser.close(); s.stop();
