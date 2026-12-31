// Close looks at people with a place of their own: sellers, customers, men over their tea. node tools/near.mjs [level] -> $OUT/near-*.jpg
import fs from 'node:fs';
import { freeze, launch, open, OUT, serve, still } from './browser.mjs';

fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch(), { page, errors } = await open(browser, s.url, { level: process.argv[2] ?? 'high', width: 960, height: 540 });
await freeze(page);
const spots = await page.evaluate(() => {
  const { posts, items } = globalThis.surjani.town.plan.streets, out = {};
  const by = (name, list, far) => list.slice(0, 2).forEach((p, i) => { const h = p.heading ?? Math.atan2(Math.cos(p.face), Math.sin(p.face)), t = h + 0.5; out[name + i] = [p.x + Math.sin(t) * far, p.z + Math.cos(t) * far, t + Math.PI, 0.1]; });
  const inside = (p) => Math.hypot(p.x + 46, p.z - 205) < 260;
  for (const part of ['cart', 'stall_veg', 'stall_juice']) by(part, items.filter((i) => i.part === part && inside(i)), 4.2);
  by('tea', posts.filter((p) => p.seat === 0.45 && inside(p)), 3);
  by('charpai', posts.filter((p) => p.seat === 0.42), 3);
  by('seller', posts.filter((p) => p.inside && inside(p)), 3.4);
  return out;
});
for (const [n, at] of Object.entries(spots)) console.log(n, JSON.stringify(await still(page, `${OUT}/near-${n}.jpg`, at, { hour: 9, grey: 0.15 })));
if (errors.length) console.log('ERRORS', errors);
await browser.close(); s.stop();
