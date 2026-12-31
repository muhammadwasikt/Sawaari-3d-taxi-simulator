// node tools/cost.mjs [level] [names] : what the triangles of a place are spent on
import { freeze, launch, open, serve, still } from './browser.mjs';
import { VIEWS } from './views.mjs';

const [level = 'high', list = 'flats,laneE'] = process.argv.slice(2);
const s = await serve(), browser = await launch(), { page } = await open(browser, s.url, { level, width: 960, height: 540 });
await freeze(page);
for (const n of list.split(',')) {
  const m = await still(page, null, VIEWS[n], { hour: 9, grey: 0.15 });
  const out = await page.evaluate(() => {
    const g = globalThis.surjani, sum = {}, add = (k, n) => { sum[k] = (sum[k] ?? 0) + n; };
    const lod = new Map(g.town.squares.filter((q) => q.mesh).map((q) => [q.mesh, q.lod]));
    const list = g.scene.getActiveMeshes();
    for (let i = 0; i < list.length; i++) {
      const m = list.data[i], t = m.subMeshes.reduce((a, b) => a + b.indexCount, 0) / 3 * (m.hasThinInstances ? m.thinInstanceCount : 1);
      add(lod.has(m) ? `town${lod.get(m)}` : m.name.replace(/[\d-].*$/, ''), t);
    }
    const eye = Object.values(sum).reduce((a, b) => a + b, 0);
    for (const k in sum) sum[k] = Math.round(sum[k] / 100) / 10;
    return { eye: Math.round(eye / 1000), all: Math.round(g.scene.getActiveIndices() / 3000), ...sum };
  });
  console.log(level, n, JSON.stringify(m), JSON.stringify(out));
}
await browser.close(); s.stop();
