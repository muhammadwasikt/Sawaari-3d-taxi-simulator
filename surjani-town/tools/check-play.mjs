// Ten minutes of play by a restless hand: four players side by side, two and a half minutes of game time each.
// Every step of the game is taken; a picture is drawn after every twentieth, the eye is checked after every fifth. node tools/check-play.mjs [level]
import { freeze, launch, open, play, serve } from './browser.mjs';

const level = process.argv[2] ?? 'low', s = await serve(), browser = await launch();
const results = await Promise.all([1, 2, 3, 4].map(async (seed) => {
  const { page, errors } = await open(browser, s.url, { level, width: 640, height: 360 });
  await play(page);
  await freeze(page);
  const out = await page.evaluate(async (seed) => {
    const g = globalThis.surjani; g.engine.setHardwareScalingLevel(4); g.resize = () => {};
    g.life.desk = null; // the jobs have a check of their own
    const l = g.life, stands = [], bad = [], kinds = {};
    let a = seed * 7919;
    const r = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
    const will = { x: 0, y: 1, run: false, jump: false, use: false, brake: false, yaw: 0 };
    const houses = g.town.plan.houses, inside = (x, z, by) => houses.some(({ plot: p, over }) => { const dx = x - p.x, dz = z - p.z, c = Math.cos(p.face), q = Math.sin(p.face), f = dx * c + dz * q; return f > -p.d / 2 + by && f < p.d / 2 - over - by && Math.abs(dz * c - dx * q) < p.w / 2 - by; });
    const ways = l.ways.list.filter((w) => w.inside && w.length > 25);
    // The slow camera behind the title: its whole way, and the way down to the player, must be free
    g.started = false;
    for (let f = 0; f < 400; f += 2) { g.film = f; g.draw(0); const c = g.camera.position; if (inside(c.x, c.z, -0.1)) bad.push(`title camera in a wall at ${c.x.toFixed(1)},${c.z.toFixed(1)}`); }
    g.started = true;
    for (let k = 1; k > 0; k -= 0.05) { g.glide = k; g.film = 0; g.draw(0); const c = g.camera.position; if (inside(c.x, c.z, 0)) bad.push(`glide through a wall at ${c.x.toFixed(1)},${c.z.toFixed(1)}`); }
    g.glide = 0;
    let ride = 0, rides = 0, metres = 0, still = 0, last = { ...l.at }, worst = 0, draws = 0, tris = 0, peak = {};
    const w0 = ways[Math.floor(r() * ways.length)]; g.walker.place(w0.p[0], 0.1, w0.p[1]); l.arrive(); await g.settle();
    for (let i = 0; i < 150 * 60; i++) {
      if (i % 90 === 0) { will.x = r() * 2 - 1; will.y = r() < 0.85 ? 1 : -1; will.run = r() < 0.6; if (!l.car) will.x *= 0.3; g.follow.yaw += (r() - 0.5) * 1.6; }
      if (i % 50 === 0) will.x *= 0.3;
      will.jump = i % 170 === 0; will.yaw = g.follow.yaw; will.use = false;
      // Take whatever stands near; get off after a while
      if (!l.car && i % 30 === 0 && l.reach()) { will.use = true; ride = i; }
      will.brake = !!l.car && i - ride > 1500;
      if (l.car && i - ride > 1650 && i % 20 === 0) will.use = true;
      if (!l.car && i % 1200 === 600) { const p = l.parked[Math.floor(r() * l.parked.length)]; if (p) { g.walker.place(p.x + Math.cos(p.yaw) * 1.3, 0.1, p.z - Math.sin(p.yaw) * 1.3); } }
      const had = l.car;
      l.step(1 / 60, will);
      if (!had && l.car) { rides++; kinds[l.car.kind] = (kinds[l.car.kind] ?? 0) + 1; }
      if (had && !l.car && inside(g.walker.now.x, g.walker.now.z, 0.15)) bad.push(`left ${had.kind} into a wall at ${g.walker.now.x.toFixed(1)},${g.walker.now.z.toFixed(1)}`);
      if (i % 5 === 0) {
        if (i % 20 === 0) g.frame(0); else g.draw(0); // without taking further steps
        const c = g.camera.position;
        if (inside(c.x, c.z, 0.05) && c.y < 3) bad.push(`eye in a wall at ${c.x.toFixed(1)},${c.z.toFixed(1)} step ${i} ${l.car?.kind ?? 'foot'}`);
        draws = Math.max(draws, g.counters.drawCallsCounter.current); const now = g.scene.getActiveIndices() / 3000; if (now > tris) { tris = now; peak = {}; for (let k = 0, q = g.scene.getActiveMeshes(); k < q.length; k++) { const m = q.data[k], n = m.name.replace(/\d*$/, (t) => (/^[-\d.,]+$/.test(m.name) ? '' : t)); peak[n] = (peak[n] ?? 0) + m.subMeshes.reduce((a, b) => a + b.indexCount, 0) / 3 * (m.hasThinInstances ? m.thinInstanceCount : 1); } peak = Object.fromEntries(Object.entries(peak).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([a, b]) => [a || 'town', Math.round(b)])); }
      }
      if (i % 60 === 0) for (const d of l.traffic.list) if (d.stuck > 20 && !d.told) { // who stands so long, and what for
        d.told = true;
        const c = d.car, near = (n, q, x, z) => { const h = Math.hypot(x - c.x, z - c.z); if (h < 5) q.push(`${n} ${h.toFixed(1)}`); return q; };
        const q = []; for (const o of l.traffic.list) if (o !== d) near(`${o.car.kind}${o.stuck.toFixed(0)}`, q, o.car.x, o.car.z);
        for (const o of l.parked) near(`parked ${o.kind}`, q, o.x, o.z); for (const o of l.walkers.list) near('walker', q, o.a.x, o.a.z); for (const o of l.walkers.posted) near(o.post.does, q, o.a.x, o.a.z); near(l.car ? 'player car' : 'player', q, l.at.x, l.at.z);
        stands.push(`${c.kind} at ${c.x.toFixed(0)},${c.z.toFixed(0)} way ${d.way.w}m ${d.s.toFixed(0)}/${d.way.length.toFixed(0)} next ${!!d.ahead} bold ${d.bold.toFixed(1)}: ${q.join(', ')}`);
      }
      if (i % 12 === 0) { g.slow(); g.follow.settle(l.car?.yaw ?? g.follow.yaw, 2, 0.2); }
      if (i % 60 === 0) {
        const d = Math.hypot(l.at.x - last.x, l.at.z - last.z); metres += d; last = { ...l.at };
        if (!Number.isFinite(d) || Math.abs(g.walker.now.y) > 6) bad.push(`lost at step ${i}`);
        await new Promise((q) => setTimeout(q)); // let the worker's squares in
      }
    }
    return { stands, bad: bad.slice(0, 8), count: bad.length, metres: Math.round(metres), rides, kinds, draws, ktris: Math.round(tris), peak, worst: +l.traffic.worst.toFixed(1), meshes: g.scene.meshes.length, buffers: g.scene.geometries.length };
  }, seed);
  return { ...out, errors };
}));
await browser.close(); s.stop();
for (const r of results) console.log(JSON.stringify(r));
const wrong = results.some((r) => r.count || r.errors.length);
console.log(wrong ? 'FAULTS' : 'ten minutes without a fault');
process.exit(wrong ? 1 : 0);
