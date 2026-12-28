/**
 * The three-wheeled auto-rickshaw as it runs in Cairo: short and high, a bulging black nose over one small wheel, a
 * painted frame round the windscreen that goes on as a cap over the front of the roof, open sides, and a cloth hood that
 * comes down behind the bench. Drawn from the type, not from one make; no badge. The paint is the colour of frame and
 * cap, everything else is black in every colour.
 */
import * as THREE from 'three';
import { clamp, cut, empty, flip, join, lerp, offset, rim, rrect, shade, smooth, solid, turned } from './mesh.mjs';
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
/** Value of a table of [y, value] pairs, straight between them. */
const table = (keys) => (y) => {
  if (y <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (y <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], smooth(keys[i - 1][0], keys[i][0], y) * 0.5 + ((y - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])) * 0.5);
  return keys.at(-1)[1];
};

export function buildRickshaw(c, { put, trim, node, distant }) {
  const R = c.wheelRadius;
  const axle = c.wheelbase / 2;
  const floor = 0.33;
  /** The windscreen leans back only a little. */
  const face = (y) => lerp(0.84, 0.71, (y - 0.96) / 0.66);
  const middle = [0, 1, -0.2];

  // ---- Nose: narrow at the foot, wide at the windscreen, round in plan, and bulging over the wheel ------------------
  const noseHalf = table([[0.33, 0.4], [0.45, 0.475], [0.6, 0.555], [0.75, 0.598], [0.95, 0.606]]);
  const noseFront = table([[0.33, 0.8], [0.47, 0.88], [0.58, 0.955], [0.7, 0.985], [0.82, 0.95], [0.95, 0.862]]);
  const DOOR = 0.63, FULL = 3.1;
  const plan = (a, y) => {
    const e = 2 / FULL;
    return [Math.sign(a) * noseHalf(y) * Math.sin(Math.abs(a)) ** e, DOOR + (noseFront(y) - DOOR) * Math.cos(a) ** e];
  };
  const noseAt = (u, v) => {
    const s = u * 2 - 1, round = 0.8;
    const t = Math.min(1, Math.abs(s) / round), back = Math.max(0, (Math.abs(s) - round) / (1 - round));
    // Over the wheel the lower edge arches up; behind the round part it runs back along the footwell and falls to the step
    const low = lerp(0.475, 0.31, smooth(0.15, 0.75, t));
    const y = lerp(low, lerp(0.955, 0.5, smooth(0, 1, back)), v);
    const [x, z] = plan(Math.sign(s) * t * Math.PI / 2, y);
    return [lerp(x, Math.sign(s) * 0.612, smooth(0, 0.8, back)), y, lerp(z, 0.36, back)];
  };
  const nose = outwards(leaf(noseAt, 60, 22), middle);
  trim('body_hull', 'blackGloss', thick(nose, 0.012));
  distant.trim('blackGloss', leaf(noseAt, 18, 7));
  // A lip round its lower edge, and a slot with bars, no badge
  trim('chassis', 'blackMatte', tube(Array.from({ length: 21 }, (_, i) => noseAt(0.1 + i * 0.04, 0)), 0.013, 60, 8));
  const slot = (dz) => outwards(leaf((u, v) => { const x = (u * 2 - 1) * 0.2, y = lerp(0.645, 0.775, v); const a = Math.asin((Math.abs(x) / noseHalf(y)) ** (FULL / 2)); return [x, y, plan(a, y)[1] + dz]; }, 30, 14), middle);
  const slotShape = (d) => (p) => rrect(0, 0.71, 0.165 - d, 0.045 - d, 0.03)(p.x, p.y);
  const [slotFace] = cut(slot(0.006), slotShape(0));
  const [hollow, slotRing] = cut(slotFace, slotShape(0.009));
  trim('chassis', 'chrome', thick(slotRing, 0.012));
  trim('chassis', 'underbody', offset(hollow, -0.003));
  trim('chassis', 'alloyDark', cut(offset(hollow, 0.003), (p) => Math.abs((((p.y - 0.665) / 0.0225) % 1) - 0.5) * 0.0225 - 0.0045)[0]);

  // ---- Painted frame round the windscreen, and the cap over the front of the roof ------------------------------------
  /** Points round a rectangle with round corners, always as many, so that one can go over into another. */
  const around = (hw, hh, r, cy, n) => {
    const out = [];
    for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
      for (let i = 0; i <= n; i++) { const a = (from + i / n) * Math.PI / 2; out.push([sx * (hw - r) + Math.cos(a) * r, cy + sy * (hh - r) + Math.sin(a) * r]); }
    }
    return out;
  };
  const frameOf = (n) => {
    const outer = around(0.622, 0.372, 0.17, 1.312, n), inner = around(0.535, 0.3, 0.09, 1.315, n);
    // How far from the outer edge to the hole, and how far forward
    const steps = [[1, -0.018], [1, 0.006], [0.86, 0.014], [0.5, 0.016], [0.22, 0.008], [0.06, -0.01], [0, -0.034], [0, -0.09], [0, -0.17]];
    const m = empty(), N = outer.length;
    for (const [k, d] of steps) for (let i = 0; i <= N; i++) {
      const [a, b] = [outer[i % N], inner[i % N]];
      const x = lerp(a[0], b[0], k), y = lerp(a[1], b[1], k);
      m.v.push([x, y, face(y) - 0.035 * (x / 0.6) ** 2 + d, 0, 0, 0, 0, 0]);
    }
    for (let s = 0; s < steps.length - 1; s++) for (let i = 0; i < N; i++) {
      const p = s * (N + 1) + i, q = p + N + 1;
      m.t.push([p, q, q + 1], [p, q + 1, p + 1]);
    }
    return outwards(shade(m), [0, 1.3, 0.2]);
  };
  put('body_hull', 'paint_body', thick(frameOf(12), 0.01));
  distant.paint(frameOf(3));
  const pane = solid(new THREE.PlaneGeometry(1.1, 0.62, 40, 26), { at: [0, 1.315, 0] });
  const lean = (m) => shade({ v: m.v.map((v) => [v[0], v[1], face(v[1]) - 0.035 * (v[0] / 0.6) ** 2, 0, 0, 1, 0, 0]), t: m.t });
  const window = lean(cut(pane, (p) => rrect(0, 1.315, 0.538, 0.303, 0.092)(p.x, p.y))[0]);
  put('chassis', 'glass_tinted', window);
  put('windscreen_crack', 'crack', offset(window, 0.004), (v) => [0.5 + v[0] / 1.07, (v[1] - 1.015) / 0.6]);
  distant.trim('farGlass', lean(solid(new THREE.PlaneGeometry(1.07, 0.6, 4, 1), { at: [0, 1.315, 0] })));
  const seal = around(0.533, 0.298, 0.088, 1.315, 8).map(([x, y]) => [x, y, face(y) - 0.035 * (x / 0.6) ** 2 + 0.004]);
  trim('chassis', 'blackMatte', tube([...seal, seal[0]], 0.009, 120, 6, 0.1));
  // Wiper
  trim('chassis', 'blackMatte', join(rod([0.12, 0.985, face(0.98) + 0.03], [-0.24, 1.2, face(1.2) + 0.022], 0.007, 0.005, 6), ball(0.016, { at: [0.12, 0.985, face(0.98) + 0.025] }, 8)));

  // ---- Hood: cloth over hoops, down behind the bench on three sides ------------------------------------------------
  const EDGE = 1.605, HALF = 0.622, TURN = -0.72;
  const roofLine = (g) => 0.125 * Math.max(0, 1 - g ** 3.2) ** (1 / 2.2);
  /** The outline in plan from the left front round the back to the right front. `t` runs from -1 to 1. */
  const outline = (t, front, back, half) => {
    const s = Math.sign(t) || 1, k = Math.abs(t);
    if (k > 0.55) return [s * half, lerp(TURN, front, (k - 0.55) / 0.45)];
    const a = (k / 0.55) * Math.PI / 2;
    return [s * half * Math.sin(a) ** 0.5, TURN - (TURN - back) * Math.cos(a) ** 0.5];
  };
  const hoops = [0.03, -0.35, -0.72];
  const sag = (z) => (z > hoops[0] || z < hoops[2] ? 0 : Math.sin(((hoops[0] - z) / 0.375) * Math.PI) ** 2);
  const RADII = [0, 0.18, 0.36, 0.52, 0.66, 0.78, 0.87, 0.93, 0.97, 0.99, 1];
  const roofAt = (steps, front, lift = 0) => (u, v) => {
    const [x, z] = outline(u * 2 - 1, front, -1.2, HALF);
    const g = steps[Math.round(v * (steps.length - 1))];
    const zz = lerp(Math.max(z, TURN), z, g);
    return [x * g, EDGE + roofLine(g) - 0.013 * sag(zz) * (1 - g ** 8) + lift, zz];
  };
  put('chassis', 'canopy', thick(outwards(leaf(roofAt(RADII, 0.47), 84, 10), middle), 0.007));
  const FEW = [0, 0.5, 0.8, 0.94, 1];
  distant.trim('cabin', leaf(roofAt(FEW, 0.47), 18, 4));
  // The cap: the same roof in front, rolled down to the frame
  const capAt = () => (u, v) => {
    const s = u * 2 - 1, g = Math.abs(s) ** 0.8;
    const x = Math.min(1, g) * (HALF + 0.005);
    // In front it has the outline of the frame, with its round corners
    const frame = 1.312 + 0.372 - 0.17 + Math.sqrt(Math.max(0, 0.17 ** 2 - Math.max(0, x - 0.622 + 0.17) ** 2));
    const z = lerp(0.4, face(frame) - 0.035 * (x / 0.6) ** 2 - 0.008, v);
    return [Math.sign(s) * (x + 0.002), lerp(EDGE + 0.009 + roofLine(Math.min(1, g)), frame + 0.003, smooth(0, 1, v) ** 1.5), z];
  };
  put('body_hull', 'paint_body', thick(outwards(leaf(capAt(), 48, 14), middle), 0.012));
  distant.paint(leaf(capAt(), 8, 2));

  // Walls of the hood, with a clear window at the back and one on each side
  const wallAt = (low) => (u, v) => {
    const y = lerp(low, EDGE + 0.004, v), k = Math.max(0, (y - 0.93) / (EDGE - 0.93));
    const [x, z] = outline(u * 2 - 1, lerp(-0.565, -0.42, k), lerp(-1.305, -1.2, k ** 1.3), HALF);
    // Drawn in a little between body and hoop
    const waist = 0.008 * Math.sin(Math.PI * clamp(k, 0, 1));
    return [x * (1 - waist), y, z + waist * 0.8];
  };
  const wall = outwards(leaf(wallAt(0.915), 84, 26), middle);
  const windows = (d) => (p) => Math.min(
    p.z < -1.08 ? rrect(0, 1.33, 0.25 - d, 0.115 - d, 0.07)(p.x, p.y) : 1,
    Math.abs(p.x) > 0.5 && p.z > -1.0 ? rrect(-0.72, 1.33, 0.12 - d, 0.13 - d, 0.06)(p.z, p.y) : 1
  );
  const [openings, cloth] = cut(wall, windows(0));
  const [clear, welt] = cut(openings, windows(0.016));
  put('chassis', 'canopy', thick(cloth, 0.007));
  trim('chassis', 'blackMatte', thick(offset(welt, 0.003), 0.012));
  put('chassis', 'glass_tinted', clear);
  distant.trim('cabin', leaf(wallAt(0.915), 14, 1));
  distant.trim('farGlass', join(solid(new THREE.PlaneGeometry(0.46, 0.2), { at: [0, 1.33, -1.262], turn: [0.14, Math.PI, 0] }), both((s) => solid(new THREE.PlaneGeometry(0.22, 0.23), { at: [s * (HALF + 0.003), 1.33, -0.72], turn: [0, s * Math.PI / 2, 0] }))));
  // Seams over the hoops, piping along the open edges and the hem over the body
  const over = (z, r) => tube(Array.from({ length: 25 }, (_, i) => { const s = i / 12 - 1, g = Math.min(1, Math.abs(s) ** 0.8); return [Math.sign(s) * g * HALF, EDGE + roofLine(g) + 0.001, z]; }), r, 60, 6);
  put('chassis', 'canopy', join(...hoops.slice(0, 2).map((z) => over(z, 0.006)),
    both((s) => join(
      tube([wallAt(0.93)(s > 0 ? 1 : 0, 0), wallAt(0.93)(s > 0 ? 1 : 0, 0.5), wallAt(0.93)(s > 0 ? 1 : 0, 1)], 0.009, 16, 6),
      rod([s * HALF, EDGE, 0.46], [s * HALF, EDGE, -0.38], 0.009, 0.009, 6)
    )),
    tube(Array.from({ length: 41 }, (_, i) => { const [x, y, z] = wallAt(0.93)(i / 40, 0); return [x * 1.008, y, z - 0.002]; }), 0.009, 110, 6)
  ));

  // ---- Body behind the opening: closed, round at the corners, arched over the wheels --------------------------------
  const tuck = table([[0.3, 0.05], [0.4, 0.016], [0.52, 0], [0.8, -0.004], [0.9, 0.002], [0.945, 0.012]]);
  const bodyAt = (u, v) => {
    const y = lerp(0.3, 0.945, v), d = tuck(y);
    return ((p) => [p[0], y, p[1]])(outline(u * 2 - 1, lerp(-0.42, -0.58, smooth(0.3, 0.95, y)), -1.325 + d, 0.634 - d));
  };
  const archOf = (r) => (p) => (Math.abs(p.x) > 0.36 && p.z > -1.27 ? Math.hypot(p.z + axle, p.y - R) - r : 1);
  const [, shell] = cut(outwards(leaf(bodyAt, 96, 24), middle), archOf(0.275));
  trim('chassis', 'blackGloss', thick(shell, 0.014));
  distant.trim('blackGloss', cut(leaf(bodyAt, 24, 5), archOf(0.25))[1]);
  const lipOf = (s) => tube(Array.from({ length: 15 }, (_, i) => { const a = lerp(0.36, Math.PI - 0.36, i / 14); const y = R + Math.sin(a) * 0.275, z = -axle + Math.cos(a) * 0.275; const [x] = z > TURN ? [0.634 - tuck(y)] : [(0.634 - tuck(y)) * Math.max(0, 1 - ((TURN - z) / 0.6) ** 4) ** 0.25]; return [s * x, y, z]; }), 0.011, 40, 8);
  trim('chassis', 'blackMatte', both(lipOf));
  trim('chassis', 'underbody', join(box(0.86, 0.3, 0.62, 0.03, { at: [0, 0.45, -axle] }), box(0.95, 0.12, 1.4, 0.03, { at: [0, 0.25, -0.45] })));
  // Two bands of tape in the colours of the car, and half an orange as a sticker: own drawings
  const bandAt = (y0, y1) => (u, v) => { const [x, y, z] = bodyAt(u, (lerp(y0, y1, v) - 0.3) / 0.645); return [x * 1.004, y, z - 0.002]; };
  put('chassis', 'paint_body', thick(outwards(leaf(bandAt(0.85, 0.885), 84, 1), middle), 0.003));
  trim('chassis', 'red', thick(outwards(leaf(bandAt(0.826, 0.84), 84, 1), middle), 0.003));
  distant.paint(leaf((u, v) => { const [x, y, z] = bandAt(0.84, 0.89)(u, v); return [x * 1.01, y, z - 0.006]; }, 18, 1));
  for (const s of [1, -1]) {
    const [cy, cz] = [0.67, -0.68];
    const patch = solid(new THREE.PlaneGeometry(0.2, 0.2, 44, 44), { at: [s * 0.642, cy, cz], turn: [0, s * Math.PI / 2, 0] });
    const far = (p) => Math.hypot(p.y - cy, p.z - cz);
    const [fruit] = cut(patch, (p) => far(p) - 0.082);
    const [flesh, peel] = cut(fruit, (p) => far(p) - 0.07);
    const [pieces, white] = cut(flesh, (p) => { const a = Math.atan2(p.y - cy, p.z - cz); const r = far(p); return Math.max(r - 0.061, 0.0035 - r * Math.abs(Math.sin(((a / (Math.PI / 4)) % 1) * (Math.PI / 4))), 0.0035 - r * Math.abs(Math.sin((1 - Math.abs((a / (Math.PI / 4)) % 1)) * (Math.PI / 4)))); });
    trim('chassis', 'orange', join(peel, pieces));
    trim('chassis', 'white', white);
    trim('chassis', 'green', solid(new THREE.CircleGeometry(0.03, 14), { at: [s * 0.643, cy + 0.1, cz + 0.03], turn: [0, s * Math.PI / 2, 0], scale: [1.3, 0.55, 1] }));
  }

  // Engine lid with slots, lamps, plate and the tube round the back
  const lidFace = outwards(leaf((u, v) => { const x = (u * 2 - 1) * 0.36, y = lerp(0.585, 0.815, v); return [x, y, TURN - (0.605 - tuck(y)) * (1 - (Math.abs(x) / 0.634) ** 4) ** 0.25 - 0.008]; }, 30, 10), middle);
  const [lid] = cut(lidFace, (p) => rrect(0, 0.7, 0.33, 0.105, 0.03)(p.x, p.y));
  trim('chassis', 'blackGloss', thick(lid, 0.012));
  const slats = [];
  for (let i = 0; i < 6; i++) for (const s of [1, -1]) slats.push(box(0.22, 0.009, 0.012, 0.004, { at: [s * 0.15, 0.63 + i * 0.028, -1.334] }));
  trim('chassis', 'alloyDark', join(...slats, box(0.05, 0.02, 0.018, 0.006, { at: [0, 0.785, -1.34] })));
  const corner = (s, y, out) => ({ at: [s * (0.545 + out * 0.6), y, -1.165 - out * 0.8], turn: [0, s * -0.65, 0] });
  trim('chassis', 'blackMatte', both((s) => box(0.1, 0.27, 0.03, 0.03, corner(s, 0.69, 0.006))));
  put('chassis', 'taillight', both((s) => ball(0.04, { ...corner(s, 0.72, 0.022), scale: [1, 1.35, 0.5] }, 16)));
  put('chassis', 'brakelight', both((s) => ball(0.034, { ...corner(s, 0.628, 0.022), scale: [1, 1, 0.5] }, 14)));
  distant.trim('farTaillamp', both((s) => solid(new THREE.PlaneGeometry(0.08, 0.17), { at: [s * 0.56, 0.69, -1.195], turn: [0, Math.PI - s * 0.65, 0] })));
  node('plate_rear', 'chassis', [0, 0.49, -1.342]).turn = [0, Math.PI, 0];
  const railAt = (t) => { const [x, z] = outline(t, -0.42, -1.366, 0.652); return [x, 0.385, z]; };
  trim('bumper_rear', 'alloyDark', join(tube(Array.from({ length: 33 }, (_, i) => railAt(lerp(-0.96, 0.96, i / 32))), 0.0165, 100, 10), both((s) => join(rod([s * 0.3, 0.385, -1.36], [s * 0.3, 0.33, -1.24], 0.013), rod([s * 0.65, 0.385, -0.46], [s * 0.6, 0.36, -0.44], 0.013)))));
  distant.trim('alloyDark', tube(Array.from({ length: 13 }, (_, i) => railAt(lerp(-0.96, 0.96, i / 12))), 0.017, 14, 4));
  trim('chassis', 'alloyDark', join(rod([0.3, 0.24, -0.9], [0.3, 0.24, -1.3], 0.03), rod([-0.5, R, -axle], [0.5, R, -axle], 0.022)));

  // ---- Front wheel: fork, spring and a round guard close above it ----------------------------------------------------
  const guardAt = (u, v) => {
    const a = lerp(2.75, 0.2, u), s = v * 2 - 1;
    const r = R + 0.03, width = lerp(0.085, 0.078, u);
    return [s * width, R + Math.sin(a) * (r - 0.03 * s ** 4), axle + Math.cos(a) * (r - 0.03 * s ** 4)];
  };
  trim('chassis', 'blackGloss', thick(outwards(leaf(guardAt, 26, 10), [0, R, axle]), 0.006));
  distant.trim('blackGloss', leaf(guardAt, 7, 2));
  trim('chassis', 'steel', both((s) => join(rod([s * 0.082, R, axle], [s * 0.082, 0.47, axle - 0.1], 0.015), rod([s * 0.082, 0.47, axle - 0.1], [0, 0.6, 0.79], 0.018))));
  const coils = [];
  for (let i = 0; i < 8; i++) coils.push(solid(new THREE.TorusGeometry(0.025, 0.0055, 5, 12), { at: [0.115, R + 0.05 + i * 0.022, axle - 0.02 - i * 0.008], turn: [Math.PI / 2 + 0.35, 0, 0] }));
  trim('chassis', 'chrome', join(...coils));

  // ---- Floor, step and the low side of the driver's place ------------------------------------------------------------
  trim('chassis', 'blackMatte', join(box(1.16, 0.03, 1.2, 0.008, { at: [0, floor, -0.2] }), box(0.82, 0.03, 0.32, 0.008, { at: [0, floor, 0.54] }), ...[-3, -2, -1, 0, 1, 2, 3].map((i) => box(0.02, 0.008, 0.7, 0.003, { at: [i * 0.14, floor + 0.018, 0.33] }))));
  const sideAt = (s) => (u, v) => {
    const z = lerp(0.42, -0.33, u), y = lerp(0.285, lerp(0.47, 0.375, smooth(0, 0.4, u)), v);
    return [s * (0.614 - 0.02 * (1 - v) ** 2), y, z];
  };
  trim('chassis', 'blackGloss', both((s) => thick(outwards(leaf(sideAt(s), 16, 5), middle), 0.02)));
  distant.trim('blackGloss', both((s) => leaf(sideAt(s), 3, 1)));
  trim('chassis', 'steel', both((s) => box(0.045, 0.006, 0.62, 0.002, { at: [s * 0.585, 0.378, -0.02] })));
  distant.trim('blackMatte', solid(new THREE.PlaneGeometry(1.16, 1.6), { at: [0, floor + 0.01, -0.1], turn: [-Math.PI / 2, 0, 0] }));

  // ---- Hoops, posts, rail, mirrors --------------------------------------------------------------------------------
  trim('chassis', 'blackMatte', join(
    both((s) => join(
      rod([s * 0.596, 0.9, 0.67], [s * 0.594, EDGE, 0.56], 0.016),
      rod([s * 0.604, 0.9, -0.57], [s * 0.604, EDGE + 0.01, -0.41], 0.015),
      rod([s * 0.6, EDGE - 0.004, 0.62], [s * 0.6, EDGE - 0.004, -0.75], 0.014),
      tube([[s * 0.61, 1.12, 0.71], [s * 0.68, 1.18, 0.79], [s * 0.735, 1.31, 0.82]], 0.007, 14, 6)
    )),
    ...[0.03, -0.35].map((z) => rod([-0.6, EDGE + 0.02, z], [0.6, EDGE + 0.02, z], 0.012)),
    rod([-0.58, 0.93, -0.02], [0.58, 0.93, -0.02], 0.015), rod([-0.58, 0.68, -0.02], [0.58, 0.68, -0.02], 0.011), both((s) => rod([s * 0.58, floor, -0.02], [s * 0.58, 0.93, -0.02], 0.013))
  ));
  const glassOf = (s) => solid(new THREE.CircleGeometry(0.058, 18), { at: [s * 0.735, 1.375, 0.798], turn: [0, Math.PI, 0] });
  trim('chassis', 'steel', join(glassOf(1), glassOf(-1)));
  const cup = both((s) => ball(0.066, { at: [s * 0.735, 1.375, 0.822], scale: [1, 1, 0.36] }, 14));
  trim('chassis', 'blackMatte', cup);
  distant.trim('blackMatte', both((s) => join(solid(new THREE.CircleGeometry(0.066, 6), { at: [s * 0.735, 1.375, 0.82] }), solid(new THREE.BoxGeometry(0.03, EDGE - 0.93, 0.03), { at: [s * 0.604, 1.27, -0.49], turn: [0.21, 0, 0] }))));

  // ---- Seats, panel, tassel ----------------------------------------------------------------------------------------
  const rolls = (width, y, z, height, lean0) => join(...Array.from({ length: Math.round(width / 0.115) }, (_, i, n = Math.round(width / 0.115)) => box(width / n - 0.004, height, 0.09, 0.035, { at: [(i - (n - 1) / 2) * (width / n), y, z], turn: [lean0, 0, 0] })));
  const cushion = (width, y, z, deep) => join(...Array.from({ length: 4 }, (_, i) => box(width, 0.1, deep / 4 - 0.003, 0.03, { at: [0, y, z + (i - 1.5) * (deep / 4)] })));
  trim('chassis', 'seat', join(cushion(0.46, 0.64, c.seats[0] + 0.02, 0.36), rolls(0.46, 0.86, c.seats[0] - 0.19, 0.24, -0.1)));
  trim('chassis', 'red', join(cushion(1.13, 0.64, c.seats[1] + 0.02, 0.42), rolls(1.13, 0.92, c.seats[1] - 0.26, 0.42, -0.16)));
  trim('chassis', 'blackMatte', join(box(0.4, 0.26, 0.32, 0.03, { at: [0, 0.46, c.seats[0]] }), box(1.12, 0.25, 0.4, 0.02, { at: [0, 0.46, c.seats[1]] })));
  distant.trim('red', join(solid(new THREE.BoxGeometry(1.13, 0.12, 0.44), { at: [0, 0.64, c.seats[1] + 0.02] }), solid(new THREE.BoxGeometry(1.13, 0.44, 0.09), { at: [0, 0.92, c.seats[1] - 0.26], turn: [-0.16, 0, 0] })));
  distant.trim('blackMatte', join(solid(new THREE.BoxGeometry(0.42, 0.36, 0.36), { at: [0, 0.51, c.seats[0]] }), solid(new THREE.BoxGeometry(0.44, 0.24, 0.07), { at: [0, 0.86, c.seats[0] - 0.19] }), solid(new THREE.BoxGeometry(1.1, 0.25, 0.4), { at: [0, 0.46, c.seats[1]] })));
  trim('chassis', 'cabin', join(box(1.04, 0.05, 0.17, 0.02, { at: [0, 0.93, 0.72] }), box(0.95, 0.3, 0.03, 0.01, { at: [0, 0.8, 0.74] })));
  const [tx, tz] = [-0.47, 0.64];
  trim('chassis', 'gold', join(rod([tx, 1.6, tz], [tx, 1.5, tz], 0.004), ball(0.016, { at: [tx, 1.495, tz] }, 10), ball(0.011, { at: [tx, 1.53, tz] }, 8)));
  trim('chassis', 'red', solid(new THREE.ConeGeometry(0.02, 0.075, 12, 1), { at: [tx, 1.45, tz] }));

  // ---- Lamps: a housing one looks into, with bowl, bulb and pane -----------------------------------------------------
  const bowl = (r, deep) => turned([[r, 0.012], [r * 0.93, 0.004], [r * 0.72, -deep * 0.55], [r * 0.4, -deep * 0.92], [0, -deep]], 28);
  const facing = (m, x, y, z) => ({ v: m.v.map(([a, b, d, na, nb, nd, ...rest]) => [x - d, y + b, z + a, -nd, nb, na, ...rest]), t: m.t });
  for (const [name, s] of [['headlight_l', 1], ['headlight_r', -1]]) {
    const [bx, by, z0] = [s * 0.35, 0.745, 0.955];
    // The nose swells out towards the lamp
    trim('chassis', 'blackGloss', facing(turned([[0.16, -0.12], [0.128, -0.062], [0.108, -0.03], [0.099, -0.004], [0.094, 0.016]], 36), bx, by, z0));
    trim('chassis', 'chrome', solid(new THREE.TorusGeometry(0.088, 0.0115, 10, 36), { at: [bx, by, z0 + 0.012] }));
    // Darker than the ring: without mirrors both would be plain white
    trim('chassis', 'lampHousing', facing(bowl(0.083, 0.016), bx, by, z0 + 0.012));
    put('chassis', name, ball(0.036, { at: [bx, by, z0 + 0.016], scale: [1, 1, 0.5] }, 16));
    put('chassis', 'lens', solid(new THREE.SphereGeometry(0.083, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), { at: [bx, by, z0 + 0.014], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.32] }));
    distant.trim('farHeadlamp', solid(new THREE.CircleGeometry(0.088, 10), { at: [bx, by, z0 + 0.02] }));
  }
  for (const [name, s] of [['indicator_l', 1], ['indicator_r', -1]]) put('chassis', name, join(
    ball(0.029, { at: [s * 0.505, 0.865, 0.842], turn: [0, s * 0.8, 0], scale: [1.25, 0.8, 0.6] }, 12),
    ball(0.032, { ...corner(s, 0.795, 0.02), scale: [1, 0.8, 0.5] }, 12)
  ));

  // ---- Driver and handlebar -------------------------------------------------------------
  const cab = driverOf(c, 0);
  for (const [colour, mesh] of cab.driver) trim('driver', colour, mesh);
  const [, wy, wz] = cab.wheelAt;
  node('driver').extras = { figure: { hip: [0, c.seatY + 0.17, c.seats[0] - 0.02], hands: [0.25, wy, wz - 0.03], feet: [0.17, floor + 0.05, c.seats[0] + 0.46], lean: 0.05, knees: 0.12 } };
  node('steering_wheel', 'chassis', cab.wheelAt).turn = [0.42, 0, 0];
  trim('steering_wheel', 'cabin', join(rod([-0.27, 0.02, -0.05], [0, 0, 0], 0.014), rod([0.27, 0.02, -0.05], [0, 0, 0], 0.014), rod([0, 0, 0], [0, -0.42, 0.13], 0.022)));

  // Small lit sign on the cap
  const y = EDGE + 0.118, z = 0.5;
  node('taxi_sign_group', 'chassis', [0, 0, 0]);
  const lit = box(0.34, 0.095, 0.11, 0.024, { at: [0, y + 0.062, z] });
  put('taxi_sign_group', 'taxi_sign', lit, (v) => [v[5] >= 0 ? (v[0] + 0.17) / 0.34 : (0.17 - v[0]) / 0.34, (v[1] - y - 0.0145) / 0.095]);
  trim('taxi_sign_group', 'blackMatte', box(0.38, 0.024, 0.14, 0.01, { at: [0, y + 0.006, z] }));

  // Small wheels with a chrome cap, seen from both sides
  const parts = wheel(R, c.wheelWidth, 6, false, { size: 0.6, open: true, fine: true }).filter(([name]) => name === 'rubber' || name === 'sidewall');
  const h = c.wheelWidth / 2, rim0 = R * 0.62;
  const dish = turned([[rim0, h * 0.86], [rim0 * 0.94, h * 0.9], [rim0 * 0.84, h * 0.12], [rim0 * 0.5, h * 0.02], [rim0 * 0.46, h * 0.4]], 36);
  const cap = turned([[rim0 * 0.46, h * 0.4], [rim0 * 0.4, h * 0.62], [rim0 * 0.2, h * 0.74], [0, h * 0.76]], 24);
  const other = (m) => ({ v: m.v.map(([x, a, b, nx, ny, nz, ...rest]) => [-x, a, b, -nx, ny, nz, ...rest]), t: m.t.map(([a, b, d]) => [a, d, b]) });
  return [...parts, ['alloy', join(dish, other(dish))], ['chrome', join(cap, other(cap))]];
}

export const RICKSHAW = {
  kind: 'auto', rickshaw: true, length: 2.7, width: 1.3, height: 1.75, wheelbase: 1.9, wheelRadius: 0.2, wheelWidth: 0.1, track: 0.54,
  reach: 0.41, seats: [0.18, -0.62], seatY: 0.56, wheelY: 1.02, bonnetY: 0.96, top: [[-1, 0.93], [1, 0.96]],
  door: { front: 0.6, split: -0.13, rear: -0.13 },
  cabin: { base: 0.93, cowl: 0.84, header: 0.72, rearHeader: -1.1, rearBase: -1.3, baseHalf: 0.6, roofHalf: 0.6, roof: [[-1, 1.68], [0, 1.7], [1, 1.66]] },
};
