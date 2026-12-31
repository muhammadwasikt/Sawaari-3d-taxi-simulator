/**
 * Runs in the page: skin against the seats of the car, legs against its thin panels, arms against the own chest, and
 * whether somebody who gets in or out stands on anything.
 */
export function bodies() {
  const e = window.__sawariEngine;
  const V = e.camera.position.constructor;
  const CELL = 0.01;
  const [NX, NY, NZ, X0, Y0, Z0] = [180, 130, 330, -0.9, 0.2, -2];
  const at = (x, y, z) => (x * NY + y) * NZ + z;

  /** Every part of the cabin that does not move: closed bodies as cells with their depth in cells, the rest as triangles. */
  window.__cabin = () => {
    const { playerModel: m, carFrame: f } = e;
    m.root.updateWorldMatrix(true, true);
    const back = m.chassisGroup.matrixWorld.clone().invert();
    const doors = [f.rearDoor, f.driverDoor].filter(Boolean).map((q) => q.pivot);
    const inside = new Int8Array(NX * NY * NZ);
    const sheets = [];
    m.chassisGroup.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry.index) return;
      for (let q = o; q && q !== m.chassisGroup; q = q.parent) if (doors.includes(q) || !q.visible && /style/.test(q.name) || /mirror|sign|^pane_|^closed_car$|person|driver|steering|wheel|bumper|hood$|lamps|wiper|crack/.test(q.name)) return;
      const names = [o.material].flat().map((x) => x.name).join();
      if (!/trim|paint|canopy/.test(names)) return;
      const t = back.clone().multiply(o.matrixWorld);
      const pos = o.geometry.attributes.position;
      const pts = Array.from({ length: pos.count }, (_, i) => new V().fromBufferAttribute(pos, i).applyMatrix4(t));
      const ix = o.geometry.index.array;
      // Bodies that hang together, by their points
      const ids = new Map();
      const same = pts.map((p) => { const k = `${Math.round(p.x * 2000)},${Math.round(p.y * 2000)},${Math.round(p.z * 2000)}`; if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
      const up = Array.from({ length: ids.size }, (_, i) => i);
      const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
      for (let i = 0; i < ix.length; i += 3) { up[root(same[ix[i]])] = root(same[ix[i + 1]]); up[root(same[ix[i + 1]])] = root(same[ix[i + 2]]); }
      const parts = new Map();
      for (let i = 0; i < ix.length; i += 3) { const r = root(same[ix[i]]); if (!parts.has(r)) parts.set(r, []); parts.get(r).push([ix[i], ix[i + 1], ix[i + 2]]); }
      for (const tris of parts.values()) {
        const edges = new Map();
        for (const [a, b, c] of tris) for (const [p, q] of [[a, b], [b, c], [c, a]]) { const [u, v] = [same[p], same[q]]; if (u === v) continue; const k = u < v ? u * 1e6 + v : v * 1e6 + u; edges.set(k, (edges.get(k) ?? 0) + (u < v ? 1 : -1)); }
        const open = [...edges.values()].filter((n) => n !== 0).length;
        const [low, high] = [new V(9, 9, 9), new V(-9, -9, -9)];
        for (const t of tris) for (const i of t) { low.min(pts[i]); high.max(pts[i]); }
        const closed = /trim|painted_(dull|body)/.test(names) && open <= edges.size * 0.01 && high.x - low.x > 0.03 && high.y - low.y > 0.03 && high.z - low.z > 0.03;
        if (!closed) {
          if (high.y > f.cabin.floor + 0.02) for (const [a, b, c] of tris) if (Math.max(pts[a].y, pts[b].y, pts[c].y) > f.cabin.floor + 0.02) sheets.push([pts[a], pts[b], pts[c], `${o.name}:${names} ${[low.x, high.x, low.y, high.y, low.z, high.z].map((v) => v.toFixed(2)).join(' ')}`]);
          continue;
        }
        // Rays along the car's width: in where the skin looks against them, out where it looks along
        const rows = new Map();
        for (const [ia, ib, ic] of tris) {
          const [a, b, c] = [pts[ia], pts[ib], pts[ic]];
          const area = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
          if (Math.abs(area) < 1e-10) continue;
          for (let yi = Math.max(0, Math.ceil((Math.min(a.y, b.y, c.y) - Y0) / CELL - 0.5)); yi < NY && Y0 + (yi + 0.5) * CELL <= Math.max(a.y, b.y, c.y); yi++) for (let zi = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) - Z0) / CELL - 0.5)); zi < NZ && Z0 + (zi + 0.5) * CELL <= Math.max(a.z, b.z, c.z); zi++) {
            const [y, z] = [Y0 + (yi + 0.50137) * CELL, Z0 + (zi + 0.50173) * CELL];
            const u = ((y - a.y) * (c.z - a.z) - (z - a.z) * (c.y - a.y)) / area;
            const v = ((b.y - a.y) * (z - a.z) - (b.z - a.z) * (y - a.y)) / area;
            if (u < 0 || v < 0 || u + v > 1) continue;
            const k = yi * NZ + zi;
            if (!rows.has(k)) rows.set(k, []);
            rows.get(k).push([a.x + (b.x - a.x) * u + (c.x - a.x) * v, Math.sign(area)]);
          }
        }
        for (const [k, hits] of rows) {
          hits.sort((p, q) => p[0] - q[0]);
          let n = 0;
          for (let i = 0; i + 1 < hits.length; i++) {
            n += hits[i][1];
            if (n === 0) continue;
            for (let xi = Math.max(0, Math.ceil((hits[i][0] - X0) / CELL - 0.5)); xi < NX && X0 + (xi + 0.5) * CELL <= hits[i + 1][0]; xi++) inside[at(xi, Math.floor(k / NZ), k % NZ)] = 1;
          }
        }
      }
    });
    // How many cells deep: layer after layer from outside
    let layer = [];
    for (let i = 0; i < inside.length; i++) if (inside[i]) layer.push(i);
    const steps = [NY * NZ, -NY * NZ, NZ, -NZ, 1, -1];
    let cells = 0;
    for (let d = 1; layer.length && d < 20; d++) {
      const next = [];
      const rim = [];
      for (const i of layer) (steps.some((s) => { const n = inside[i + s]; return n === undefined || n === 0 || (n > 0 && n < d && n !== 1 && d > 2) || (d > 1 && n === -(d - 1)); }) ? rim : next).push(i);
      for (const i of rim) inside[i] = -d;
      cells += rim.length;
      layer = next;
    }
    return { inside, sheets, cells };
  };
  window.__depthAt = (cabin, x, y, z) => {
    const [xi, yi, zi] = [Math.floor((x - X0) / CELL), Math.floor((y - Y0) / CELL), Math.floor((z - Z0) / CELL)];
    if (xi < 0 || yi < 0 || zi < 0 || xi >= NX || yi >= NY || zi >= NZ) return 0;
    return Math.abs(cabin.inside[at(xi, yi, zi)]);
  };

  const lists = new WeakMap();
  const pointsOf = (mesh) => {
    if (lists.has(mesh)) return lists.get(mesh);
    const kind = mesh.skeleton.bones.map((b) => (/^(hips|spine|chest)/.test(b.name) ? 1 : /^(thigh|shin|foot|toe)/.test(b.name) ? 2 : 0));
    const [si, sw] = [mesh.geometry.attributes.skinIndex, mesh.geometry.attributes.skinWeight];
    const out = { trunk: [], legs: [] };
    for (let i = 0; i < si.count; i++) {
      const w = [0, 0, 0];
      for (let k = 0; k < 4; k++) w[kind[si.getComponent(i, k)]] += sw.getComponent(i, k);
      if (w[1] > 0.6) out.trunk.push(i);
      else if (w[2] > 0.6) out.legs.push(i);
    }
    lists.set(mesh, out);
    return out;
  };
  const p = new V();
  const meshOf = (actor) => { let r = null; actor.rig.body.traverse((o) => { if (o.isSkinnedMesh && o.name !== 'person_far') r = o; }); return r; };
  /** Centimetres of trunk and legs in the seats, and the bones of a leg that cross a panel. */
  window.__inSeats = (actor, cabin) => {
    actor.rig.root.updateWorldMatrix(true, true);
    const o = meshOf(actor);
    o.bindMatrixInverse.copy(o.matrixWorld).invert();
    o.skeleton.update();
    const back = e.playerModel.chassisGroup.matrixWorld.clone().invert();
    const out = {};
    for (const [kind, list] of Object.entries(pointsOf(o))) for (const i of list) {
      o.applyBoneTransform(i, p.fromBufferAttribute(o.geometry.attributes.position, i));
      p.applyMatrix4(o.matrixWorld).applyMatrix4(back);
      const d = window.__depthAt(cabin, p.x, p.y, p.z);
      const k = `${kind} in a seat`;
      if (d > (out[k]?.cm ?? 2)) out[k] = { cm: d, at: [p.x, p.y, p.z].map((v) => +v.toFixed(2)) };
    }
    const j = (n) => actor.bone(n)?.getWorldPosition(new V()).applyMatrix4(back);
    const [d, e1, e2, q, t, r] = Array.from({ length: 6 }, () => new V());
    for (const s of ['l', 'r']) for (const [a, b] of [['thigh', 'shin'], ['shin', 'foot'], ['foot', 'toe']]) {
      const [from, to] = [j(`${a}_${s}`), j(`${b}_${s}`)];
      if (!from || !to) continue;
      d.subVectors(to, from);
      for (const [A, B, C, of] of cabin.sheets) {
        e1.subVectors(B, A); e2.subVectors(C, A); q.crossVectors(d, e2);
        const det = e1.dot(q);
        if (Math.abs(det) < 1e-12) continue;
        t.subVectors(from, A);
        const u = t.dot(q) / det;
        if (u < 0 || u > 1) continue;
        r.crossVectors(t, e1);
        const v = d.dot(r) / det;
        if (v < 0 || u + v > 1) continue;
        const w = e2.dot(r) / det;
        if (w > 0 && w < 1) { p.copy(from).addScaledVector(d, w); out[`${a} through a panel`] = { cm: 9, at: [...[p.x, p.y, p.z].map((x) => +x.toFixed(2)), of] }; break; }
      }
    }
    return out;
  };

  /** Half the width and depth of the chest of a figure, in its own bones. */
  const chests = new WeakMap();
  const chestOf = (o) => {
    if (chests.has(o.geometry)) return chests.get(o.geometry);
    const { bones, boneInverses } = o.skeleton;
    const b = bones.findIndex((x) => x.name === 'chest');
    const { skinIndex: si, skinWeight: sw, position } = o.geometry.attributes;
    const [xs, zs] = [[], []];
    for (let i = 0; i < si.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === b) w += sw.getComponent(i, k);
      if (w < 0.75) continue;
      p.fromBufferAttribute(position, i).applyMatrix4(boneInverses[b]);
      xs.push(Math.abs(p.x)); zs.push(p.z);
    }
    xs.sort((a, c) => a - c); zs.sort((a, c) => a - c);
    const c = { w: xs[Math.floor(xs.length * 0.85)], front: zs[Math.floor(zs.length * 0.9)], back: zs[Math.floor(zs.length * 0.1)] };
    chests.set(o.geometry, c);
    return c;
  };
  /** Centimetres by which an arm is in the own trunk. */
  window.__inSelf = (actor) => {
    actor.rig.root.updateWorldMatrix(true, true);
    const o = meshOf(actor);
    const c = chestOf(o);
    const s = actor.rig.body.scale.x;
    const out = { cm: 0, at: null };
    const w = (n) => actor.bone(n).getWorldPosition(new V());
    const chain = ['hips', 'spine', 'chest', 'neck'].map(w);
    const q = new V();
    const side = new V();
    const test = (point, name) => {
      let best = null;
      for (let i = 0; i < 3; i++) {
        const d = q.subVectors(chain[i + 1], chain[i]);
        const k = Math.max(0, Math.min(1, p.subVectors(point, chain[i]).dot(d) / d.lengthSq()));
        const foot = chain[i].clone().addScaledVector(d, k);
        const dist = foot.distanceTo(point);
        if (!best || dist < best.dist) best = { dist, foot, i };
      }
      // Above the collar there is the neck, below the belt the lap
      if (best.i === 0 && best.foot.distanceTo(chain[0]) < 0.005) return;
      side.set(1, 0, 0).transformDirection(actor.bone(['spine', 'spine', 'chest'][best.i]).matrixWorld);
      const across = p.subVectors(point, best.foot).dot(side);
      const deep = p.addScaledVector(side, -across).length();
      const ahead = p.dot(q.set(0, 0, 1).transformDirection(actor.bone(['spine', 'spine', 'chest'][best.i]).matrixWorld)) > 0;
      const [a, b] = [c.w * s * 0.92, (ahead ? c.front : -c.back) * s];
      const r = Math.hypot(across / a, deep / b);
      const cm = (1 - r) * Math.min(a, b) * 100;
      if (cm > out.cm) Object.assign(out, { cm: +cm.toFixed(1), at: name });
    };
    for (const h of ['l', 'r']) {
      const [A, E, H] = [w(`arm_${h}`), w(`forearm_${h}`), w(`hand_${h}`)];
      test(A.clone().lerp(E, 0.5), `upper arm ${h}`);
      test(E, `elbow ${h}`);
      for (const k of [0.25, 0.5, 0.75]) test(E.clone().lerp(H, k), `forearm ${h}`);
      test(H, `hand ${h}`);
      test(actor.hand(h), `hand ${h}`);
    }
    return out;
  };

  /** Centimetres from the lower of the two feet to what is under it, and whether the hips are on the seat. */
  window.__stands = (actor) => {
    const { carFrame: f, playerModel: m } = e;
    const l = new V();
    let least = Infinity;
    for (const s of ['l', 'r']) {
      const [a, b] = [actor.bone(`foot_${s}`).getWorldPosition(new V()), actor.bone(`toe_${s}`).getWorldPosition(new V())];
      const sole = Math.min(a.y - 0.1, b.y - 0.022);
      m.chassisGroup.worldToLocal(l.copy(a));
      const inCar = Math.abs(l.x) < f.halfW - 0.05;
      least = Math.min(least, (inCar ? l.y - 0.1 - f.cabin.floor : Math.max(0, sole - e.floorAt(a.x, a.z))) * 100);
    }
    m.chassisGroup.worldToLocal(actor.bone('hips').getWorldPosition(l));
    const sits = Math.abs(l.x) < f.halfW - 0.12 && l.y < f.rearSeat.y + 0.43;
    return { cm: +least.toFixed(1), sits };
  };
}
