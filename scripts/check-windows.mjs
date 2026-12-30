#!/usr/bin/env node
/**
 * Money through the window, from the passenger to the driver and from the driver to the officer: is the pane
 * down before a hand comes, do both look at each other, how long does it take, does the picture cut and not
 * fly? All nine cars, driving on the right and on the left. How the hands hold the notes is what
 * check-hands.mjs looks at, finger by finger; the distances printed here (`handCm`, `noteCm`) are from the
 * middle of a palm to the middle of the notes and belong to an animation in which both hands met at one point.
 *
 * Usage: node scripts/check-windows.mjs <url of a running build> [cars] [cities] [ms] [folder for pictures]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { realTime } from './lib/realTime.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cars = 'compact_hatch,classic_sedan,modern_taxi,urban_suv,city_van,utility_pickup,rubicon_4x4,gt_sport_coupe,city_tuk_tuk', cities = 'metro_central,london_thames', frames = '33,100', shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all(cities.split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message, (e.stack ?? '').split('\n')[1]); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0, pedestrianDensity: 0.4 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.LOOK ? `&look=${process.env.LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing' && window.__sawariEngine.emergency.stock.police, null, { timeout: 180000 });
  await page.evaluate(autodrive);
  await page.evaluate(realTime);
  for (const car of cars.split(',')) for (const ms of frames.split(',').map(Number)) {
    await page.evaluate((id) => {
      const e = window.__sawariEngine;
      e.emergency.reset();
      if (e.gameState !== 'playing') e.setGameState('playing');
      if (e.jobs.activeJob) e.cancelJob();
      const s = e.saveData;
      window.__model = s.selectedVehicleId === id ? null : e.playerModel;
      s.ownedVehicles[id] = { ...Object.values(s.ownedVehicles)[0], vehicleId: id, damage: { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 } };
      const next = { ...s, selectedVehicleId: id };
      window.__sawariUi.onSaveUpdated(next);
      e.refreshPlayerAppearance(next);
    }, car);
    await page.waitForFunction(() => window.__sawariEngine.playerModel !== window.__model && window.__sawariEngine.driver && window.__sawariEngine.carFrame?.model === window.__sawariEngine.playerModel, null, { timeout: 30000 });
    for (const kind of ['fine', 'fare']) {
      const r = await page.evaluate(async ({ kind, ms, pictures }) => {
        const e = window.__sawariEngine;
        const V = e.camera.position.constructor;
        const pics = [];
        const out = { seconds: 0, window: 0, handCm: null, noteCm: 0, pane: 'down before every hand', gaze: 0, looked: 0, cuts: [], picks: 0 };
        /** Both look at each other: turned to the side by less than so many degrees. */
        const gaze = (a, b) => {
          const head = a.bone('head');
          const d = new V(0, 0, 1).applyQuaternion(head.getWorldQuaternion(e.camera.quaternion.clone()));
          const to = b.bone('head').getWorldPosition(new V()).sub(head.getWorldPosition(new V()));
          d.y = to.y = 0;
          return (d.angleTo(to) * 180) / Math.PI;
        };
        const look = (deal, who, driver, holds) => {
          const f = e.carFrame;
          const dh = driver.hand(deal.driverHand, new V());
          const oh = who.hand(deal.otherHand, new V());
          if (holds) {
            const m = deal.meet(new V()), ax = new V(1, 0, 0).applyQuaternion(deal.note.quaternion);
            out.miss = [dh.distanceTo(m.clone().addScaledVector(ax, -0.05)), oh.distanceTo(m.clone().addScaledVector(ax, 0.05))].map((x) => Math.round(x * 100));
            const d = dh.distanceTo(oh) * 100;
            out.handCm = out.handCm === null ? d : Math.min(out.handCm, d);
            // Each hand on its end of the notes
            out.noteCm = Math.max(out.noteCm, ...[dh, oh].map((h) => Math.max(0, h.distanceTo(deal.note.position) * 100 - 8.5)));
          }
          // Whoever puts a hand through the plane of the window finds it open
          const pane = e.playerModel.root.getObjectByName(deal.side === f.driverSide ? 'pane_drv' : 'pane_kerb');
          const home = pane?.userData.home;
          const open = !pane || !pane.visible;
          for (const h of [dh, oh]) {
            const l = e.playerModel.chassisGroup.worldToLocal(h.clone());
            const [a] = [l.x * deal.side];
            if (home !== undefined && !open && l.y > f.cabin.base && Math.abs(a - f.halfW * 0.86) < 0.07 && Math.abs(l.z - f.driverSeat.z - 0.3) < 0.6) out.pane = 'A HAND IN THE GLASS';
          }
        };
        for (let i = 0; i < 2400 / ms; i++) window.__frame(ms);
        if (e.gameState !== 'playing') e.setGameState('playing');
        for (let i = 0; i < 600 / ms; i++) window.__frame(ms);
        window.__fresh();
        if (kind === 'fine') {
          window.__hit();
          let t = 0;
          // Rescue and police together take some 31 s
          for (; t < 38 && (t < 0.3 || !window.__free()); t += ms / 1000) {
            window.__frame(ms);
            const s = e.emergency.stop;
            // Before the window the officer only walks there
            if (!s || s.outside) continue;
            out.seconds += ms / 1000;
            look(s.deal, s.officer, s.driver, s.timeline.is('take') && s.timeline.k > 0.3 && s.timeline.k < 0.65);
            // He turns to the window with his last steps, 0.62 s
            if (s.timeline.k > 0.42 || !s.timeline.is('say')) { out.gaze = Math.max(out.gaze, gaze(s.driver, s.officer), gaze(s.officer, s.driver)); out.looked++; }
            const now = `${s.timeline.step} ${Math.floor(s.timeline.k * 2)}`;
            if (pictures && now !== out.last) { out.last = now; e.drawScene(); pics.push([now, e.renderer.domElement.toDataURL('image/jpeg', 0.85)]); }
          }
        } else {
          let started = false;
          for (let i = 0; i < 90000 / ms; i++) {
            if (!e.jobs.activeJob && !started) { if (e.jobs.pendingDispatchOffer) e.acceptDispatchOffer(); else e.jobs.scheduleNextAutoOffer?.(e.playMs, 10); }
            const job = e.jobs.activeJob;
            const st = job?.state ?? 'none';
            if (/EN_ROUTE/.test(st) && !e.sceneBusy) {
              const [x, z] = st === 'EN_ROUTE_PICKUP' ? [job.pickupX, job.pickupZ] : [job.dropoffX, job.dropoffZ];
              if (Math.hypot(e.lastPlayerX - x, e.lastPlayerZ - z) > 3) {
                let best = null;
                for (const g of [...e.roadGraph.adjacency.values()].flat()) for (let s = 0; s < g.path.length; s += 2) { const p = g.path.poseAt(s); const d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { d, p }; }
                e.physics.resetVehicleUpright(x, z, Math.atan2(best.p.dirX, best.p.dirZ));
                window.__fresh();
              }
            }
            window.__frame(ms);
            const a = e.pedestrians.alighting;
            if (st === 'EXITING') { started = true; out.seconds += ms / 1000; }
            if (a && a.actsDriver) {
              out.window += ms / 1000;
              look(a.deal, a.actor, a.driver, a.timeline.is('pay') && a.timeline.k > 0.3 && a.timeline.k < 0.75);
              if (a.timeline.is('thanks') && a.timeline.k > 0.35 && a.timeline.k < 0.8) { out.gaze = Math.max(out.gaze, gaze(a.driver, a.actor), gaze(a.actor, a.driver)); out.looked++; }
              const now = `${a.timeline.step} ${Math.floor(a.timeline.k * 2)}`;
              if (pictures && now !== out.last) { out.last = now; e.drawScene(); pics.push([now, e.renderer.domElement.toDataURL('image/jpeg', 0.85)]); }
            }
            if (started && (e.gameState === 'ride_summary' || (st === 'none' && !a?.actsDriver))) break;
            if (i % 200 === 0) await new Promise((r) => setTimeout(r, 0));
          }
        }
        delete out.last;
        for (const k of ['seconds', 'window', 'handCm', 'noteCm', 'gaze']) if (out[k] !== null) out[k] = +out[k].toFixed(1);
        out.fly = window.__watch.fly;
        // Over the own bonnet the lens is where the box of the taxi would be, but not in it
        out.inside = Object.fromEntries(Object.entries(window.__watch.inside).filter(([k]) => k !== 'taxi'));
        return { ...out, pics };
      }, { kind, ms, pictures: Boolean(shots) && ms === Number(frames.split(',')[0]) });
      r.pics.forEach(([n, d], i) => fs.writeFileSync(`${shots}/${city}_${car}_${kind}_${String(i).padStart(2, '0')}_${n.replace(' ', '_')}.jpg`, Buffer.from(d.split(',')[1], 'base64')));
      delete r.pics;
      delete r.cuts;
      delete r.picks;
      const ok = r.looked > 0 && r.pane.startsWith('down') && r.gaze < 32 && r.seconds <= (kind === 'fare' ? 6.8 : 8) && !r.fly && !Object.keys(r.inside).length;
      if (!ok) bad++;
      if (!ok || process.env.ALL) console.log(ok ? 'ok  ' : 'FAIL', city, car, `${ms} ms`, kind, JSON.stringify(r));
    }
  }
  await page.close();
}));
await browser.close();
console.log(bad ? `${bad} with a fault` : 'Every payment goes from hand to hand through an open window.');
process.exit(bad ? 1 : 0);
