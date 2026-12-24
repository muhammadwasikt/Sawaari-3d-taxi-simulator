/** Runs in the page after `autodrive`: `__accident(n)` plays accident number n and watches every step. */
export async function prepareAccidents(page) {
  await page.evaluate(() => {
    const e = window.__sawariEngine;
    let seed = 12345;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const edges = [...e.roadGraph.adjacency.values()].flat();
    const KINDS = ['lane', 'narrow', 'junction', 'pavement', 'dead end', 'facing a wall', 'crosswise', 'water'];
    const { ground } = e.streets;
    const deadEnds = edges.filter((d) => (e.roadGraph.adjacency.get(d.toNodeId) ?? []).length <= 1);
    const narrow = [...edges].sort((a, b) => a.segment.width - b.segment.width).slice(0, Math.ceil(edges.length / 4));
    const right = e.roadGraph.drivingSide === 'right' ? 1 : -1;
    /** Where the taxi stands and which way it looks, for accident number `n`. */
    window.__spot = (n) => {
      seed = 1000 + n * 7919;
      for (let i = 0; i < 20; i++) rand();
      const kind = KINDS[n % KINDS.length];
      for (let tries = 0; tries < 400; tries++) {
        const pool = kind === 'narrow' ? narrow : kind === 'dead end' && deadEnds.length ? deadEnds : edges;
        const edge = pool[Math.floor(rand() * pool.length)];
        if (edge.distance < 14) continue;
        const along = kind === 'junction' ? edge.distance - 3 - rand() * 5 : kind === 'dead end' ? edge.distance - 6 - rand() * 14 : 6 + rand() * (edge.distance - 12);
        const p = edge.path.poseAt(along);
        const side = edge.segment.oneWay ? 0 : edge.segment.width * 0.24 * right;
        let off = side;
        let heading = Math.atan2(p.dirX, p.dirZ);
        if (kind === 'pavement') off = (edge.segment.width / 2 + 0.6) * right;
        if (kind === 'facing a wall') { off = (edge.segment.width / 2 - 1.5) * right; heading -= (Math.PI / 2) * right; }
        if (kind === 'crosswise') heading += Math.PI / 2 + (rand() - 0.5);
        const [x, z] = [p.x - p.dirZ * off, p.z + p.dirX * off];
        const taxi = e.taxiBox(x, z, heading);
        if (!ground.fits(taxi, 0.1) || Math.abs(x) > e.currentGeo.boundsRadius * 0.85 || Math.abs(z) > e.currentGeo.boundsRadius * 0.85) continue;
        if (kind === 'water' && tries < 300) {
          let wet = false;
          for (let a = 0; a < 6.3; a += 0.5) wet ||= e.cityWorld.isOutOfBounds(x + Math.sin(a) * 18, z + Math.cos(a) * 18);
          if (!wet) continue;
        }
        return { kind, x, z, heading };
      }
      return null;
    };
    const overlap = (a, b) => {
      // Touching boxes by their corners and edges, sampled finely: independent of the game's own test
      const inside = (q, x, z, m) => { const [dx, dz, s, c] = [x - q.x, z - q.z, Math.sin(q.headingRad), Math.cos(q.headingRad)]; return Math.abs(dx * c - dz * s) < q.halfW - m && Math.abs(dx * s + dz * c) < q.halfL - m; };
      for (const [p, q] of [[a, b], [b, a]]) for (let i = -1; i <= 1; i += 0.25) for (let j = -1; j <= 1; j += 0.125) {
        const [s, c] = [Math.sin(p.headingRad), Math.cos(p.headingRad)];
        if (inside(q, p.x + c * p.halfW * i + s * p.halfL * j, p.z - s * p.halfW * i + c * p.halfL * j, 0.06)) return true;
      }
      return false;
    };
    const inHouse = (b) => {
      const [s, c] = [Math.sin(b.headingRad), Math.cos(b.headingRad)];
      for (let i = -1; i <= 1; i += 0.5) for (let j = -1; j <= 1; j += 0.2) if (e.cityWorld.isInsideBuilding(b.x + c * (b.halfW - 0.1) * i + s * (b.halfL - 0.1) * j, b.z - s * (b.halfW - 0.1) * i + c * (b.halfL - 0.1) * j)) return true;
      return false;
    };
    const apart = (a, b) => {
      let least = 99;
      for (const [p, q] of [[a, b], [b, a]]) for (let i = -1; i <= 1; i += 0.25) for (let j = -1; j <= 1; j += 0.1) {
        const [s, c] = [Math.sin(p.headingRad), Math.cos(p.headingRad)];
        const [x, z] = [p.x + c * p.halfW * i + s * p.halfL * j, p.z - s * p.halfW * i + c * p.halfL * j];
        const [dx, dz, s2, c2] = [x - q.x, z - q.z, Math.sin(q.headingRad), Math.cos(q.headingRad)];
        least = Math.min(least, Math.hypot(Math.max(0, Math.abs(dx * c2 - dz * s2) - q.halfW), Math.max(0, Math.abs(dx * s2 + dz * c2) - q.halfL)));
      }
      return least;
    };
    // What a car of the traffic is doing that a police car or an ambulance stands in
    const who = (c) => { const a = e.traffic.agents.find((k) => k.x === c.x && k.z === c.z); return a && { v: +a.speedMs.toFixed(1), slides: Boolean(a.slide), hurt: +a.damagedTimer.toFixed(1), enters: Boolean(a.entering), stuck: +a.stuckSec.toFixed(1) }; };
    window.__accident = async (n, pause) => {
      const at = window.__spot(n);
      if (!at) return null;
      e.emergency.clear();
      e.farewell = null;
      if (e.jobs.activeJob) e.cancelJob();
      e.setGameState('playing');
      e.physics.resetVehicleUpright(at.x, at.z, at.heading);
      e.shot = null;
      // Only as much traffic at the place as there would be: nobody stands inside the taxi
      for (const a of e.traffic.agents) if (Math.hypot(a.x - at.x, a.z - at.z) < 14) { a.along = Math.max(0, a.along - 30); }
      for (let k = 0; k < 12; k++) window.__step(false);
      if (Math.hypot(e.lastPlayerX - at.x, e.lastPlayerZ - at.z) > 1.2) return null; // No place for a car: something pushed it away
      const i = n % 5;
      const w = e.pedestrians.walkers[i];
      Object.assign(w, { carried: null, hitCooldown: 0, fallTimer: 0, resting: false, knockOffsetX: 0, knockOffsetZ: 0, knockVelX: 0, knockVelZ: 0 });
      const base = w.path.poseAt(w.along);
      const [side, far] = [(((n * 13) % 5) - 2) * 1.1, 3.6 + (n % 3) * 0.8];
      const px = at.x + Math.sin(at.heading) * far + Math.cos(at.heading) * side;
      const pz = at.z + Math.cos(at.heading) * far - Math.sin(at.heading) * side;
      Object.assign(w, { knockOffsetX: px - base.x, knockOffsetZ: pz - base.z, worldX: px, worldZ: pz, fallTimer: 2.5, headingRad: n * 1.3 });
      e.handlePedestrianAccidentResponse(i, px, pz, at.x, at.z, at.heading);
      // The officer and the paramedics come over the network, much slower than time runs here
      for (let k = 0; k < 200 && !(e.emergency.officer && e.emergency.medics); k++) await new Promise((d) => setTimeout(d, 25));
      const r = { n, ...at, frames: 0, house: {}, overlaps: {}, jumps: {}, setDown: {}, close: {}, people: 0, seen: 0, dark: {}, patientIn: 0, seconds: 0, scenes: {}, came: {}, traffic: 0, shots: 0, steps: [] };
      const last = {};
      const add = (o, k, v = 1) => (o[k] = (o[k] ?? 0) + v);
      let lastShot = null;
      let before = null;
      let quiet = 0;
      for (let f = 0; f < 30 * 200; f++) {
        before = e.shot;
        window.__step(false);
        r.frames++;
        if (f % 90 === 0) await new Promise((d) => setTimeout(d, 0));
        const m = e.emergency;
        const now = `${m.policeState}${m.police ? '' : '?'}${m.stop ? '+' : ''}/${m.ambulanceState}${m.ambulance ? '' : '?'}${m.rescue ? '+' : ''}`;
        if (r.steps.at(-1)?.[1] !== now) r.steps.push([+(f / 30).toFixed(1), now]);
        const taxi = e.taxiBox(e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad());
        const cars = e.carsNear(taxi.x, taxi.z, 90);
        const units = [['police', m.police], ['ambulance', m.ambulance]].filter(([, u]) => u);
        for (const [k, u] of units) {
          const b = u.way.box;
          r.came[k] = true;
          if (inHouse(b)) add(r.house, k);
          if (last[k]?.u === u && Math.hypot(b.x - last[k].x, b.z - last[k].z) > 1.4) {
            // In a cut between two pictures, or where nobody looks, it is no jump
            const cut = e.shot && e.shot !== before;
            if (cut || !(e.seenByPlayer(b.x, b.z) || e.seenByPlayer(last[k].x, last[k].z))) add(r.setDown, k);
            else add(r.jumps, k);
          }
          last[k] = { u, x: b.x, z: b.z };
          if (overlap(b, taxi)) { add(r.overlaps, `${k}/taxi`); r.hits ??= []; if (r.hits.length < 3) r.hits.push([+(f / 30).toFixed(1), k, 'taxi', +u.way.speedMs.toFixed(1), Math.round(e.speedKmh), now, u.way.reversing ? 'back' : 'on', +apart(b, taxi).toFixed(2), [b.x, b.z, b.headingRad, taxi.x, taxi.z, taxi.headingRad].map((v) => +v.toFixed(2))]); }
          for (const c of cars) if (Math.hypot(c.x - b.x, c.z - b.z) < 14 && overlap(b, c)) { add(r.overlaps, `${k}/traffic`); r.hits ??= []; if (r.hits.length < 3) r.hits.push([+(f / 30).toFixed(1), k, +u.way.speedMs.toFixed(1), +c.x.toFixed(1), +c.z.toFixed(1), +b.x.toFixed(1), +b.z.toFixed(1), who(c), u.way.reversing ? 'back' : 'on']); }
          if (u.way.speedMs < 0.05 && ((k === 'ambulance' && m.ambulanceState === 'rescuing') || (k === 'police' && m.stop))) {
            const g = Math.min(apart(b, taxi), ...units.filter(([o, v]) => o !== k && v.way.speedMs < 0.05).map(([, o]) => apart(b, o.way.box)));
            r.close[k] = Math.min(r.close[k] ?? 99, +g.toFixed(2));
          }
        }
        if (units.length === 2 && overlap(units[0][1].way.box, units[1][1].way.box)) add(r.overlaps, 'police/ambulance');
        const lies = m.injuredPedIndex >= 0 && m.ambulanceState === 'rescuing' && !m.rescue ? e.pedestrians.patientAt(m.injuredPedIndex)?.position : null;
        if (lies && (e.cityWorld.isInsideBuilding(lies.x, lies.z) || overlap({ x: lies.x, z: lies.z, headingRad: 0, halfW: 0.2, halfL: 0.2 }, taxi))) r.patientIn++;
        const kind = m.isStopSequenceActive() ? m.showing : e.shot?.kind === 'rescue' ? 'rescue' : null;
        if (kind && e.shot) {
          const people = m.castNow(kind, e.driver);
          if (e.shot !== lastShot) { r.shots++; lastShot = e.shot; }
          if (people.length) {
            // The people themselves, as the camera of the game sees them
            add(r.scenes, kind, 1 / 30);
            const cam = e.camera;
            const world = { ground, boxes: [{ ...taxi, height: e.carFrame.cabin.roof }, ...m.boxes, ...cars] };
            let shown = 0;
            for (const q of people) {
              const v = cam.position.clone().set(q.x, q.body, q.z).project(cam);
              const h = cam.position.clone().set(q.x, q.head, q.z).project(cam);
              const inPicture = [v, h].some((p) => Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.98 && p.z < 1);
              if (inPicture && (window.__sees(cam.position, { x: q.x, y: q.head, z: q.z }, world) || window.__sees(cam.position, { x: q.x, y: q.body, z: q.z }, world))) shown++;
            }
            r.people++;
            if (shown / people.length >= 2 / 3 - 1e-6) r.seen++;
            else add(r.dark, kind);
          }
          if (pause && people.length > 1 && !pause.done && r.scenes[pause.kind] > pause.at && kind === pause.kind) { pause.done = true; r.pausedAt = f; window.__resume = null; return r; }
        }
        quiet = m.policeState === 'idle' && m.ambulanceState === 'idle' ? quiet + 1 : 0;
        if (quiet > 15) break;
      }
      r.seconds = Math.round(r.frames / 30);
      r.ended = quiet > 15;
      return r;
    };
  });
  await page.evaluate(() => {
    const w = window.__sawariEngine;
    // The same question as the game asks, put again here with its own code: a line past houses, cars, posts and leaves
    window.__sees = (from, to, { ground, boxes }) => {
      const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
      const n = Math.ceil(Math.hypot(dx, dz) / 0.15);
      for (let i = 1; i < n; i++) {
        const k = i / n;
        const [x, y, z] = [from.x + dx * k, from.y + dy * k, from.z + dz * k];
        if (w.cityWorld.isInsideBuilding(x, z)) return false;
        for (const b of boxes) {
          const [ex, ez, s, c] = [x - b.x, z - b.z, Math.sin(b.headingRad), Math.cos(b.headingRad)];
          if (y < b.height - 0.05 && Math.abs(ex * c - ez * s) < b.halfW - 0.02 && Math.abs(ex * s + ez * c) < b.halfL - 0.02) return false;
        }
        if (k < 0.97) for (const p of ground.postsNear(x, z, 0.3)) if (Math.hypot(p.x - x, p.z - z) < p.radius) return false;
      }
      return true;
    };
  });
}
