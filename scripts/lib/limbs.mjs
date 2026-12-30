/** Runs in the page: how deep the parts of a person are in the sheets of the player's car. */
export function limbs() {
  const e = window.__sawariEngine;
  const V = e.camera.position.constructor;
  const CELL = 0.03;
  /** The outer skin of a part of the car, seen from the side: for each place (z, y) how far out it is. */
  const skinOf = (top, skip, side) => {
    const back = top.matrixWorld.clone().invert();
    const cells = new Map();
    const [a, b, c] = [new V(), new V(), new V()];
    const halfW = e.carFrame.halfW + 0.03;
    top.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry.index) return;
      for (let q = o; q && q !== top; q = q.parent) if (skip(q)) return;
      const names = [o.material].flat().map((m) => m.name).join();
      if (!/paint|trim|glass|canopy/.test(names)) return;
      const p = o.geometry.attributes.position;
      const ix = o.geometry.index.array;
      const m = back.clone().multiply(o.matrixWorld);
      for (let i = 0; i < ix.length; i += 3) {
        a.fromBufferAttribute(p, ix[i]).applyMatrix4(m);
        b.fromBufferAttribute(p, ix[i + 1]).applyMatrix4(m);
        c.fromBufferAttribute(p, ix[i + 2]).applyMatrix4(m);
        const area = (b.z - a.z) * (c.y - a.y) - (b.y - a.y) * (c.z - a.z);
        if (Math.abs(area) < 1e-7) continue;
        const [z0, z1] = [Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)];
        const [y0, y1] = [Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y)];
        for (let zi = Math.ceil(z0 / CELL); zi <= z1 / CELL; zi++) for (let yi = Math.ceil(y0 / CELL); yi <= y1 / CELL; yi++) {
          const [z, y] = [zi * CELL, yi * CELL];
          const u = ((z - a.z) * (c.y - a.y) - (y - a.y) * (c.z - a.z)) / area;
          const v = ((b.z - a.z) * (y - a.y) - (b.y - a.y) * (z - a.z)) / area;
          if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
          const x = (a.x + (b.x - a.x) * u + (c.x - a.x) * v) * side;
          if (top === e.playerModel.chassisGroup && (x > halfW || x < halfW * (y < e.carFrame.cabin.base ? 0.86 : 0.72))) continue;
          const key = zi * 1000 + yi;
          if (!(cells.get(key) >= x)) cells.set(key, x);
        }
      }
    });
    return cells;
  };
  window.__shells = () => {
    const m = e.playerModel;
    m.root.updateWorldMatrix(true, true);
    const f = e.carFrame;
    const doors = [f.rearDoor, f.driverDoor].filter(Boolean);
    // The joined shape of the shut car (closedCar.ts) is not drawn while a door is open, and has its doors in it
    const isDoor = (q) => doors.some((d) => d.pivot === q) || /mirror|sign|^pane_|^closed_car$/.test(q.name);
    return [
      ...[1, -1].map((side) => ({ name: 'body', top: m.chassisGroup, side, cells: skinOf(m.chassisGroup, isDoor, side), thick: 0.05 })),
      ...doors.map((d) => { const side = Math.sign(m.chassisGroup.worldToLocal(d.pivot.getWorldPosition(new V())).x) || 1; return { name: d === f.rearDoor ? 'rear door' : 'front door', door: d, top: d.pivot, side, cells: skinOf(d.pivot, (q) => /^pane_/.test(q.name), side), thick: 0.05 }; }),
    ];
  };
  const CHAINS = [['arm_l', 'forearm_l', 0.045], ['forearm_l', 'hand_l', 0.035], ['arm_r', 'forearm_r', 0.045], ['forearm_r', 'hand_r', 0.035], ['thigh_l', 'shin_l', 0.06], ['shin_l', 'foot_l', 0.045], ['thigh_r', 'shin_r', 0.06], ['shin_r', 'foot_r', 0.045], ['hips', 'chest', 0.11], ['chest', 'neck', 0.1], ['neck', 'head', 0.07]];
  /** Centimetres by which somebody is in something, by limb. */
  window.__through = (actor, shells) => {
    const out = {};
    const [p, q, w, l] = [new V(), new V(), new V(), new V()];
    const parts = CHAINS.map(([a, b, r]) => [`${a.replace(/_.$/, '')}`, actor.bone(a), actor.bone(b), r, null]);
    for (const s of ['l', 'r']) {
      parts.push(['hand', actor.bone(`hand_${s}`), null, 0.02, [s === 'l' ? 0.02 : -0.02, -0.11, 0.02]]);
      parts.push(['foot', actor.bone(`foot_${s}`), null, 0.03, null]);
    }
    actor.rig.root.updateWorldMatrix(true, true);
    const floor = e.carFrame.cabin.floor;
    for (const [name, a, b, r, tip] of parts) {
      if (!a) continue;
      a.getWorldPosition(p);
      if (b) b.getWorldPosition(q);
      else if (tip) a.localToWorld(q.set(...tip));
      else q.copy(p);
      const n = Math.max(1, Math.ceil(p.distanceTo(q) / 0.015));
      for (let i = 0; i <= n; i++) {
        w.lerpVectors(p, q, i / n);
        for (const s of shells) {
          l.copy(w);
          s.top.worldToLocal(l);
          const x = s.cells.get(Math.round(l.z / CELL) * 1000 + Math.round(l.y / CELL));
          if (x === undefined) continue;
          const at = l.x * s.side;
          // Depth of the limb's surface in the sheet between outer skin and lining
          const depth = Math.min(x - (at - r), at + r - (x - s.thick));
          if (depth > 0.02) { const k = `${name} in ${s.name}`; if (!(out[k] >= +(depth * 100).toFixed(1))) (window.__where ??= {})[k] = [a.name, ...[l.x * s.side, l.y, l.z].map((v) => +v.toFixed(2))]; out[k] = Math.max(out[k] ?? 0, +(depth * 100).toFixed(1)); }
        }
        // Inside the outline of the car nobody is lower than the floor
        l.copy(w);
        e.playerModel.chassisGroup.worldToLocal(l);
        if (Math.abs(l.x) < e.carFrame.halfW - 0.12 && Math.abs(l.z) < e.carFrame.halfL && l.y < floor - 0.02) out[`${name} under the floor`] = Math.max(out[`${name} under the floor`] ?? 0, +((floor - l.y) * 100).toFixed(1));
      }
    }
    return out;
  };
}
