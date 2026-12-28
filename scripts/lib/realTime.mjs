/** Runs in the page after `autodrive`: the game's own frame with any length, and eyes on the camera. */
export function realTime() {
  const e = window.__sawariEngine;
  let now = performance.now();
  performance.now = () => now;
  e.lastTimeMs = now;
  const inBox = (b, x, y, z) => {
    const [dx, dz, s, c] = [x - b.x, z - b.z, Math.sin(b.headingRad), Math.cos(b.headingRad)];
    return y < (b.height ?? 1.5) && Math.abs(dx * c - dz * s) < b.halfW && Math.abs(dx * s + dz * c) < b.halfL;
  };
  /** Whether the camera is in a wall, a vehicle or a person. */
  window.__inside = () => {
    const { x, y, z } = e.camera.position;
    if (document.body.dataset.view === 'inside') return null;
    if (e.cityWorld.isInsideBuilding(x, z)) return 'house';
    const p = e.playerModel.root.position;
    if (e.settings.cameraMode !== 'hood' && inBox(e.taxiBox(p.x, p.z, e.getPlayerHeadingRad()), x, y, z)) return 'taxi';
    for (const b of [...e.traffic.boxesNear(x, z, 14), ...e.emergency.boxes, ...(e.cityWorld.parked ?? []).map((c) => ({ ...c, halfW: 0.9, halfL: 2.2, height: 1.5 }))]) if (inBox(b, x, y, z)) return 'vehicle';
    const people = [...e.pedestrians.getWalkers().map((w) => [w.worldX, w.worldZ]), ...e.emergency.staff().map((s) => [s.worldX, s.worldZ])];
    if (y < 1.85 && people.some(([a, b]) => Math.hypot(a - x, b - z) < 0.28)) return 'person';
    return null;
  };
  let last = null;
  let [cuts, lastAge] = [0, 0];
  const heading = () => { const d = e.camera.getWorldDirection(e.camera.position.clone()); return Math.atan2(d.x, d.z); };
  window.__watch = { swing: 0, inside: {}, fly: 0 };
  /** One picture of the game after `ms`, as the browser would ask for it. */
  window.__frame = (ms, input) => {
    now += ms;
    e.touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, ...input };
    e.advanceFrame(now);
    // A new place for the same part is a cut as well
    if (e.shotAge < lastAge) cuts++;
    lastAge = e.shotAge;
    const at = { x: e.camera.position.x, y: e.camera.position.y, z: e.camera.position.z, h: heading(), place: e.shot ? `${e.shotPlace} ${cuts}` : 'drive' };
    const w = window.__watch;
    w.jumps ??= [];
    if (last && last.place === at.place) {
      const turn = Math.abs(Math.atan2(Math.sin(at.h - last.h), Math.cos(at.h - last.h)));
      w.turned = (w.turned ?? 0) + turn;
      w.swing = Math.max(w.swing, w.turned);
      const p = e.playerModel.root.position;
      if (Math.hypot(at.x - last.x, at.z - last.z) / (ms / 1000) > 6 + (e.speedKmh / 3.6) * 1.5 + (w.p ? Math.hypot(p.x - w.p.x, p.z - w.p.z) / (ms / 1000) : 0)) { w.fly++; w.jumps.push([at.place, +Math.hypot(at.x - last.x, at.z - last.z).toFixed(1), +e.shotAge.toFixed(2)]); }
    } else w.turned = 0;
    // Right after a cut nothing may still be on its way to its place
    if (last && last.place !== at.place) {
      w.sinceCut = 0;
      // A cut to nearly the same place is a jolt
      const turn = Math.abs(Math.atan2(Math.sin(at.h - last.h), Math.cos(at.h - last.h)));
      if (e.shot && last.place !== 'drive' && Math.hypot(at.x - last.x, at.y - last.y, at.z - last.z) < 3 && turn < 0.45 && Math.hypot(at.x - last.x, at.z - last.z) + turn > 0.05) (w.jolts ??= []).push([last.place, at.place, +Math.hypot(at.x - last.x, at.z - last.z).toFixed(1), Math.round(turn * 57)]);
    }
    else if (w.sinceCut !== undefined && w.sinceCut < 1200 && last) {
      w.sinceCut += ms;
      w.glide = Math.max(w.glide ?? 0, Math.hypot(at.x - last.x, at.z - last.z) / (ms / 1000) - (e.speedKmh / 3.6) * 1.2);
    }
    w.p = { x: e.playerModel.root.position.x, z: e.playerModel.root.position.z };
    last = at;
    const what = window.__inside();
    if (what) w.inside[what] = (w.inside[what] ?? 0) + 1;
  };
  window.__fresh = () => { window.__watch = { swing: 0, inside: {}, fly: 0 }; last = null; };
  window.__hit = () => {
    e.emergency.reset();
    if (e.jobs.activeJob) e.cancelJob();
    e.setGameState('playing');
    const P = e.playerModel.root.position;
    const h = e.getPlayerHeadingRad();
    const i = e.pedestrians.walkers.findIndex((w) => !w.resting);
    const w = e.pedestrians.walkers[i];
    Object.assign(w, { carried: null, hitCooldown: 0, fallTimer: 2.5, knockVelX: Math.sin(h) * 2, knockVelZ: Math.cos(h) * 2, stay: null });
    const q = w.path.poseAt(w.along);
    [w.worldX, w.worldZ] = [P.x + Math.sin(h) * 4.5 + Math.cos(h) * 0.8, P.z + Math.cos(h) * 4.5 - Math.sin(h) * 0.8];
    [w.knockOffsetX, w.knockOffsetZ] = [w.worldX - q.x, w.worldZ - q.z];
    e.physics.carryOn(Math.sin(h) * 8, Math.cos(h) * 8);
    e.handlePedestrianAccidentResponse(i, w.worldX, w.worldZ, P.x, P.z, h);
  };
  /** The person who was hit is drawn and inside the picture. */
  window.__patient = () => {
    const i = e.emergency.injuredPedIndex;
    const w = e.pedestrians.walkers[i];
    if (!w) return null;
    if (!w.rig?.root.visible) return 'not drawn';
    let drawn = 0;
    w.rig.root.traverseVisible((o) => { if (o.isMesh && o.material?.visible !== false) drawn++; });
    if (!drawn) return 'no mesh';
    const chest = w.rig.root.getObjectByName('chest') ?? w.rig.root;
    e.camera.updateMatrixWorld(true);
    const v = chest.getWorldPosition(e.camera.position.clone()).project(e.camera);
    return Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02 && v.z < 1 ? 'seen' : 'outside the picture';
  };
  window.__free = () => !e.emergency.isStopSequenceActive() && !e.emergency.justHit && !e.sceneBusy && !e.farewell;
}
