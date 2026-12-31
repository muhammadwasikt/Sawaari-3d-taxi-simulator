/** Runs in the page, after `autodrive`: puts the taxi somewhere, drives it along its street, and moves a camera round it. */
export function stage() {
  const e = window.__sawariEngine;
  const still = (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true });
  const S = (window.__stage = { cam: null, t: 0, drive: null, heading: null, last: null });

  /** Along one street, edge after edge straight on, at `pace` metres a second. */
  const along = (at, pace) => {
    const edges = [...e.roadGraph.adjacency.values()].flat();
    let best = null;
    for (const g of edges) for (let s = 0; s < g.path.length; s += 2) {
      const q = g.path.poseAt(s);
      const d = Math.hypot(q.x - at[0], q.z - at[1]) + 6 * (1 - Math.cos(Math.atan2(q.dirX, q.dirZ) - at[2]));
      if (!best || d < best.d) best = { d, g, s };
    }
    return { g: best.g, s: best.s, pace };
  };
  const steer = (k) => {
    const d = S.drive;
    const v = Math.max(0, e.speedKmh / 3.6);
    const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
    while (d.s < d.g.path.length && (() => { const q = d.g.path.poseAt(d.s); return (q.x - x) * Math.sin(h) + (q.z - z) * Math.cos(h) < 5 + v * 0.5; })()) d.s += 0.5;
    if (d.s >= d.g.path.length) {
      // Straight over the crossing
      const next = (e.roadGraph.adjacency.get(d.g.toNodeId) ?? []).map((g) => { const q = g.path.poseAt(0); return { g, turn: 1 - Math.cos(Math.atan2(q.dirX, q.dirZ) - h) }; }).sort((a, b) => a.turn - b.turn)[0];
      if (next && next.turn < 0.2) [d.g, d.s] = [next.g, 0];
      else d.s = d.g.path.length - 0.01;
    }
    const q = d.g.path.poseAt(Math.min(d.s, d.g.path.length));
    let a = Math.atan2(q.x - x, q.z - z) - h;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    Object.assign(k, { throttle: v < d.pace ? 0.8 : 0, brake: 0, steer: Math.max(-1, Math.min(1, a * 1.8)), handbrake: false });
  };
  /** Whoever stands or creeps in the way drives somewhere else, out of the picture. */
  const clear = (far) => {
    const h = e.getPlayerHeadingRad();
    for (const a of e.traffic.agents) {
      const [dx, dz] = [a.x - e.lastPlayerX, a.z - e.lastPlayerZ];
      const [f, s] = [dx * Math.sin(h) + dz * Math.cos(h), dx * Math.cos(h) - dz * Math.sin(h)];
      if (f > -12 && f < far && Math.abs(s) < 2.6 && Math.cos(a.headingRad - h) > 0.3) e.traffic.clearAway({ x: a.x, z: a.z, headingRad: a.headingRad, halfW: 1, halfL: 2 }, e.roadGraph);
    }
  };
  S.clear = clear;

  /** Pickups or destinations with a free view of the car from `view`: degrees off the nose on the kerb's side, and metres. */
  S.places = (view) => {
    const nodes = [...e.roadGraph.nodesById.values()].filter((n) => Math.hypot(n.x, n.z) < 420);
    const jobs = nodes.flatMap((n) => e.jobs.generateOffers(e.roadGraph, n.x, n.z, 2));
    const cost = (j) => {
      const h = j.pickupHeadingRad;
      const kerb = e.carFrame.kerb;
      const a = h + (kerb * view[0] * Math.PI) / 180;
      const eye = [j.pickupX + Math.sin(a) * view[1], j.pickupZ + Math.cos(a) * view[1]];
      if (e.cityWorld.isInsideBuilding(eye[0], eye[1])) return 1e6;
      const ends = [[2.5, 0], [-4, 0], [-1, 3.5]].map(([f, s]) => [j.pickupX + Math.sin(h) * f + kerb * Math.cos(h) * s, j.pickupZ + Math.cos(h) * f - kerb * Math.sin(h) * s]);
      if (e.physics.posts.some((p) => ends.some(([x, z]) => {
        const [dx, dz] = [x - eye[0], z - eye[1]];
        const t = Math.max(0, Math.min(1, ((p.x - eye[0]) * dx + (p.z - eye[1]) * dz) / (dx * dx + dz * dz)));
        return Math.hypot(p.x - eye[0] - dx * t, p.z - eye[1] - dz * t) < 0.9;
      }))) return 1e6;
      let far = 0;
      for (const turn of [-0.25, 0, 0.25]) for (let d = 6; d < 60; d++) { if (e.cityWorld.isInsideBuilding(j.pickupX - Math.sin(a + turn) * d, j.pickupZ - Math.cos(a + turn) * d)) break; far++; }
      return far;
    };
    return jobs.map((j) => ({ j, c: cost(j) })).filter((o) => o.c < 1e6).sort((a, b) => a.c - b.c).map((o) => o.j);
  };
  /** Stands at the pickup of `job`, whose passenger is about to come. */
  S.meet = (job) => {
    e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
    e.jobs.availableJobs = [job];
    e.acceptJob(job.id);
    e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
    S.hold = true;
  };

  S.prepare = async (shot, prepare) => {
    if (shot.title) return prepare?.(e, S);
    if (shot.at) {
      const [x, z, h] = shot.at;
      e.physics.resetVehicleUpright(x, z, h);
      S.drive = along(shot.at, shot.pace ?? 10);
    }
    const said = await prepare?.(e, S, shot);
    for (let i = 0; i < 12; i++) window.__step(false, 0, 1 / 30, still);
    if (shot.at) clear(120);
    S.heading = null;
    S.t = 0;
    return said;
  };

  /** One picture on. Gives how far the car went along its own nose, in metres. */
  S.step = (dt, shown) => {
    const from = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
    if (document.body.dataset.state === 'title') {
      window.__step(shown, 0, dt);
      return 0;
    }
    S.clearEvery = ((S.clearEvery ?? 0) + 1) % 12;
    if (S.drive && !S.hold && S.clearEvery === 0) clear(70);
    const free = !S.drive && !S.hold;
    window.__step(shown && !S.cam, free ? (S.pace ?? 0) : 0, dt, S.hold ? still : S.drive ? steer : S.gentle ? (k) => { k.throttle = Math.min(k.throttle, S.gentle); } : undefined);
    S.t += dt;
    if (S.cam) {
      const p = e.playerModel.root.position;
      const h = e.getPlayerHeadingRad();
      // The camera hangs on the car softly, or every small turn of the wheel would shake the picture
      S.heading ??= h;
      S.heading += Math.atan2(Math.sin(h - S.heading), Math.cos(h - S.heading)) * (1 - Math.exp(-3 * dt));
      // `mid`: 1 where the middle of the road lies to the left of the car
      const c = S.cam({ t: S.t, mid: e.carFrame.driverSide, wide: e.camera.aspect > 1, p, h, S, e });
      if (c.wider) {
        // Where the game's own camera stands, but with more of what is beside it: for an upright picture
        if (e.camera.fov !== S.fovSet) S.fovOwn = e.camera.fov;
        S.fovSet = e.camera.fov = (Math.atan(Math.tan((S.fovOwn * Math.PI) / 360) * c.wider) * 360) / Math.PI;
        e.camera.updateProjectionMatrix();
        if (shown) e.drawScene();
        return (e.lastPlayerX - from[0]) * Math.sin(from[2]) + (e.lastPlayerZ - from[1]) * Math.cos(from[2]);
      }
      const [sin, cos] = [Math.sin(c.fixed ? c.fixed[2] : S.heading), Math.cos(c.fixed ? c.fixed[2] : S.heading)];
      const [ox, oz] = c.fixed ?? [p.x, p.z];
      const world = ([left, up, ahead], at = [ox, oz]) => [at[0] + cos * left + sin * ahead, up, at[1] - sin * left + cos * ahead];
      e.camera.clearViewOffset();
      e.camera.fov = c.fov;
      e.camera.position.set(...world(c.eye));
      e.camera.lookAt(...world(c.aim, c.fixed && c.follow ? [ox + (p.x - ox) * c.follow, oz + (p.z - oz) * c.follow] : undefined));
      e.camera.updateProjectionMatrix();
      e.camera.updateMatrixWorld(true);
      if (shown) e.drawScene();
    }
    return (e.lastPlayerX - from[0]) * Math.sin(from[2]) + (e.lastPlayerZ - from[1]) * Math.cos(from[2]);
  };
}
