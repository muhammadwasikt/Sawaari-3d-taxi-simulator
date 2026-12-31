/** Runs in the page, after `limbs`: every point of head, hair and back against the roof and the posts of the player's car. */
export function roofs() {
  const e = window.__sawariEngine;
  const V = e.camera.position.constructor;
  const CELL = 0.03;
  const key = (x, z) => Math.round(x / CELL) * 1000 + Math.round(z / CELL);
  /** The roof as it is seen from above: for each place (x, z) how high its lowest sheet is, in the car's own axes. */
  window.__roof = () => {
    const { playerModel: m, carFrame: f } = e;
    m.root.updateWorldMatrix(true, true);
    const back = m.chassisGroup.matrixWorld.clone().invert();
    const cells = new Map();
    // Some roofs are of black gloss, which is trim as the lining under a painted one is: of trim the upper sheet counts
    const gloss = new Map();
    const [a, b, c, n, d] = [new V(), new V(), new V(), new V(), new V()];
    const doors = [f.rearDoor, f.driverDoor].filter(Boolean).map((q) => q.pivot);
    m.chassisGroup.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry.index) return;
      for (let q = o; q && q !== m.chassisGroup; q = q.parent) if (doors.includes(q) || /mirror|sign|^pane_|^closed_car$|person/.test(q.name)) return;
      const names = [o.material].flat().map((x) => x.name).join();
      const trim = /trim/.test(names);
      if (!trim && !/paint|glass|canopy/.test(names)) return;
      const p = o.geometry.attributes.position;
      const ix = o.geometry.index.array;
      const t = back.clone().multiply(o.matrixWorld);
      for (let i = 0; i < ix.length; i += 3) {
        a.fromBufferAttribute(p, ix[i]).applyMatrix4(t);
        b.fromBufferAttribute(p, ix[i + 1]).applyMatrix4(t);
        c.fromBufferAttribute(p, ix[i + 2]).applyMatrix4(t);
        if (Math.min(a.y, b.y, c.y) < f.cabin.roof - 0.2) continue;
        n.copy(b).sub(a).cross(d.copy(c).sub(a));
        if (Math.abs(n.y) < 0.6 * n.length()) continue;
        const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
        if (Math.abs(area) < 1e-8) continue;
        for (let xi = Math.ceil(Math.min(a.x, b.x, c.x) / CELL); xi <= Math.max(a.x, b.x, c.x) / CELL; xi++) for (let zi = Math.ceil(Math.min(a.z, b.z, c.z) / CELL); zi <= Math.max(a.z, b.z, c.z) / CELL; zi++) {
          const [x, z] = [xi * CELL, zi * CELL];
          const u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / area;
          const v = ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / area;
          if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
          const y = a.y + (b.y - a.y) * u + (c.y - a.y) * v;
          const k = xi * 1000 + zi;
          if (trim ? !(gloss.get(k) >= y) : !(cells.get(k) <= y)) (trim ? gloss : cells).set(k, y);
        }
      }
    });
    for (const [k, y] of gloss) if (!cells.has(k)) cells.set(k, y);
    return cells;
  };
  /** The points that go with head and back, once for each figure. */
  const points = new WeakMap();
  const pointsOf = (mesh) => {
    let list = points.get(mesh);
    if (list) return list;
    const upper = new Set(mesh.skeleton.bones.flatMap((b, i) => (/^(head|neck|chest|spine|clavicle|jaw|hair)/.test(b.name) ? [i] : [])));
    const [si, sw] = [mesh.geometry.attributes.skinIndex, mesh.geometry.attributes.skinWeight];
    list = [];
    for (let i = 0; i < si.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (upper.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
      if (w > 0.6) list.push(i);
    }
    points.set(mesh, list);
    return list;
  };
  const p = new V();
  /**
   * How far under the roof the highest point is, in metres (less than 0: outside), and how deep, in centimetres, any of
   * them is in a post or a wall. `beside`: the walls count, for whoever gets in or out.
   */
  window.__head = (actor, roof, shells = []) => {
    const { chassisGroup } = e.playerModel;
    actor.rig.root.updateWorldMatrix(true, true);
    let [gap, at, deep, where] = [Infinity, null, 0, null];
    const back = chassisGroup.matrixWorld.clone().invert();
    const sides = shells.map((s) => ({ s, m: s.top.matrixWorld.clone().invert() }));
    const l = new V();
    let [top, front] = [-Infinity, 0];
    actor.rig.body.traverse((o) => {
      if (!o.isSkinnedMesh || o.name === 'person_far') return;
      // The renderer does this when it draws, and here nothing is drawn
      o.bindMatrixInverse.copy(o.matrixWorld).invert();
      o.skeleton.update();
      const pos = o.geometry.attributes.position;
      for (const i of pointsOf(o)) {
        o.applyBoneTransform(i, p.fromBufferAttribute(pos, i));
        p.applyMatrix4(o.matrixWorld);
        const w = l.copy(p).applyMatrix4(back);
        const y = roof.get(key(w.x, w.z));
        if (w.y > top) [top, front] = [w.y, w.z];
        if (y !== undefined && y - w.y < gap) { gap = y - w.y; at = [w.x, w.y, w.z].map((v) => +v.toFixed(2)); }
        for (const { s, m } of sides) {
          l.copy(p).applyMatrix4(m);
          const x = s.cells.get(Math.round(l.z / CELL) * 1000 + Math.round(l.y / CELL));
          if (x === undefined) continue;
          const d = Math.min(l.x * s.side - (x - s.thick), x - l.x * s.side) * 100;
          if (d > deep) { deep = d; where = [s.name, ...[l.x * s.side, l.y, l.z].map((v) => +v.toFixed(2))]; }
        }
      }
    });
    return { gap, at, deep, where, top, front };
  };
  /** The four wheels as cylinders, in the car's own axes. */
  window.__wheels = () => {
    const { root } = e.playerModel;
    root.updateWorldMatrix(true, true);
    const back = root.matrixWorld.clone().invert();
    return ['fl', 'fr', 'rl', 'rr'].map((n) => root.getObjectByName(`wheel_${n}`)).filter(Boolean).map((wheel) => {
      const [low, high] = [new V(Infinity, Infinity, Infinity), new V(-Infinity, -Infinity, -Infinity)];
      wheel.traverse((o) => {
        if (!o.isMesh) return;
        const pos = o.geometry.attributes.position;
        const t = back.clone().multiply(o.matrixWorld);
        for (let i = 0; i < pos.count; i += 3) { p.fromBufferAttribute(pos, i).applyMatrix4(t); low.min(p); high.max(p); }
      });
      return { x: (low.x + high.x) / 2, y: (low.y + high.y) / 2, z: (low.z + high.z) / 2, half: (high.x - low.x) / 2, r: (high.y - low.y) / 2 };
    });
  };
  /** Centimetres by which a foot or a shin is in one of them. */
  window.__inWheel = (actor, wheels) => {
    const { root } = e.playerModel;
    let deep = 0;
    for (const side of ['l', 'r']) for (const [name, thick] of [['foot', 0.05], ['toe', 0.04], ['shin', 0.055]]) {
      const bone = actor.bone(`${name}_${side}`);
      if (!bone) continue;
      root.worldToLocal(bone.getWorldPosition(p));
      for (const w of wheels) deep = Math.max(deep, Math.min(w.r + thick - Math.hypot(p.y - w.y, p.z - w.z), w.half + thick - Math.abs(p.x - w.x)) * 100);
    }
    return deep;
  };
}
