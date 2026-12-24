#!/usr/bin/env node
/**
 * The rescue, looked at thirty times a second at several places of every city: no hand, head, foot
 * or body of the paramedics may be in the ambulance's walls, in each other, in the stretcher or on the
 * patient, the stretcher keeps its distance and turns no faster than people can, and the camera never
 * stands in the ambulance.
 *
 * Usage: node scripts/check-rescue.mjs <url> [places per city] [city,city]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, places = '6', only] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all((only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']).map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message, (e.stack ?? '').split('\n')[1]); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0.6 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  const all = { city, scenes: 0, seconds: [], faults: {}, kinds: {}, examples: [], turn: 0, gap: 9, none: 0 };
  for (let n = 0; n < Number(places); n++) {
    await page.evaluate(async (n) => {
      const e = window.__sawariEngine;
      e.emergency.clear();
      const nodes = e.roadGraph.segments.filter((s) => s.width > 6 && e.roadGraph.paths.get(s.id).length > 60);
      const s = nodes[(n * 37 + 11) % nodes.length];
      const path = e.roadGraph.paths.get(s.id);
      const p = path.poseAt(path.length * 0.45);
      const off = (s.oneWay ? 0 : s.width / 4) * (e.roadGraph.drivingSide === 'right' ? 1 : -1);
      const [x, z, h] = [p.x - p.dirZ * off, p.z + p.dirX * off, Math.atan2(p.dirX, p.dirZ)];
      e.physics.resetVehicleUpright(x, z, h);
      window.__run(2.5, 0);
      const side = [0, 1.6, -1.2][n % 3];
      const [ax, az] = [x + Math.sin(h) * (4.5 + n) + Math.cos(h) * side, z + Math.cos(h) * (4.5 + n) - Math.sin(h) * side];
      let i = -1;
      for (let k = 0; k < 60 && i < 0; k++) {
        i = e.pedestrians.casualty(ax, az, (n % 5) - 2, 1);
        if (i < 0) { window.__run(0.3, 0); await new Promise((r) => setTimeout(r, 200)); }
      }
      if (i >= 0) e.handlePedestrianAccidentResponse(i, ax, az, x, z, h);
    }, n);
    await page.waitForFunction(() => window.__sawariEngine.emergency.medics, null, { timeout: 60000 });
    for (let k = 0; k < 60; k++) {
      if (await page.evaluate(() => { window.__run(0.5, 0); return Boolean(window.__sawariEngine.emergency.ambulance?.model); })) break;
      await page.waitForTimeout(150);
    }
    const r = await page.evaluate(() => {
      const e = window.__sawariEngine;
      const E = e.emergency;
      const V = e.camera.position.constructor;
      const v = new V();
      const out = { seconds: 0, faults: {}, kinds: {}, examples: [], turn: 0, gap: 9, seen: false };
      const hold = (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true });
      const fault = (what, more) => { out.faults[what] = (out.faults[what] ?? 0) + 1; const kind = [what, E.rescue?.timeline.step, more?.[0], more?.[1]].join(' '); out.kinds[kind] = (out.kinds[kind] ?? 0) + 1; if (out.examples.length < 6 && out.faults[what] < 3) out.examples.push([what, +out.seconds.toFixed(1), E.rescue?.timeline.step, more]); };
      let last = null;
      let cuts = 0;
      for (let t = 0; t < 130 * 30; t++) {
        window.__step(false, 0, 1 / 30, hold);
        const a = E.ambulance;
        if (a?.model && e.shot?.kind === 'rescue') {
          const b = a.way.box;
          const [dx, dz] = [e.camPos.x - b.x, e.camPos.z - b.z];
          const [cx, cz] = [dx * Math.cos(b.headingRad) - dz * Math.sin(b.headingRad), dx * Math.sin(b.headingRad) + dz * Math.cos(b.headingRad)];
          if (Math.abs(cx) < b.halfW && Math.abs(cz) < b.halfL && e.camPos.y < 2.6) fault('camera in the ambulance');
        }
        if (!E.rescue) { if (out.seen) break; continue; }
        out.seen = true;
        out.seconds += 1 / 30;
        const step = E.rescue.timeline.step;
        const ward = E.ward;
        const { frame } = ward;
        const st = E.stretcher.group;
        st.updateWorldMatrix(true, false);
        const patient = E.rescuePatient;
        const start = E.rescue.start;
        const laden = E.rescue.laden || ['lift', 'carry', 'lay'].includes(step);
        const [half, outerH] = [frame.halfW, frame.spec.chassisHeight];
        const hips = [];
        E.medics.forEach((m, who) => {
          for (const name of ['hips', 'chest', 'head', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'shin_l', 'shin_r']) {
            const bone = m.bone(name);
            bone.getWorldPosition(v);
            const w = v.clone();
            if (name === 'hips') hips.push(w);
            const c = frame.model.chassisGroup.worldToLocal(v.clone());
            const inBody = Math.abs(c.x) < half - 0.03 && c.z > ward.rear + 0.06 && c.z < frame.halfL - 0.1 && c.y > 0.45 && c.y < outerH - 0.12;
            const inWard = Math.abs(c.x) < ward.room.half + 0.02 && c.z < 0.55 && c.y > ward.floor - 0.03 && c.y < 2.36 && (Math.abs(c.x) < ward.room.hinge + 0.03 || c.z > ward.rear + 0.12);
            const inCab = who === 1 && c.z > 0.2 && ['out', 'enter', 'cab'].includes(step);
            if (inBody && !inWard && !inCab) fault('in a wall', [who, name, +c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)]);
            if (/hips|chest|head|shin/.test(name)) {
              const s = st.worldToLocal(w.clone());
              if (Math.abs(s.x) < 0.27 && Math.abs(s.z) < 0.92 && s.y > -0.12 && s.y < 0.12) fault('in the stretcher', [who, name, +s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)]);
            }
            if (/foot/.test(name) && !laden && step !== 'raise') {
              const [dx, dz] = [w.x - start.position.x, w.z - start.position.z];
              const [pu, pv] = [dx * Math.cos(start.yaw) - dz * Math.sin(start.yaw), dx * Math.sin(start.yaw) + dz * Math.cos(start.yaw)];
              if (Math.abs(pu) < 0.13 && Math.abs(pv) < 0.7 && w.y - start.position.y < 0.3) fault('on the patient', [who, name, +pu.toFixed(2), +pv.toFixed(2)]);
            }
          }
        });
        if (hips[0].distanceTo(hips[1]) < 0.4) fault('in each other', +hips[0].distanceTo(hips[1]).toFixed(2));
        if (!laden && ['roll', 'lower', 'round', 'care', 'grip'].includes(step)) {
          const s = st.worldToLocal(v.copy(patient.position));
          out.gap = Math.min(out.gap, Math.abs(s.z) < 1.9 ? Math.abs(s.x) - 0.55 : 9);
          for (const along of [-0.8, 0, 0.8]) {
            const p = v.set(start.position.x + Math.sin(start.yaw) * along, st.position.y, start.position.z + Math.cos(start.yaw) * along);
            const q = st.worldToLocal(p.clone());
            if (Math.abs(q.x) < 0.45 && Math.abs(q.z) < 1.1) fault('stretcher over the patient', [+q.x.toFixed(2), +q.z.toFixed(2)]);
          }
        }
        const yaw = st.rotation.y;
        if (last !== null && cuts === E.rescue.cuts) out.turn = Math.max(out.turn, Math.abs(Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last))) * 30);
        last = yaw;
        cuts = E.rescue.cuts;
      }
      return out;
    });
    if (!r.seen) { all.none++; continue; }
    all.scenes++;
    all.seconds.push(Math.round(r.seconds));
    for (const [k, v] of Object.entries(r.faults)) all.faults[k] = (all.faults[k] ?? 0) + v;
    for (const [k, v] of Object.entries(r.kinds)) all.kinds[k] = (all.kinds[k] ?? 0) + v;
    if (all.examples.length < 8) all.examples.push(...r.examples.map((x) => [n, ...x]));
    all.turn = Math.max(all.turn, +r.turn.toFixed(2));
    all.gap = Math.min(all.gap, +r.gap.toFixed(2));
  }
  // A sleeve that brushes something for a tenth of a second is let pass, and shown
  const ok = Object.values(all.faults).reduce((x, y) => x + y, 0) <= all.scenes * 3 && !all.faults['camera in the ambulance'] && !all.faults['stretcher over the patient'] && all.scenes > 0 && all.none === 0 && all.turn < 2;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', JSON.stringify(all));
  await page.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
