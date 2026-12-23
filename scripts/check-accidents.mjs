#!/usr/bin/env node
/**
 * Accidents all over the cities: do the ambulance and the police come along the streets, stand where
 * there is room, leave again, and can the people be seen? Looks at every step of the simulation.
 *
 * Usage: node scripts/check-accidents.mjs <url of a running build> [cities] [accidents per city] [folder for pictures] [first number]
 * Needs playwright. Pictures are taken of accidents picked by chance, not of chosen ones.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { prepareAccidents } from './lib/accidents.mjs';
import { autodrive } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', count = '60', shots, first = '0'] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function city(id) {
  const context = await browser.newContext({ viewport: { width: 825, height: 400 }, serviceWorkers: 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(id, 'ERROR', e.stack?.slice(0, 400)));
  await page.addInitScript(() => {
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'medium' }));
  });
  await page.goto(`${url}?debug=1&autostart=1&city=${id}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing' && document.getElementById('loader').hidden, null, { timeout: 90000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  await prepareAccidents(page);
  const total = { n: 0, house: 0, overlaps: 0, jumps: 0, close: 0, dark: 0, patientIn: 0, unended: 0, none: 0, visible: [], makeshift: null };
  for (let n = Number(first); n < Number(first) + Number(count); n++) {
    const r = await page.evaluate((n) => window.__accident(n), n);
    if (!r) continue;
    total.n++;
    const share = r.people ? r.seen / r.people : 1;
    total.visible.push(share);
    const faults = [];
    if (Object.keys(r.house).length) { total.house++; faults.push(`in a house ${JSON.stringify(r.house)}`); }
    if (Object.keys(r.overlaps).length) { total.overlaps++; faults.push(`in each other ${JSON.stringify(r.overlaps)} ${JSON.stringify(r.hits)}`); }
    if (Object.keys(r.jumps).length) { total.jumps++; faults.push(`jumps ${JSON.stringify(r.jumps)}`); }
    if (Object.values(r.close).some((g) => g < 1.5)) { total.close++; faults.push(`too close ${JSON.stringify(r.close)}`); }
    if (share < 0.8) { total.dark++; faults.push(`people seen ${(share * 100).toFixed(0)} % ${JSON.stringify(r.dark)}`); }
    if (r.patientIn) { total.patientIn++; faults.push('patient in a wall or under the taxi'); }
    if (!r.ended) { total.unended++; faults.push('did not end'); }
    if (!r.scenes.rescue || !r.scenes.police) { total.none++; faults.push(`scenes ${JSON.stringify(Object.fromEntries(Object.entries(r.scenes).map(([k, v]) => [k, Math.round(v)])))}`); }
    if (faults.length) console.log(`${id} #${n} ${r.kind} (${r.x.toFixed(0)}, ${r.z.toFixed(0)}) ${r.seconds} s: ${faults.join('; ')}`, process.env.STEPS ? JSON.stringify(r.steps) : '');
  }
  total.makeshift = await page.evaluate(() => window.__sawariEngine.emergency.makeshift);
  const v = total.visible.sort((a, b) => a - b);
  console.log(`${id}: ${total.n} accidents; in a house ${total.house}, in each other ${total.overlaps}, jumps ${total.jumps}, too close ${total.close}, people hidden ${total.dark}, patient badly placed ${total.patientIn}, not ended ${total.unended}, a scene missing ${total.none}; people seen on average ${((v.reduce((s, x) => s + x, 0) / v.length) * 100).toFixed(0)} %, worst ${(v[0] * 100).toFixed(0)} %; makeshift ${JSON.stringify(total.makeshift)}`);
  bad += total.house + total.overlaps + total.jumps + total.close + total.dark + total.patientIn + total.unended + total.none;
  if (shots) {
    // Three by chance, with numbers that were not tested above
    for (let i = 0; i < 3; i++) {
      const n = 1000 + Math.floor(Math.random() * 9000);
      const kind = i === 1 ? 'police' : 'rescue';
      const at = (kind === 'police' ? 6 : 2) + Math.random() * 8;
      const got = await page.evaluate(async ([n, kind, at]) => {
        const r = await window.__accident(n, { kind, at });
        if (!r) return null;
        const e = window.__sawariEngine;
        // Models of people and cars get ready
        for (let k = 0; k < 6; k++) { e.drawScene(); await new Promise((d) => setTimeout(d, 60)); }
        return r.pausedAt ? r.kind : null;
      }, [n, kind, at]);
      if (!got) { i--; continue; }
      await page.screenshot({ path: `${shots}/${id}-${n}-${kind}.png` });
      console.log(`${id}: picture of accident ${n}, ${got}, ${kind} after ${at.toFixed(1)} s`);
    }
  }
  await context.close();
}
await Promise.all(cities.split(',').map(city));
await browser.close();
process.exit(bad ? 1 : 0);
