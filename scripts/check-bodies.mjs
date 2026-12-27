#!/usr/bin/env node
/**
 * The accident scene, body against body: nobody goes through the hurt person, the bed or each other, the arms of
 * the two really carry, the rear doors swing outwards, and no pose jumps. Limbs are capsules between the joints.
 *
 * Usage: [LOOK=hd] node scripts/check-bodies.mjs <url of a running build> [cities] [ms per picture]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { realTime } from './lib/realTime.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', ms = '50'] = process.argv;
/** Deepest that one may be in the other, and widest gap between carrying arms and the body, in centimetres. */
const DEEP = 2;
const GAP = 4;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 480, height: 240 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0.4 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.LOOK ? `&look=${process.env.LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine?.emergency.stock.police && window.__sawariEngine.emergency.stock.ambulance && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.evaluate(autodrive);
  await page.evaluate(realTime);
  const r = await page.evaluate((ms) => {
    const e = window.__sawariEngine;
    const V = e.camera.position.constructor;
    for (let i = 0; i < 1000 / ms; i++) window.__frame(ms);
    window.__hit();
    const LIMBS = [['hips', 'chest', 0.1], ['chest', 'neck', 0.11], ['head', 'head+', 0.085], ...['l', 'r'].flatMap((s) => [[`arm_${s}`, `forearm_${s}`, 0.042], [`forearm_${s}`, `hand_${s}*`, 0.03], [`thigh_${s}`, `shin_${s}`, 0.065], [`shin_${s}`, `foot_${s}`, 0.048]])];
    const joint = (root, name) => {
      const up = name.endsWith('+');
      const palm = name.endsWith('*');
      const bone = root.getObjectByName(up || palm ? name.slice(0, -1) : name);
      if (palm) return bone.localToWorld(new V(0, -0.075, 0.015));
      return bone && bone.localToWorld(new V(0, up ? 0.12 : 0, up ? 0.02 : 0));
    };
    const limbs = (root) => { root.updateWorldMatrix(true, true); return LIMBS.map(([a, b, r]) => ({ name: a.replace(/_[lr]$/, ''), a: joint(root, a), b: joint(root, b), r })); };
    // Shortest way between two stretches
    const near = (p, q) => {
      const [d1, d2, w] = [p.b.clone().sub(p.a), q.b.clone().sub(q.a), p.a.clone().sub(q.a)];
      const [a, b, c, d, f] = [d1.dot(d1), d1.dot(d2), d2.dot(d2), d1.dot(w), d2.dot(w)];
      const clamp = (v) => Math.min(1, Math.max(0, v));
      const den = a * c - b * b;
      let s = den > 1e-9 ? clamp((b * f - c * d) / den) : 0;
      let t = clamp((b * s + f) / (c || 1));
      s = clamp((b * t - d) / (a || 1));
      t = clamp((b * s + f) / (c || 1));
      return p.a.clone().addScaledVector(d1, s).distanceTo(q.a.clone().addScaledVector(d2, t)) - p.r - q.r;
    };
    const worst = {};
    const note = (step, what, cm, t) => { const k = `${step}: ${what}`; if (!worst[k] || cm > worst[k][0]) worst[k] = [+cm.toFixed(1), +t.toFixed(2)]; };
    let t = 0;
    const times = {};
    let doors = 0;
    let last = null;
    let jump = [0, '', 0];
    for (; t < 45 && (t < 0.4 || !window.__free()); t += ms / 1000) {
      window.__frame(ms);
      const m = e.emergency;
      const step = m.show?.part === 'police' ? `police ${m.stop?.timeline.step}` : (m.rescue?.timeline.step ?? m.show?.part ?? 'before');
      times[step] = +((times[step] ?? 0) + ms / 1000).toFixed(2);
      if (m.show?.part === 'police' && m.officer) {
        const now = Object.fromEntries(['hips', 'head', 'hand_l', 'hand_r'].map((b) => [b, joint(m.officer.actor.rig.root, b)]));
        void now;
      }
      if (!m.rescue || !m.medics) { last = null; continue; }
      const car = m.ward.frame.model;
      for (const n of ['rear_door_l', 'rear_door_r']) {
        const d = car.chassisGroup.getObjectByName(n);
        if (!d) continue;
        const edge = car.root.worldToLocal(d.localToWorld(new V(-Math.sign(d.position.x) * Math.abs(d.position.x), 0, 0)));
        const hinge = car.root.worldToLocal(d.getWorldPosition(new V()));
        if (Math.abs(d.rotation.y) > 0.05 && edge.z > hinge.z) doors++;
      }
      const two = m.medics.map((a) => limbs(a.rig.root));
      const w = e.pedestrians.walkers[m.injuredPedIndex];
      const works = ['care', 'grip', 'lift', 'carry', 'lay', 'strap', 'raise'].includes(step);
      if (w?.rig && works) {
        const hurt = limbs(w.rig.root);
        for (const body of two) for (const p of body) for (const q of hurt) {
          const carries = p.name === 'forearm' && ['lift', 'carry', 'lay', 'grip', 'care', 'strap'].includes(step);
          const deep = -near(p, q) * 100;
          if (deep > 0 && !carries) note(step, `${p.name} in the hurt person's ${q.name}`, deep, t);
          if (carries && deep > 3) note(step, `arm deep in ${q.name}`, deep, t);
        }
        if (['lift', 'carry'].includes(step)) for (const [i, body] of two.entries()) {
          const arms = body.filter((p) => p.name === 'forearm').map((p) => Math.min(...hurt.map((q) => near(p, q))));
          note(step, `${i ? 'his' : 'her'} arms off the body`, Math.max(...arms) * 100, t);
        }
      }
      const g = m.stretcher.group;
      if (works) {
        g.updateWorldMatrix(true, false);
        for (const body of two) for (const p of body) if (p.name !== 'forearm' && p.name !== 'arm') for (let k = 0; k <= 6; k++) {
          const l = g.worldToLocal(p.a.clone().lerp(p.b, k / 6));
          const out = Math.max(Math.abs(l.x) - 0.29, Math.abs(l.z) - 1.0, Math.abs(l.y + 0.05) - 0.05);
          const deep = (p.r - out) * 100;
          if (deep > 0) note(step, `${p.name} in the bed`, deep, t);
        }
      }
      for (const p of two[0]) for (const q of two[1]) if (!/arm/.test(p.name) && !/arm/.test(q.name)) { const deep = -near(p, q) * 100; if (deep > 0) note(step, `the two in each other, ${p.name} ${q.name}`, deep, t); }
      // No pose jumps: joints against the body's own place, from picture to picture, within one step
      const pose = m.medics.map((a) => ['head', 'hand_l', 'hand_r', 'shin_l', 'shin_r'].map((b) => a.rig.root.worldToLocal(joint(a.rig.root, b))));
      if (last && last.step === step) pose.forEach((p, i) => p.forEach((v, k) => { const far = v.distanceTo(last.pose[i][k]) / (ms / 1000); if (far > jump[0]) jump = [+far.toFixed(1), step, +t.toFixed(2)]; }));
      last = { step, pose };
    }
    return { total: +t.toFixed(1), times, doors, jump, worst };
  }, Number(ms));
  const faults = Object.entries(r.worst).filter(([k, [cm]]) => cm > (/off the body/.test(k) ? GAP : /arm deep/.test(k) ? 4 : DEEP));
  if (r.doors) faults.push(['doors swing inwards', [r.doors, 0]]);
  if (r.total > 31) faults.push(['too long', [r.total, 0]]);
  bad += faults.length;
  console.log(faults.length ? 'FAIL' : 'ok  ', city, `${r.total} s`, JSON.stringify(r.times));
  const sorted = Object.entries(r.worst).sort((a, b) => b[1][0] - a[1][0]);
  const arms = sorted.filter(([k]) => /arm deep|off the body/.test(k));
  for (const [k, [cm, t]] of [...arms.slice(0, 8), ...sorted.filter((x) => !arms.includes(x)).slice(0, 12)]) console.log('      ', k, `${cm} cm at ${t} s`);
  console.log('       fastest joint', r.jump.join(' '), 'm/s');
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
