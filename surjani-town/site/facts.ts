import fs from 'node:fs';
import type { SectorPack } from '../src/world/pack.ts';

/** Numbers on the website are counted from the files of the game, so that they cannot grow old. */
const pack = JSON.parse(fs.readFileSync(new URL('../public/packs/s01.json', import.meta.url), 'utf8')) as SectorPack;
let area = 0;
for (let i = 0, j = pack.play.length - 2; i < pack.play.length; j = i, i += 2) area += pack.play[j] * pack.play[i + 1] - pack.play[i] * pack.play[j + 1];
const metres = pack.roads.filter((r) => r.in).reduce((a, r) => { let l = 0; for (let i = 0; i + 3 < r.p.length; i += 2) l += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]); return a + l; }, 0);
export const FACTS = {
  houses: pack.plots.filter((p) => p[9]).length.toLocaleString('en'),
  km: (metres / 1000).toFixed(0),
  area: (Math.abs(area) / 2e6).toFixed(2),
  streets: pack.names.filter((n) => /^[\x20-\x7e]+$/.test(n)),
};
