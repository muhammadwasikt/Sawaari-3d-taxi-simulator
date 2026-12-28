/**
 * The three-wheeled auto-rickshaw as it runs in Cairo: short and high, a bulging black nose over one small wheel, a
 * painted frame round the windscreen that goes on as a cap over the front of the roof, open sides, and a cloth hood that
 * comes down behind the bench. Drawn from the type, not from one make; no badge. The paint is the colour of frame and
 * cap, everything else is black in every colour.
 */
import * as THREE from 'three';
import { clamp, curve, cut, empty, flip, join, lerp, offset, poly, rim, rrect, shade, smooth, solid, turned } from './mesh.mjs';
import { ball, box, driverOf, rod, wheel } from './parts.mjs';

/** A curved sheet from a function of two numbers between 0 and 1, seen from both sides. */
function sheet(at, nu, nv, thick = 0.012) {
  const m = leaf(at, nu, nv);
  return join(m, flip(offset(m, -thick)), rim(m, thick), rim(m, thick, true));
}
/** The same with one side only, for the distant shape, which is drawn from both sides. */
function leaf(at, nu, nv) {
  const m = empty();
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) m.v.push([...at(i / nu, k / nv), 0, 0, 0, 0, 0]);
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
    const p = i * (nv + 1) + k, q = p + nv + 1;
    m.t.push([p, q, q + 1], [p, q + 1, p + 1]);
  }
  return shade(m);
}
const tube = (points, r, steps = 24, around = 8, tension = 0.5) => solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', tension), steps, r, around));
const both = (make) => join(make(1), make(-1));

/** A leaf with two sides and closed edges. */
const thick = (m, d) => join(m, flip(offset(m, -d)), rim(m, d), rim(m, d, true));
/** Turned so that it looks away from a point inside. */
const outwards = (m, from) => {
  let sum = 0;
  for (const v of m.v) sum += v[3] * (v[0] - from[0]) + v[4] * (v[1] - from[1]) + v[5] * (v[2] - from[2]);
  return sum < 0 ? flip(m) : m;
};
/** Heights of the parts, in metres over the road. */
const SILL = 0.22, FLOOR = 0.3, BLACK = 1.0, BODY = 0.98, HEM = 1.48, TOP = 1.7;
/** Where the painted front ends and the cloth begins. */
const JOIN = 0.42;
/** Half the width of the front seen from ahead, by height. */
const frontHalf = curve([[0.22, 0.45], [0.25, 0.48], [0.38, 0.57], [0.6, 0.6], [1, 0.6], [1.3, 0.58], [1.48, 0.56], [1.58, 0.54], [1.65, 0.5], [1.685, 0.46], [TOP, 0.4]]);
/** How far forward the middle of the front stands: a nearly upright nose, a windscreen that leans back by 20 degrees. */
const frontFace = curve([[0.22, 0.93], [0.3, 0.965], [0.5, 0.995], [0.75, 1.0], [0.95, 0.985], [1.02, 0.972], [1.12, 0.938], [1.35, 0.854], [1.58, 0.77], [1.645, 0.735], [1.685, 0.685], [TOP, 0.6]]);
const rearHalf = curve([[0.22, 0.615], [0.3, 0.628], [0.6, 0.632], [0.94, 0.63], [1.0, 0.622], [1.3, 0.602], [1.48, 0.585], [1.58, 0.55], [1.65, 0.505], [1.685, 0.46], [TOP, 0.4]]);
const rearFace = curve([[0.22, -1.29], [0.32, -1.325], [0.6, -1.34], [0.94, -1.335], [1.0, -1.325], [1.3, -1.275], [1.5, -1.235], [1.6, -1.2], [1.66, -1.14], [1.69, -1.05], [TOP, -0.95]]);
const FULL = 4.2;
const round = (a) => [Math.sin(a) ** (2 / FULL), Math.cos(a) ** (2 / FULL)];

/** The front as one skin: nose, windscreen and the start of the roof. `u` goes round from right to left. */
function frontSkin(y, u, inland = 0) {
  const s = Math.sign(u - 0.5) || 1, k = Math.abs(u * 2 - 1);
  const H = frontHalf(y), F = frontFace(y), deep = Math.min(0.22, F - JOIN - 0.03);
  let x = H, z = JOIN;
  if (k < 0.62) {
    const [a, b] = round((k / 0.62) * Math.PI / 2);
    [x, z] = [H * a, F - deep + deep * b];
  } else {
    const q = (k - 0.62) / 0.38;
    // Low down the front is round, the side panel behind it is straight down to the sill
    x = lerp(H, Math.max(H, y < 0.8 ? 0.604 : 0), smooth(0, 0.7, q));
    z = lerp(F - deep, JOIN, q);
  }
  return [s * x * (1 - inland), y + 0.012 * (1 - (1 - inland) ** 2), z];
}
/** Body and hood behind it, from the end of the painted front round the back. */
function rearSkin(y, u, inland = 0, cloth = null) {
  const s = Math.sign(u - 0.5) || 1, k = Math.abs(u * 2 - 1);
  const F = rearFace(y), H = rearHalf(y), deep = 0.27;
  let x, z;
  if (k < 0.4) {
    const [a, b] = round((k / 0.4) * Math.PI / 2);
    [x, z] = [H * a, F + deep - deep * b];
  } else {
    const q = (k - 0.4) / 0.6;
    z = lerp(F + deep, JOIN, q);
    x = lerp(H, frontHalf(Math.max(y, 0.62)), smooth(-0.5, JOIN, z));
  }
  // The roof falls a little to the back
  const fall = 0.045 * smooth(JOIN, -1.25, z) * smooth(1.3, 1.6, y);
  const p = [s * x * (1 - inland), y - fall + 0.022 * (1 - (1 - inland) ** 2), z];
  return cloth ? cloth(p, k, y, inland) : p;
}
const ROWS_LOW = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => lerp(from, to, i / n));
const INLAND = [0.06, 0.14, 0.25, 0.4, 0.6, 0.8, 1];
/** A leaf of rows: heights first, then steps inwards over the roof. */
function swept(skin, heights, inland, columns) {
  const m = empty();
  const rows = [...heights.map((y) => [y, 0]), ...inland.map((q) => [heights.at(-1), q])];
  for (const [y, q] of rows) for (let i = 0; i <= columns; i++) m.v.push([...skin(y, i / columns, q), 0, 0, 0, 0, 0]);
  const w = columns + 1;
  for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < columns; i++) {
    const p = r * w + i, q = p + w;
    m.t.push([p, q, q + 1], [p, q + 1, p + 1]);
  }
  return shade(m);
}

export function buildRickshaw(c, { put, trim, node, distant }) {
  const R = c.wheelRadius;
  const axle = c.wheelbase / 2;
  const middle = [0, 0.9, -0.1];

  // ---- Openings: one long one on each side, the windscreen, the wheels, windows in the hood ---------------------------
  const waves = (z) => HEM + 0.012 * Math.sin((z + 0.5) * 24) * smooth(JOIN, 0.34, z);
  const door = poly([[0.5, 0.285], [0.5, BLACK - 0.012], [0.622, BLACK + 0.028], [0.672, 1.9], [-0.44, 1.9], [-0.5, BODY], [-0.5, 0.285]], 0.035);
  const opening = (p) => (Math.abs(p.x) > 0.3 && p.y < 1.56 ? Math.max(door(p.z, p.y), p.y - waves(p.z)) : 1);
  const glassAt = (d) => (p) => (p.z > 0.6 ? rrect(0, 1.35, 0.52 - d, 0.23 - d, 0.075)((p.x / (frontHalf(p.y) - 0.066)) * 0.52, p.y) : 1);
  const notch = (p) => (p.z > 0.7 ? rrect(0, 0.2, 0.115, 0.255, 0.09)(p.x, p.y) : 1);
  const arch = (p) => (Math.abs(p.x) > 0.36 ? Math.hypot(p.z + axle, (p.y - 0.1) * 1.12) - 0.218 : 1);
  const panes = (d) => (p) => Math.min(
    p.z < -1.1 ? rrect(0, 1.25, 0.24 - d, 0.105 - d, 0.06)(p.x, p.y) : 1,
    Math.abs(p.x) > 0.45 && p.z > -1.08 ? rrect(-0.82, 1.2, 0.15 - d, 0.1 - d, 0.05)(p.z, p.y) : 1
  );

  // ---- Front ---------------------------------------------------------------------------------------------------------
  const frontRows = [...ROWS_LOW(SILL, 1.48, 42), ...ROWS_LOW(1.5, TOP, 14)];
  let front = outwards(swept(frontSkin, frontRows, INLAND, 132), middle);
  front = cut(front, opening)[1];
  let [yellow, black] = cut(front, (p) => BLACK - p.y);
  const [hole, frame] = cut(yellow, glassAt(0));
  [, black] = cut(black, notch);
  put('body_hull', 'paint_body', thick(frame, 0.012));
  trim('body_hull', 'plastic', thick(black, 0.012));
  const [glass, seal] = cut(hole, glassAt(0.013));
  trim('chassis', 'blackMatte', thick(seal, 0.012));
  const pane = offset(glass, -0.004);
  put('chassis', 'glass_tinted', pane);
  put('windscreen_crack', 'crack', offset(pane, 0.004), (v) => [0.5 + v[0] / 1.04, (v[1] - 1.12) / 0.46]);

  // ---- Body behind the opening, sill, hood ------------------------------------------------------------------------------
  /** Soft folds: between the bows it sags, at the corners it is gathered. */
  const bows = [0.12, -0.24, -0.6];
  const folds = (p, k, y, inland) => {
    if (y < BODY) return p;
    const roof = smooth(1.55, 1.69, y);
    const between = p[2] < bows[0] && p[2] > bows[2] ? Math.sin(((bows[0] - p[2]) / 0.36) * Math.PI) ** 2 : 0;
    const corner = smooth(0.12, 0.26, k) * (1 - smooth(0.36, 0.52, k)) * smooth(BODY, 1.15, y) * (1 - inland);
    const gather = 0.0055 * corner * Math.sin(k * 95 + (y - 1) * 9);
    const len = Math.hypot(p[0], p[2] + 0.9) || 1;
    return [p[0] * (1 + gather / len), p[1] - 0.02 * between * roof * (inland > 0 ? 1 : 0.4), p[2] + (gather * (p[2] + 0.9)) / len];
  };
  const rearRows = [...ROWS_LOW(SILL, BODY, 22), ...ROWS_LOW(1.0, 1.48, 16), ...ROWS_LOW(1.5, TOP, 14)];
  let rear = outwards(swept((y, u, q) => rearSkin(y, u, q, folds), rearRows, INLAND, 168), middle);
  rear = cut(cut(rear, opening)[1], arch)[1];
  const [hood, body] = cut(rear, (p) => BODY - p.y);
  trim('chassis', 'plastic', thick(body, 0.014));
  const [windows, cloth] = cut(hood, panes(0));
  const [clear, welt] = cut(windows, panes(0.014));
  put('chassis', 'canopy', thick(cloth, 0.008));
  trim('chassis', 'blackMatte', thick(offset(welt, 0.003), 0.012));
  put('chassis', 'glass_tinted', clear);
  // Bows under the cloth, hem along its edges
  const overRoof = (z, lift) => {
    // The place on the outline that lies at this z, for every height
    const u = (y) => { const back = rearFace(y) + 0.27; return 0.5 + 0.5 * lerp(0.4, 1, clamp((z - back) / (JOIN - back), 0, 1)); };
    const half = [...ROWS_LOW(1.5, TOP, 10).map((y) => rearSkin(y, u(y))), ...INLAND.slice(0, -1).map((k) => rearSkin(TOP, u(TOP), k))].map(([x, y]) => [x, y + lift, z]);
    return [...half, ...half.slice().reverse().map(([x, y, w]) => [-x, y, w])];
  };
  put('chassis', 'canopy', join(...[JOIN - 0.004, ...bows].map((z) => tube(overRoof(z, 0), 0.008, 70, 6)),
    tube(Array.from({ length: 49 }, (_, i) => { const [x, y, z] = rearSkin(BODY + 0.012, lerp(0.2, 0.8, i / 48)); return [x * 1.004, y, z - 0.002]; }), 0.009, 120, 6),
    both((s) => tube(Array.from({ length: 29 }, (_, i) => { const z = lerp(JOIN, -0.455, i / 28); const y = waves(z); return [s * lerp(rearHalf(y), frontHalf(y), smooth(-0.5, JOIN, z)), y, z]; }), 0.008, 80, 6))
  ));

  // ---- Bumper: two tubes round the rear corners and the back --------------------------------------------------------------
  const railAt = (y, u, out) => { const [x, , z] = rearSkin(0.6, u); const l = Math.hypot(x, (z + 0.9) * 1.2) || 1; return [x + (x / l) * out, y, z + (z < -0.95 ? ((z + 0.9) * 1.2 / l) * out : 0)]; };
  const rails = [0.45, 0.6].map((y) => Array.from({ length: 41 }, (_, i) => railAt(y, lerp(0.262, 0.738, i / 40), 0.04)));
  trim('bumper_rear', 'alloyDark', join(...rails.map((r) => tube(r, 0.0155, 110, 10)), ...[0, 8, 14, 26, 32, 40].map((i) => rod(rails[0][i], rails[1][i], 0.013)), ...rails.map((r) => join(rod(r[4], [r[4][0] * 0.93, r[4][1], r[4][2]], 0.011), rod(r[36], [r[36][0] * 0.93, r[36][1], r[36][2]], 0.011)))));

  // ---- Front wheel in its notch: guard ahead of the nose, fork, springs ---------------------------------------------------
  const guardAt = (u, v) => {
    const a = lerp(2.6, 0.42, u), s = v * 2 - 1, r = 0.252 - 0.035 * Math.abs(s) ** 3;
    return [s * 0.088, 0.272 + Math.sin(a) * r, axle - 0.02 + Math.cos(a) * r];
  };
  trim('chassis', 'plastic', thick(outwards(leaf(guardAt, 26, 12), [0, 0.2, axle]), 0.006));
  trim('chassis', 'steel', both((s) => join(rod([s * 0.082, R, axle], [s * 0.082, 0.45, axle - 0.12], 0.015), rod([s * 0.082, 0.45, axle - 0.12], [0, 0.62, axle - 0.2], 0.018))));
  const coils = [];
  for (let i = 0; i < 8; i++) for (const s of [1, -1]) coils.push(solid(new THREE.TorusGeometry(0.02, 0.005, 5, 12), { at: [s * 0.083, R + 0.04 + i * 0.02, axle - 0.075 - i * 0.009], turn: [Math.PI / 2 + 0.4, 0, 0] }));
  trim('chassis', 'steel', join(...coils));
  trim('chassis', 'underbody', join(box(0.26, 0.24, 0.02, 0.005, { at: [0, 0.35, axle - 0.27] }), ...[1, -1].map((s) => box(0.02, 0.24, 0.22, 0.005, { at: [s * 0.13, 0.35, axle - 0.16] })), box(0.94, 0.1, 1.9, 0.03, { at: [0, 0.23, -0.32] })));
  trim('chassis', 'blackMatte', both((s) => box(0.13, 0.19, 0.012, 0.004, { at: [s * c.track, 0.2, -axle - 0.245], turn: [0.08, 0, 0] })));

  // ---- Floor, posts, rail, mirrors, wiper -------------------------------------------------------------------------------
  trim('chassis', 'blackMatte', join(box(1.17, 0.03, 1.0, 0.008, { at: [0, FLOOR, -0.05] }), box(0.98, 0.03, 0.34, 0.008, { at: [0, FLOOR, 0.6] }), ...[-3, -2, -1, 0, 1, 2, 3].map((i) => box(0.02, 0.008, 0.6, 0.003, { at: [i * 0.14, FLOOR + 0.018, 0.33] }))));
  trim('chassis', 'steel', both((s) => box(0.03, 0.005, 0.94, 0.002, { at: [s * 0.595, 0.287, 0] })));
  trim('chassis', 'blackMatte', join(
    both((s) => join(rod([s * 0.588, 0.28, 0.02], [s * 0.565, 1.49, 0.02], 0.015), rod([s * 0.565, 1.49, 0.6], [s * 0.57, 1.47, -0.5], 0.013), tube([[s * 0.575, 1.13, 0.76], [s * 0.64, 1.18, 0.82], [s * 0.69, 1.3, 0.83]], 0.007, 14, 6))),
    rod([-0.58, 0.93, 0.02], [0.58, 0.93, 0.02], 0.014),
    rod([0.1, 1.105, frontFace(1.1) + 0.012], [-0.2, 1.34, frontFace(1.34) + 0.012], 0.007, 0.005, 6), ball(0.016, { at: [0.1, 1.1, frontFace(1.1) + 0.006] }, 8)
  ));
  trim('chassis', 'steel', both((s) => solid(new THREE.CircleGeometry(0.056, 20), { at: [s * 0.69, 1.36, 0.808], turn: [0, Math.PI, 0] })));
  trim('chassis', 'blackMatte', both((s) => ball(0.064, { at: [s * 0.69, 1.36, 0.832], scale: [1, 1, 0.36] }, 16)));

  // ---- Seats and the panel behind the nose ---------------------------------------------------------------------------------
  const rolls = (width, y, z, height, lean0) => join(...Array.from({ length: Math.round(width / 0.115) }, (_, i, n = Math.round(width / 0.115)) => box(width / n - 0.004, height, 0.09, 0.035, { at: [(i - (n - 1) / 2) * (width / n), y, z], turn: [lean0, 0, 0] })));
  const cushion = (width, y, z, deep) => join(...Array.from({ length: 4 }, (_, i) => box(width, 0.1, deep / 4 - 0.003, 0.03, { at: [0, y, z + (i - 1.5) * (deep / 4)] })));
  trim('chassis', 'seat', join(cushion(0.46, 0.64, c.seats[0] + 0.02, 0.36), rolls(0.46, 0.86, c.seats[0] - 0.19, 0.24, -0.1)));
  trim('chassis', 'red', join(cushion(1.13, 0.64, c.seats[1] + 0.02, 0.42), rolls(1.13, 0.92, c.seats[1] - 0.26, 0.42, -0.16)));
  trim('chassis', 'blackMatte', join(box(0.4, 0.29, 0.32, 0.03, { at: [0, 0.445, c.seats[0]] }), box(1.12, 0.28, 0.4, 0.02, { at: [0, 0.445, c.seats[1]] })));
  trim('chassis', 'cabin', join(box(1.06, 0.05, 0.2, 0.02, { at: [0, 0.99, 0.8] }), box(1.04, 0.62, 0.02, 0.01, { at: [0, 0.68, 0.74] })));

  // ---- Lamps, tail, lid, plate -----------------------------------------------------------------------------------------------
  const bowl = (r, deep) => turned([[r, 0.012], [r * 0.93, 0.004], [r * 0.72, -deep * 0.55], [r * 0.4, -deep * 0.92], [0, -deep]], 28);
  const facing = (m, x, y, z) => ({ v: m.v.map(([a, b, d, na, nb, nd, ...rest]) => [x - d, y + b, z + a, -nd, nb, na, ...rest]), t: m.t });
  for (const [name, s] of [['headlight_l', 1], ['headlight_r', -1]]) {
    const [bx, by, z0] = [s * 0.372, 0.85, 0.995];
    trim('chassis', 'plastic', facing(turned([[0.118, -0.05], [0.108, -0.015], [0.101, 0.012]], 40), bx, by, z0));
    trim('chassis', 'chrome', solid(new THREE.TorusGeometry(0.092, 0.0095, 10, 40), { at: [bx, by, z0 + 0.012] }));
    trim('chassis', 'lampHousing', facing(bowl(0.088, 0.03), bx, by, z0 + 0.012));
    put('chassis', name, ball(0.036, { at: [bx, by, z0 + 0.006], scale: [1, 1, 0.5] }, 16));
    put('chassis', 'lens', solid(new THREE.SphereGeometry(0.088, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), { at: [bx, by, z0 + 0.014], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.3] }));
  }
  const onCorner = (s, y, out) => { const u = 0.5 + s * 0.128, [x, , z] = rearSkin(y, u); return { at: [x + s * out * 0.6, y, z - out * 0.8], turn: [0, s * -0.65, 0] }; };
  for (const [name, s] of [['indicator_l', 1], ['indicator_r', -1]]) put('chassis', name, join(ball(0.026, { at: [s * 0.545, 0.94, 0.925], turn: [0, s * 0.9, 0], scale: [1.25, 0.8, 0.6] }, 12), ball(0.032, { ...onCorner(s, 0.86, 0.012), scale: [1, 0.8, 0.5] }, 12)));
  put('chassis', 'taillight', both((s) => ball(0.04, { ...onCorner(s, 0.78, 0.012), scale: [1, 1.3, 0.5] }, 16)));
  put('chassis', 'brakelight', both((s) => ball(0.034, { ...onCorner(s, 0.695, 0.012), scale: [1, 1, 0.5] }, 14)));
  const [lid] = cut(outwards(swept((y, u) => { const [x, , z] = rearSkin(y, 0.5 + (u - 0.5) * 0.2); return [x, y, z - 0.006]; }, ROWS_LOW(0.62, 0.9, 12), [], 40), middle), (p) => rrect(0, 0.76, 0.33, 0.115, 0.03)(p.x, p.y));
  trim('chassis', 'plastic', thick(lid, 0.01));
  trim('chassis', 'blackMatte', join(...Array.from({ length: 6 }, (_, i) => [1, -1].map((s) => box(0.22, 0.01, 0.012, 0.004, { at: [s * 0.15, 0.69 + i * 0.028, -1.349] }))).flat()));
  node('plate_rear', 'chassis', [0, 0.35, -1.345]).turn = [0, Math.PI, 0];

  // ---- From afar: the same skins with few points --------------------------------------------------------------------------
  const farFront = cut(swept(frontSkin, [SILL, 0.4, 0.7, BLACK, 1.12, 1.35, 1.58, 1.66, TOP], [0.5, 1], 20), opening)[1];
  const [farYellow, farBlack] = cut(farFront, (p) => BLACK - p.y);
  const [farPane, farFrame] = cut(farYellow, glassAt(0));
  distant.paint(farFrame);
  distant.trim('farGlass', farPane);
  distant.trim('plastic', farBlack);
  const farRear = cut(swept((y, u, q) => rearSkin(y, u, q), [SILL, 0.3, 0.6, BODY, 1.25, 1.48, 1.6, TOP], [0.5, 1], 24), opening)[1];
  const [farHood, farBody] = cut(farRear, (p) => BODY - p.y);
  distant.trim('cabin', farHood);
  distant.trim('plastic', farBody);

  // ---- Driver and handlebar -------------------------------------------------------------
  const cab = driverOf(c, 0);
  for (const [colour, mesh] of cab.driver) trim('driver', colour, mesh);
  const [, wy, wz] = cab.wheelAt;
  node('driver').extras = { figure: { hip: [0, c.seatY + 0.17, c.seats[0] - 0.02], hands: [0.25, wy, wz - 0.03], feet: [0.17, FLOOR + 0.05, c.seats[0] + 0.46], lean: 0.05, knees: 0.12 } };
  node('steering_wheel', 'chassis', cab.wheelAt).turn = [0.42, 0, 0];
  trim('steering_wheel', 'cabin', join(rod([-0.27, 0.02, -0.05], [0, 0, 0], 0.014), rod([0.27, 0.02, -0.05], [0, 0, 0], 0.014), rod([0, 0, 0], [0, -0.42, 0.13], 0.022)));

  // Small wheels of pressed steel, seen from both sides
  const parts = wheel(R, c.wheelWidth, 6, false, { size: 0.6, open: true, fine: true }).filter(([name]) => name === 'rubber' || name === 'sidewall');
  const h = c.wheelWidth / 2, rim0 = R * 0.62;
  const dish = turned([[rim0, h * 0.86], [rim0 * 0.94, h * 0.9], [rim0 * 0.84, h * 0.2], [rim0 * 0.5, h * 0.1], [rim0 * 0.4, h * 0.42], [rim0 * 0.2, h * 0.5], [0, h * 0.52]], 36);
  const other = (m) => ({ v: m.v.map(([x, a, b, nx, ny, nz, ...rest]) => [-x, a, b, -nx, ny, nz, ...rest]), t: m.t.map(([a, b, d]) => [a, d, b]) });
  return [...parts, ['steel', join(dish, other(dish))]];
}

export const RICKSHAW = {
  kind: 'auto', rickshaw: true, length: 2.63, width: 1.26, height: 1.7, wheelbase: 2.0, wheelRadius: 0.2, wheelWidth: 0.11, track: 0.555,
  reach: 0.41, seats: [0.18, -0.62], seatY: 0.56, wheelY: 1.02, bonnetY: 0.96, top: [[-1, 0.93], [1, 0.96]],
  door: { front: 0.6, split: -0.13, rear: -0.13 },
  cabin: { base: 0.93, cowl: 0.84, header: 0.72, rearHeader: -1.1, rearBase: -1.3, baseHalf: 0.6, roofHalf: 0.6, roof: [[-1, 1.68], [0, 1.7], [1, 1.66]] },
};
