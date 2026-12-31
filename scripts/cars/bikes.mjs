/** Two and three wheelers with their riders, made of smooth sweeps along the length of the bike. */
import * as THREE from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { both, curve, empty, flip, join, offset, shade, solid, turned } from './mesh.mjs';
import { ball, box, rod, wheel } from './parts.mjs';

/** Closed sweep through [z, y, half width, half height] stations; `n` 2 is an ellipse, more is boxier. */
function sweep(stations, n = 2.4, around = 16, along = 18) {
  const zs = stations.map((s) => s[0]);
  const [y, w, h] = [1, 2, 3].map((k) => curve(stations.map((s) => [s[0], s[k]])));
  const z0 = Math.min(...zs), z1 = Math.max(...zs);
  const out = empty();
  for (let i = 0; i <= along; i++) {
    const t = (1 - Math.cos((i / along) * Math.PI)) / 2;
    const z = z0 + (z1 - z0) * t;
    const end = Math.max(0.02, Math.sqrt(1 - Math.abs(2 * t - 1) ** 5));
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      out.v.push([Math.sign(c) * Math.abs(c) ** (2 / n) * w(z) * end, y(z) + Math.sign(s) * Math.abs(s) ** (2 / n) * h(z) * end, z, 0, 0, 0, 0, 0]);
    }
  }
  const R = around + 1;
  for (let i = 0; i < along; i++) for (let k = 0; k < around; k++) {
    const p = i * R + k, q = p + R;
    out.t.push([p, p + 1, q + 1], [p, q + 1, q]);
  }
  return shade(out);
}

function rider(c, { trim, node }) {
  const { seat, grip, peg, suit } = c;
  const bare = c.helmet === 'hair' || c.pedal;
  const hip = [0, seat[1] + 0.09, seat[2]];
  const chest = [0, hip[1] + 0.42, hip[2] + c.lean];
  // The game puts one of its people here: middle of the hips, palms and heels
  node('figure_rider').extras = { figure: { hip, hands: [grip[0], grip[1], grip[2]], feet: [peg[0], peg[1] - 0.02, peg[2]], lean: c.lean, knees: c.kneeOut > 0.2 ? 0.35 : 0.12, ...(c.pedal ? { crank: c.crank } : {}) } };
  const parts = [
    rod([0, hip[1], hip[2]], [0, chest[1] - 0.12, chest[2] - 0.05], 0.15, 0.165, 12),
    rod([-0.13, chest[1], chest[2]], [0.13, chest[1], chest[2]], 0.085, 0.085, 10),
  ];
  const skin = [];
  for (const s of [1, -1]) {
    const shoulder = [s * 0.19, chest[1], chest[2]];
    const hand = [s * grip[0], grip[1] + 0.02, grip[2] - 0.02];
    const elbow = [s * 0.29, (shoulder[1] + hand[1]) / 2 - 0.06, (shoulder[2] + hand[2]) / 2 - 0.04];
    parts.push(rod(shoulder, elbow, 0.058, 0.047, 10), rod(elbow, hand, 0.046, 0.034, 10));
    skin.push(ball(0.045, { at: hand }, 10));
    const foot = [s * peg[0], peg[1], peg[2]];
    const knee = [s * (peg[0] + 0.03), (hip[1] + foot[1]) / 2 + c.kneeUp, Math.max(hip[2], foot[2]) + c.kneeOut];
    if (!c.pedal) trim('figure_rider', c.trousers, join(rod([s * 0.1, hip[1], hip[2] + 0.02], knee, 0.085, 0.06, 10), rod(knee, foot, 0.058, 0.042, 10)));
    if (!c.pedal) trim('figure_rider', 'blackMatte', box(0.09, 0.08, 0.26, 0.035, { at: [foot[0], foot[1] - 0.03, foot[2] + 0.06] }));
  }
  trim('figure_rider', suit, join(...parts));
  trim('figure_rider', bare ? 'skin' : 'blackMatte', join(...skin));
  const head = [0, chest[1] + 0.27, chest[2] + 0.05];
  if (c.pedal || !bare) node('helmet', 'chassis', head);
  trim('figure_rider', 'skin', rod([0, chest[1] + 0.05, chest[2]], [0, chest[1] + 0.17, chest[2] + 0.03], 0.055));
  if (bare) {
    trim('figure_rider', 'skin', ball(0.105, { at: [0, head[1] - 0.02, head[2]], scale: [0.8, 1.15, 0.95] }, 16));
    trim('figure_rider', 'hair', ball(0.112, { at: [0, head[1] + 0.02, head[2] - 0.022], scale: [0.82, 1.02, 0.95] }, 16));
    if (c.pedal) trim('helmet', c.helmet, solid(new THREE.SphereGeometry(0.128, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.46), { at: [0, head[1] + 0.045, head[2] - 0.005], scale: [0.86, 0.95, 1.18], turn: [0.12, 0, 0] }));
    return;
  }
  trim('helmet', c.helmet, ball(0.14, { at: head, scale: [0.9, 1.02, 1.08] }, 18));
  trim('helmet', 'farGlass', solid(new THREE.SphereGeometry(0.143, 16, 6, Math.PI * 1.5 - 1.15 + Math.PI, 2.3, 1.25, 0.6), { at: head, scale: [0.91, 1.02, 1.09] }));
}

/** Tyre, rim and thin crossed spokes, for a wheel with its axle along X. */
/** A sheet with an inner side of its own, a little behind the outer one. In one place the two would fight for the picture. */
const lined = (m, by = 0.0025) => join(m, flip(offset(m, -by)));

function wireWheel(R, W, count, rimColour = 'chrome') {
  const tyre = wheel(R, W, 5, false, { size: 0.86, open: true }).filter(([name]) => name === 'rubber' || name === 'sidewall');
  const inner = R * 0.8;
  const spokes = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const b = a + (i % 2 ? 0.5 : -0.5);
    const x = (i % 4 < 2 ? 1 : -1) * Math.min(0.035, W * 0.4);
    spokes.push(rod([x, Math.cos(b) * 0.03, Math.sin(b) * 0.03], [0, Math.cos(a) * inner, Math.sin(a) * inner], 0.0022, 0.0022, 4));
  }
  return [
    ...tyre.map(([name, m]) => [name, lined(m)]),
    [rimColour, lined(turned([[R * 0.87, -W * 0.36], [inner, -W * 0.22], [inner * 0.985, 0], [inner, W * 0.22], [R * 0.87, W * 0.36]], 26))],
    ['steel', join(...spokes)],
    ['alloyDark', solid(new THREE.CylinderGeometry(R * 0.13, R * 0.13, Math.min(0.1, W * 1.1), 14).rotateZ(Math.PI / 2))],
  ];
}

const curved = (points, radius, steps = 10) => {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return solid(new THREE.TubeGeometry(path, steps, radius, 8));
};
const arcGuard = (r, z, from, to, width = 0.055, lift = 0.03) => {
  const guard = turned([[r + lift, -width], [r + lift + 0.014, -width * 0.5], [r + lift + 0.014, width * 0.5], [r + lift, width]], 40);
  guard.t = guard.t.filter((t) => t.every((i) => {
    const a = Math.atan2(guard.v[i][1], guard.v[i][2]);
    return a > from && a < to;
  }));
  guard.v.forEach((v) => { v[1] += r; v[2] += z; });
  return lined(guard);
};

/** The light commuter machine: slim tank, long flat bench, square lamp, chrome everywhere. */
function commuter(c, { put, trim }, back = -c.wheelbase / 2) {
  const f = c.wheelbase / 2, r = c.wheelRadius;
  const dz = f - 0.62;
  const at = (p) => [p[0], p[1], p[2] + dz];
  const tank = sweep([[0.0 + dz, 0.8, 0.08, 0.05], [0.12 + dz, 0.83, 0.105, 0.085], [0.3 + dz, 0.85, 0.11, 0.095], [0.46 + dz, 0.83, 0.07, 0.06]], 2.8);
  put('chassis', 'paint_body', tank);
  // Two stripes along the tank and the side cover
  for (const [y, colour] of [[0.835, 'white'], [0.81, 'orange']]) trim('chassis', colour, sweep([[0.03 + dz, y - 0.012, 0.0985, 0.006], [0.16 + dz, y, 0.1095, 0.007], [0.32 + dz, y + 0.012, 0.114, 0.007], [0.42 + dz, y + 0.012, 0.09, 0.005]], 8, 12, 12));
  if (c.cart === undefined) {
    put('chassis', 'paint_body', join(...[1, -1].map((s) => box(0.03, 0.15, 0.26, 0.014, { at: [s * 0.095, 0.62, -0.2 + dz], turn: [0.1, 0, 0] }))));
    trim('chassis', 'blackMatte', sweep([[-0.72 + dz, 0.8, 0.1, 0.035], [-0.6 + dz, 0.805, 0.13, 0.045], [-0.2 + dz, 0.8, 0.13, 0.045], [0.02 + dz, 0.795, 0.09, 0.035]], 4));
    trim('chassis', 'chrome', join(
      curved([[0.11, 0.78, -0.52 + dz], [0.12, 0.82, -0.72 + dz], [0.07, 0.86, -0.86 + dz], [-0.07, 0.86, -0.86 + dz], [-0.12, 0.82, -0.72 + dz], [-0.11, 0.78, -0.52 + dz]], 0.01, 24),
      arcGuard(r, back, 0.35, 2.75), rod([-0.16, 0.3, 0.02 + dz], [-0.17, 0.33, -0.78 + dz], 0.03, 0.038, 14), rod([-0.1, 0.42, 0.24 + dz], [-0.16, 0.29, 0.04 + dz], 0.018, 0.02),
      ...[1, -1].map((s) => rod([s * 0.11, r + 0.02, back], [s * 0.1, 0.72, -0.42 + dz], 0.02, 0.024))
    ));
  }
  trim('chassis', 'chrome', arcGuard(r, f, 0.1, 2.35));
  // Engine lying forward, with its fins
  trim('chassis', 'alloy', join(sweep([[-0.16 + dz, 0.4, 0.1, 0.09], [0.04 + dz, 0.4, 0.12, 0.11], [0.18 + dz, 0.42, 0.08, 0.08]], 3.4), rod([0, 0.45, 0.14 + dz], [0, 0.49, 0.34 + dz], 0.055, 0.06, 12)));
  trim('chassis', 'alloyDark', join(...[0, 1, 2, 3, 4].map((i) => box(0.17, 0.16, 0.008, 0.003, { at: [0, 0.462 + i * 0.008, 0.18 + i * 0.035 + dz], turn: [-0.2, 0, 0] }))));
  trim('chassis', 'blackMatte', join(
    rod([0, 0.74, 0.42 + dz], [0, 0.62, -0.1 + dz], 0.025), rod([0, 0.7, 0.44 + dz], [0, 0.4, 0.24 + dz], 0.022), rod([0, 0.62, -0.1 + dz], [0, 0.36, -0.18 + dz], 0.022),
    ...(c.cart === undefined ? [1, -1].flatMap((s) => [rod([s * 0.07, 0.36, -0.16 + dz], [s * 0.08, r, back], 0.02), rod([s * 0.08, 0.7, -0.05 + dz], [s * 0.09, 0.72, -0.6 + dz], 0.015)]) : []),
    rod([-0.2, 0.33, 0.02 + dz], [0.2, 0.33, 0.02 + dz], 0.016)
  ));
  // Fork with gaiters, square lamp with a chrome rim, indicators on stalks
  trim('chassis', 'chrome', join(...[1, -1].map((s) => rod([s * 0.08, r, f], [s * 0.075, 0.62, f - 0.13], 0.019))));
  trim('chassis', 'rubber', join(...[1, -1].map((s) => rod([s * 0.076, 0.58, f - 0.115], [s * 0.074, 0.82, f - 0.2], 0.028))));
  const [ly, lz] = c.lamp;
  trim('chassis', 'chrome', box(0.17, 0.14, 0.07, 0.02, { at: [0, ly, lz - 0.02] }));
  trim('chassis', 'blackMatte', box(0.16, 0.13, 0.12, 0.03, { at: [0, ly, lz - 0.07] }));
  put('chassis', 'headlight_l', box(0.145, 0.115, 0.02, 0.012, { at: [0, ly, lz + 0.01] }));
  const [ty, tz] = c.tailAt;
  for (const [name, s] of [['indicator_l', 1], ['indicator_r', -1]]) {
    const spots = [[s * 0.17, ly - 0.02, lz - 0.09], ...(c.cart === undefined ? [[s * 0.15, ty + 0.01, tz + 0.04]] : [])];
    trim('chassis', 'blackMatte', join(...spots.map(([x, y, z]) => rod([s * 0.05, y, z], [x, y, z], 0.007, 0.007, 6))));
    put('chassis', name, join(...spots.map((p) => box(0.055, 0.04, 0.045, 0.012, { at: p }))));
  }
  bars(c, trim, f - 0.24);
  if (c.cart === undefined) {
    put('chassis', 'taillight', box(0.13, 0.06, 0.05, 0.015, { at: [0, ty, tz] }));
    put('chassis', 'brakelight', box(0.1, 0.025, 0.055, 0.008, { at: [0, ty, tz - 0.002] }));
    trim('chassis', 'white', box(0.17, 0.11, 0.008, 0.003, { at: [0, ty - 0.12, tz - 0.01], turn: [-0.2, 0, 0] }));
  }
  void at;
}

/** Handlebar, grips and round mirrors on stalks. */
function bars(c, trim, stem, mirrors = true) {
  const [gx, top, gz] = c.grip;
  trim('chassis', c.pedal ? 'blackMatte' : 'chrome', join(rod([-gx, top, gz], [-0.07, top - 0.02, stem], 0.011), rod([gx, top, gz], [0.07, top - 0.02, stem], 0.011), rod([-0.07, top - 0.02, stem], [0.07, top - 0.02, stem], 0.014), rod([0, top - 0.02, stem], [0, top - 0.2, stem + 0.05], 0.024)));
  trim('chassis', 'rubber', join(...[1, -1].map((s) => rod([s * (gx - 0.09), top, gz + 0.02], [s * (gx + 0.01), top, gz - 0.005], 0.017))));
  if (!mirrors) return;
  trim('chassis', 'blackMatte', join(...[1, -1].flatMap((s) => [rod([s * (gx - 0.12), top, gz + 0.04], [s * (gx - 0.04), top + 0.18, gz + 0.06], 0.011, 0.01, 8), ball(0.055, { at: [s * (gx - 0.04), top + 0.2, gz + 0.06], scale: [1, 0.72, 0.3] }, 12)])));
  trim('chassis', 'chrome', join(...[1, -1].map((s) => solid(new THREE.CircleGeometry(0.047, 14), { at: [s * (gx - 0.04), top + 0.2, gz + 0.041], turn: [0, Math.PI, 0], scale: [1, 0.72, 1] }))));
}

/** A bent plate with crisp edges on one side of the bike; `points` are its corners as [z, y]. */
function plate(points, side, x, bulge, thick = 0.014) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const flat = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, steps: 1 });
  // Smaller triangles, so that it can bend
  const m = solid(new TessellateModifier(0.07, 5).modify(flat));
  const zs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const mid = [(Math.min(...zs) + Math.max(...zs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const half = [(Math.max(...zs) - Math.min(...zs)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2];
  m.v.forEach((v) => {
    const [z, y, out, nz, ny, nx] = v;
    v[0] = side * (x + out - thick + bulge * (1 - ((z - mid[0]) / half[0]) ** 2 * 0.7 - ((y - mid[1]) / half[1]) ** 2 * 0.3));
    v[1] = y;
    v[2] = z;
    v[3] = side * nx;
    v[4] = ny;
    v[5] = nz;
  });
  if (side > 0) m.t = m.t.map(([a, b, c]) => [a, c, b]);
  return m;
}

/** Fully faired: a pointed nose with two lamps, a stepped seat and a tail that points up. */
function sport(c, { put, trim }) {
  const f = c.wheelbase / 2, r = c.wheelRadius;
  // The fairing is a set of plates with gaps between them, over a black inner skin
  const both = (points, x, bulge, thick) => join(...[1, -1].map((s) => plate(points, s, x, bulge, thick)));
  put('chassis', 'paint_body', join(
    sweep([[-0.06, 0.8, 0.085, 0.06], [0.08, 0.86, 0.15, 0.11], [0.26, 0.885, 0.155, 0.12], [0.4, 0.84, 0.1, 0.07]], 2.6),
    sweep([[0.4, 0.88, 0.15, 0.09], [0.54, 0.875, 0.165, 0.095], [0.68, 0.835, 0.125, 0.07], [0.8, 0.785, 0.07, 0.04], [0.89, 0.745, 0.02, 0.012]], 2.3),
    both([[0.72, 0.78], [0.46, 0.885], [0.2, 0.8], [0.03, 0.665], [0.13, 0.585], [0.42, 0.655]], 0.168, 0.03),
    both([[0.43, 0.6], [0.36, 0.5], [0.08, 0.43], [-0.2, 0.37], [-0.17, 0.3], [0.1, 0.245], [0.32, 0.31], [0.45, 0.47]], 0.15, 0.035),
    sweep([[-1.0, 1.0, 0.025, 0.012], [-0.82, 0.965, 0.07, 0.03], [-0.52, 0.875, 0.1, 0.045], [-0.3, 0.8, 0.1, 0.045]], 3),
    arcGuard(r, f, 0.55, 2.4, 0.06)
  ));
  trim('chassis', 'blackGloss', join(
    // What shows through the gaps, the vent behind the front wheel, the mask round the lamps and the belly
    ...[1, -1].map((s) => { const m = sweep([[-0.16, 0.42, 0.015, 0.09], [0.05, 0.5, 0.02, 0.18], [0.3, 0.6, 0.02, 0.22], [0.5, 0.72, 0.018, 0.13], [0.62, 0.78, 0.012, 0.06]], 4); m.v.forEach((v) => { v[0] += s * 0.142; }); return m; }),
    both([[0.4, 0.64], [0.12, 0.57], [-0.04, 0.5], [0.05, 0.445], [0.34, 0.515]], 0.162, 0.012, 0.012),
    sweep([[0.6, 0.79, 0.118, 0.05], [0.72, 0.772, 0.098, 0.042], [0.83, 0.75, 0.05, 0.02], [0.875, 0.74, 0.018, 0.008]], 2.6),
    sweep([[-0.96, 0.972, 0.03, 0.014], [-0.78, 0.925, 0.06, 0.022], [-0.5, 0.835, 0.085, 0.03]], 3),
    sweep([[-0.24, 0.25, 0.07, 0.025], [0.1, 0.235, 0.12, 0.04], [0.34, 0.33, 0.09, 0.05]], 3)
  ));
  // A pale line along the upper plate and the tail
  trim('chassis', 'white', join(both([[0.6, 0.79], [0.44, 0.83], [0.2, 0.755], [0.195, 0.745], [0.44, 0.816], [0.6, 0.778]], 0.1875, 0.012, 0.004), ...[1, -1].map((s) => rod([s * 0.094, 0.885, -0.5], [s * 0.062, 0.972, -0.84], 0.004, 0.003, 6))));
  trim('chassis', 'farGlass', sweep([[0.42, 1.0, 0.1, 0.05], [0.54, 0.99, 0.115, 0.075], [0.68, 0.92, 0.09, 0.05]], 2, 14, 8));
  // Rider's seat low, passenger's pad one step up
  trim('chassis', 'blackMatte', join(sweep([[-0.44, 0.85, 0.12, 0.035], [-0.24, 0.835, 0.13, 0.04], [-0.04, 0.85, 0.09, 0.035]], 3), sweep([[-0.8, 0.985, 0.06, 0.022], [-0.62, 0.97, 0.09, 0.03], [-0.48, 0.94, 0.08, 0.025]], 3)));
  trim('chassis', 'gold', join(...[1, -1].map((s) => rod([s * 0.085, r + 0.04, f - 0.02], [s * 0.08, 0.8, f - 0.2], 0.027))));
  trim('chassis', 'steel', join(...[1, -1].map((s) => solid(new THREE.CylinderGeometry(0.15, 0.15, 0.006, 26).rotateZ(Math.PI / 2), { at: [s * 0.07, r, f] }))));
  trim('chassis', 'alloyDark', join(sweep([[-0.24, 0.42, 0.11, 0.12], [0.02, 0.43, 0.14, 0.14], [0.24, 0.44, 0.1, 0.12]], 4), ...[1, -1].map((s) => rod([s * 0.09, 0.42, -0.2], [s * 0.1, r, -f], 0.03, 0.024))));
  trim('chassis', 'steel', join(rod([-0.15, 0.3, 0.02], [-0.18, 0.42, -0.46], 0.03, 0.036), rod([-0.18, 0.42, -0.46], [-0.2, 0.52, -0.82], 0.052, 0.045, 12)));
  for (const [name, s] of [['headlight_l', 1], ['headlight_r', -1]]) put('chassis', name, solid(new THREE.SphereGeometry(0.05, 14, 7), { at: [s * 0.062, 0.778, 0.772], scale: [1.05, 0.34, 0.6], turn: [0.25, s * 0.62, s * 0.38] }));
  put('chassis', 'taillight', box(0.09, 0.02, 0.03, 0.008, { at: [0, 0.985, -0.99] }));
  put('chassis', 'brakelight', box(0.07, 0.02, 0.03, 0.008, { at: [0, 0.962, -0.975] }));
  for (const [name, s] of [['indicator_l', 1], ['indicator_r', -1]]) put('chassis', name, join(box(0.05, 0.018, 0.03, 0.007, { at: [s * 0.12, 0.93, -0.93] }), box(0.02, 0.02, 0.05, 0.007, { at: [s * 0.2, 0.86, 0.56] })));
  trim('chassis', 'white', box(0.17, 0.11, 0.008, 0.003, { at: [0, 0.78, -0.92], turn: [-0.3, 0, 0] }));
  trim('chassis', 'plastic', rod([0, 0.92, -0.86], [0, 0.74, -0.9], 0.02, 0.012, 6));
  // The rear indicators on a stalk under the tail
  trim('chassis', 'blackMatte', rod([-0.12, 0.93, -0.93], [0.12, 0.93, -0.93], 0.009, 0.009, 6));
  bars(c, trim, f - 0.22);
}

/** Passenger cart behind a commuter bike: benches face to face under a flat canopy. */
function cart(c, tools) {
  const { put, trim } = tools;
  commuter(c, tools);
  const r = c.wheelRadius, back = -c.wheelbase / 2;
  const z0 = back - 0.42, z1 = back + 0.86, mid = (z0 + z1) / 2, len = z1 - z0, w = 0.6;
  trim('chassis', 'blackMatte', join(rod([0, 0.42, 0.42], [0, 0.42, z1 - 0.1], 0.03), rod([-c.cart, r, back], [c.cart, r, back], 0.028), ...[1, -1].map((s) => rod([s * 0.3, 0.43, z1], [s * 0.3, 0.43, z0], 0.022))));
  put('chassis', 'paint_body', join(box(w * 2, 0.05, len, 0.012, { at: [0, 0.48, mid] }), ...[1, -1].map((s) => arcGuard(r, back, 0.25, 2.9, 0.08, 0.05)).map((m, i) => { m.v.forEach((v) => { v[0] += (i ? -1 : 1) * c.cart; }); return m; })));
  // Low painted sides with room to step in at the middle
  for (const s of [1, -1]) for (const [a, b] of [[z0, z0 + 0.48], [z1 - 0.48, z1]]) {
    trim('chassis', 'yellow', box(0.035, 0.36, b - a, 0.012, { at: [s * w, 0.68, (a + b) / 2] }));
    put('chassis', 'livery', solid(new THREE.PlaneGeometry(b - a - 0.02, 0.33), { at: [s * (w + 0.0195), 0.68, (a + b) / 2], turn: [0, (s * Math.PI) / 2, 0] }), (v) => [((v[2] - a) / (b - a)) * 0.7, (v[1] - 0.515) / 0.33]);
  }
  for (const [z, turn] of [[z0, Math.PI], [z1, 0]]) {
    trim('chassis', 'yellow', box(w * 2, 0.42, 0.035, 0.012, { at: [0, 0.71, z] }));
    put('chassis', 'livery', solid(new THREE.PlaneGeometry(w * 2 - 0.04, 0.38), { at: [0, 0.71, z + (turn ? -0.0195 : 0.0195)], turn: [0, turn, 0] }), (v) => [(v[0] / (w * 2) + 0.5) * 1.6, (v[1] - 0.52) / 0.38]);
  }
  trim('chassis', 'red', join(...[z0 + 0.2, z1 - 0.2].flatMap((z, i) => [box(w * 1.86, 0.1, 0.34, 0.035, { at: [0, 0.8, z] }), box(w * 1.86, 0.32, 0.07, 0.03, { at: [0, 1.03, z + (i ? 0.17 : -0.17)] })])));
  // Steel round the upper edge of the sheets, strips with bolts at their feet, and a ribbed mat to stand on
  const rail = [];
  for (const s of [1, -1]) for (const [a, b] of [[z0, z0 + 0.48], [z1 - 0.48, z1]]) {
    const inner = a === z0 ? b : a, outer = a === z0 ? a : b;
    rail.push(curved([[s * w, 0.52, inner], [s * w, 0.8, inner], [s * w, 0.872, inner + (outer - inner) * 0.14], [s * w, 0.872, outer]], 0.013, 12));
    trim('chassis', 'steel', box(0.012, 0.03, b - a - 0.04, 0.004, { at: [s * (w + 0.022), 0.512, (a + b) / 2] }));
    trim('chassis', 'reflector', solid(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 14).rotateZ(Math.PI / 2), { at: [s * (w + 0.026), 0.83, outer - Math.sign(outer - inner) * 0.05] }));
  }
  rail.push(rod([-w, 0.922, z0], [w, 0.922, z0], 0.013), rod([-w, 0.922, z1], [w, 0.922, z1], 0.013));
  trim('chassis', 'chrome', join(...rail));
  trim('chassis', 'blackMatte', join(box(w * 1.9, 0.012, len - 0.9, 0.004, { at: [0, 0.511, mid] }), ...Array.from({ length: 9 }, (_, i) => box(0.03, 0.01, len - 0.94, 0.003, { at: [(i - 4) * 0.12, 0.52, mid] }))));
  // Canopy on six posts, with a scalloped edge
  const top = 1.87;
  trim('chassis', 'chrome', join(...[1, -1].flatMap((s) => [z0 + 0.02, mid, z1 - 0.02].map((z) => rod([s * w, z === mid ? 1.55 : 0.85, z], [s * w, top, z], 0.013))), ...[1, -1].map((s) => rod([s * w, 1.55, z0], [s * w, 1.55, z1], 0.01))));
  // Bent over bows, highest in the middle, so that the rain runs off
  const bow = (x) => 0.085 * (1 - (x / (w * 1.07)) ** 2);
  const roof = solid(new THREE.PlaneGeometry(w * 2.14, len + 0.5, 10, 1).rotateX(-Math.PI / 2), { at: [0, top + 0.045, mid + 0.18] });
  roof.v.forEach((v) => { v[1] += bow(v[0]); const n = Math.hypot(1, (0.17 * v[0]) / (w * 1.07) ** 2); v[3] = (0.17 * v[0]) / (w * 1.07) ** 2 / n; v[4] = 1 / n; v[5] = 0; });
  put('chassis', 'canopy', lined(roof, 0.03));
  trim('chassis', 'chrome', join(...[z0 + 0.02, mid, z1 - 0.02, z1 + 0.36].map((z) => curved([[-w, top, z], [-w * 0.5, top + bow(w * 0.5) + 0.004, z], [0, top + bow(0) + 0.004, z], [w * 0.5, top + bow(w * 0.5) + 0.004, z], [w, top, z]], 0.011, 10))));
  // A painted board round the edge, and a fringe of coloured tassels under it
  const [e0, e1] = [z0 - 0.07, z1 + 0.43], ew = w * 1.07, em = (e0 + e1) / 2, el = e1 - e0;
  const band = (width, place, uv) => put('chassis', 'livery', solid(new THREE.PlaneGeometry(width, 0.085), place), uv);
  for (const s of [1, -1]) {
    // In front and behind the board follows the bow
    const end = solid(new THREE.PlaneGeometry(ew * 2, 0.1, 10, 1), { at: [0, top - 0.01, s > 0 ? e1 : e0], turn: [0, s > 0 ? 0 : Math.PI, 0] });
    end.v.forEach((v) => { v[1] += bow(v[0]); });
    trim('chassis', 'yellow', join(box(0.012, 0.1, el, 0.004, { at: [s * ew, top - 0.01, em] }), lined(end, 0.008)));
    band(el, { at: [s * (ew + 0.008), top - 0.01, em], turn: [0, (s * Math.PI) / 2, 0] }, (v) => [((v[2] - e0) / el) * 5, 0.2 + ((v[1] - top + 0.053) / 0.085) * 0.6]);
    const front = solid(new THREE.PlaneGeometry(ew * 2, 0.085, 10, 1), { at: [0, top - 0.01, s > 0 ? e1 + 0.004 : e0 - 0.004], turn: [0, s > 0 ? 0 : Math.PI, 0] });
    front.v.forEach((v) => { v[1] += bow(v[0]); });
    put('chassis', 'livery', front, (v) => [(v[0] / ew) * 1.6 + 2, 0.2 + ((v[1] - bow(v[0]) - top + 0.053) / 0.085) * 0.6]);
  }
  const hang = (x, z) => (z === e0 || z === e1 ? bow(x) : 0);
  const tassels = [[], [], []];
  let turn = 0;
  const tassel = (x, z) => tassels[turn++ % 3].push(rod([x, top - 0.065 + hang(x, z), z], [x, top - 0.125 + hang(x, z), z], 0.007, 0.013, 5));
  for (const s of [1, -1]) for (let z = e0 + 0.02; z < e1; z += 0.05) tassel(s * ew, z);
  for (const z of [e0, e1]) for (let x = -ew + 0.05; x < ew; x += 0.05) tassel(x, z);
  ['red', 'yellow', 'green'].forEach((colour, i) => trim('chassis', colour, join(...tassels[i])));
  for (const [name, s] of [['taillight', 1], ['brakelight', -1]]) put('chassis', name, box(0.1, 0.06, 0.03, 0.01, { at: [s * 0.5, 0.56, z0 - 0.03] }));
  // The game writes the number on it
  trim('chassis', 'plastic', box(0.47, 0.14, 0.01, 0.004, { at: [0, 0.575, z0 - 0.026] }));
  tools.node('plate_rear', 'chassis', [0, 0.575, z0 - 0.034]).turn = [0, Math.PI, 0];
  // Two passengers
  for (const [x, z, face, shirt, trousers] of [[0.24, z1 - 0.2, -1, 'cloth', 'cabin'], [-0.2, z0 + 0.2, 1, 'shirt', 'jeans']]) {
    const figure = `figure_${face > 0 ? 'back' : 'front'}`;
    tools.node(figure).extras = { figure: { hip: [x, 0.95, z], hands: null, feet: null, lean: 0, knees: 0.1, face } };
    trim(figure, shirt, join(rod([x, 0.94, z], [x, 1.2, z - face * 0.05], 0.14, 0.15, 12), ...[1, -1].map((s) => rod([x + s * 0.18, 1.24, z - face * 0.04], [x + s * 0.17, 0.98, z + face * 0.2], 0.05, 0.036))));
    trim(figure, trousers, join(...[1, -1].flatMap((s) => [rod([x + s * 0.09, 0.93, z], [x + s * 0.1, 0.94, z + face * 0.38], 0.075, 0.058), rod([x + s * 0.1, 0.94, z + face * 0.38], [x + s * 0.1, 0.56, z + face * 0.42], 0.055, 0.04)])));
    trim(figure, 'skin', join(ball(0.1, { at: [x, 1.46, z], scale: [0.8, 1.12, 0.94] }, 14), rod([x, 1.28, z - face * 0.03], [x, 1.38, z], 0.05)));
    trim(figure, 'hair', ball(0.108, { at: [x, 1.49, z - face * 0.02], scale: [0.82, 1.0, 0.95] }, 14));
  }
}

/** Mountain bicycle; cranks and legs are parts of their own, so the game can let the rider pedal. */
function bicycle(c, { put, trim, node }) {
  const f = c.wheelbase / 2, r = c.wheelRadius;
  const [bbY, bbZ] = c.crank;
  const seatTop = [0, c.seat[1] - 0.04, c.seat[2]], head = [0, 0.86, f - 0.24], lower = [0, 0.72, f - 0.2];
  put('chassis', 'paint_body', join(rod([0, seatTop[1] - 0.12, seatTop[2] + 0.03], head, 0.017), rod([0, bbY, bbZ], lower, 0.022), rod([0, bbY, bbZ], [0, seatTop[1] - 0.06, seatTop[2]], 0.017), rod(head, lower, 0.024),
    ...[1, -1].flatMap((s) => [rod([s * 0.03, bbY, bbZ], [s * 0.065, r, -f], 0.011), rod([s * 0.02, seatTop[1] - 0.14, seatTop[2] + 0.03], [s * 0.065, r, -f], 0.009)])));
  trim('chassis', 'blackMatte', join(sweep([[seatTop[2] - 0.14, c.seat[1], 0.075, 0.03], [seatTop[2], c.seat[1] + 0.005, 0.05, 0.028], [seatTop[2] + 0.14, c.seat[1], 0.02, 0.02]], 2.4, 12, 8), rod([0, seatTop[1] - 0.1, seatTop[2]], [0, seatTop[1], seatTop[2]], 0.013),
    ...[1, -1].map((s) => rod([s * 0.055, 0.68, f - 0.17], [s * 0.055, r, f], 0.018, 0.014)), rod([-0.06, 0.68, f - 0.17], [0.06, 0.68, f - 0.17], 0.018)));
  trim('chassis', 'steel', join(solid(new THREE.CylinderGeometry(0.085, 0.085, 0.005, 24).rotateZ(Math.PI / 2), { at: [-0.05, bbY, bbZ] }), solid(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16).rotateZ(Math.PI / 2), { at: [-0.05, r, -f] }), rod([-0.05, bbY + 0.083, bbZ], [-0.05, r + 0.044, -f], 0.004, 0.004, 5), rod([-0.05, bbY - 0.083, bbZ], [-0.05, r - 0.044, -f], 0.004, 0.004, 5)));
  // The lamp sits on a bracket at the stem
  put('chassis', 'headlight_l', ball(0.024, { at: [0, c.grip[1] - 0.09, f - 0.155] }, 10));
  trim('chassis', 'blackMatte', box(0.034, 0.034, 0.07, 0.008, { at: [0, c.grip[1] - 0.09, f - 0.2] }));
  put('chassis', 'taillight', box(0.04, 0.035, 0.02, 0.008, { at: [0, c.seat[1] - 0.14, seatTop[2] - 0.07] }));
  bars(c, trim, f - 0.27, false);
  // Everything that turns, each part modelled downwards from its joint
  const part = (name, at, list) => {
    node(name, 'chassis', at).turn = [0, 0, 0];
    for (const [colour, mesh] of list) trim(name, colour, mesh);
  };
  const crank = 0.17;
  part('pedal_crank', [0, bbY, bbZ], [['alloyDark', join(rod([0.09, 0, 0], [0.1, -crank, 0], 0.011), rod([-0.09, 0, 0], [-0.1, crank, 0], 0.011), rod([-0.09, 0, 0], [0.09, 0, 0], 0.014), box(0.09, 0.02, 0.08, 0.006, { at: [0.15, -crank, 0] }), box(0.09, 0.02, 0.08, 0.006, { at: [-0.15, crank, 0] }))]]);
  const [thigh, shin] = c.leg;
  for (const [side, s] of [['l', 1], ['r', -1]]) {
    part(`pedal_thigh_${side}`, [s * 0.1, c.seat[1] + 0.07, c.seat[2] + 0.04], [[c.trousers, rod([0, 0, 0], [s * 0.02, -thigh, 0], 0.08, 0.058, 10)]]);
    part(`pedal_shin_${side}`, [s * 0.12, c.seat[1] + 0.07 - thigh, c.seat[2] + 0.04], [['skin', rod([0, 0, 0], [s * 0.015, -shin + 0.05, 0], 0.052, 0.036, 10)], ['white', box(0.085, 0.075, 0.25, 0.03, { at: [s * 0.015, -shin + 0.02, 0.05] })]]);
  }
}

/** `put` and `trim` add a mesh to a node, as in build-cars.mjs. Returns the wheel meshes. */
/** Car wheels are drawn for one side only; between forks a wheel is seen from both. */
const bothSides = (parts) => parts.map(([name, m]) => {
  const back = { ...m, v: m.v.map(([x, y, z, nx, ny, nz, ...rest]) => [-x, y, z, -nx, ny, nz, ...rest]), t: m.t.map(([a, b, c]) => [a, c, b]) };
  return [name, join(m, back)];
});

/** Builds the bike itself with `tools` and returns the parts of one wheel. */
export function buildBike(c, tools) {
  return bothSides(shapes(c, tools));
}

function shapes(c, tools) {
  const { put, trim } = tools;
  if (c.kind) {
    ({ commuter, sport, cart, bicycle })[c.kind](c, tools);
    rider(c, tools);
    if (c.kind === 'sport') return wheel(c.wheelRadius, c.wheelWidth, 5, false, { size: 0.74 }).map(([name, m]) => [name === 'alloy' ? 'blueRim' : name, m]);
    return wireWheel(c.wheelRadius, c.wheelWidth, c.kind === 'bicycle' ? 32 : 36, c.kind === 'bicycle' ? 'alloyDark' : 'chrome');
  }
  const f = c.wheelbase / 2, r = c.wheelRadius;
  const lamp = (name, mesh) => put('chassis', name, mesh);
  if (!c.scooter) {
    put('chassis', 'paint_body', join(
      sweep([[-0.18, 0.84, 0.1, 0.06], [0.02, 0.88, 0.15, 0.12], [0.24, 0.9, 0.155, 0.13], [0.4, 0.84, 0.1, 0.08]]),
      sweep([[-0.92, 0.88, 0.05, 0.03], [-0.7, 0.85, 0.09, 0.05], [-0.42, 0.79, 0.11, 0.06], [-0.24, 0.76, 0.1, 0.05]]),
      sweep([[0.42, 0.84, 0.1, 0.09], [0.56, 0.88, 0.13, 0.12], [0.7, 0.84, 0.09, 0.08]])
    ));
    trim('chassis', 'blackMatte', sweep([[-0.74, 0.92, 0.09, 0.03], [-0.4, 0.86, 0.12, 0.045], [-0.12, 0.85, 0.1, 0.04]]));
    trim('chassis', 'farGlass', sweep([[0.5, 1.0, 0.1, 0.05], [0.6, 1.02, 0.11, 0.09], [0.68, 0.95, 0.08, 0.05]], 2, 12, 8));
    trim('chassis', 'alloyDark', join(sweep([[-0.24, 0.42, 0.11, 0.12], [0.02, 0.43, 0.15, 0.14], [0.24, 0.44, 0.1, 0.12]], 4), sweep([[-0.06, 0.62, 0.08, 0.1], [0.1, 0.64, 0.1, 0.12], [0.24, 0.62, 0.08, 0.1]], 4)));
    const fins = [];
    for (let i = 0; i < 6; i++) fins.push(box(0.23, 0.01, 0.26, 0.004, { at: [0, 0.54 + i * 0.032, 0.1] }));
    trim('chassis', 'steel', join(...fins));
    trim('chassis', 'plastic', join(rod([0.07, 0.8, 0.42], [0.07, 0.42, -0.2], 0.022), rod([-0.07, 0.8, 0.42], [-0.07, 0.42, -0.2], 0.022), rod([0.08, 0.42, -0.2], [0.09, r, -f], 0.028, 0.022), rod([-0.08, 0.42, -0.2], [-0.09, r, -f], 0.028, 0.022)));
    trim('chassis', 'chrome', join(rod([-0.13, 0.5, 0.2], [-0.15, 0.28, 0.1], 0.02), rod([-0.15, 0.28, 0.1], [-0.16, 0.28, -0.25], 0.022), rod([-0.17, 0.3, -0.25], [-0.18, 0.42, -0.82], 0.038, 0.045)));
    trim('chassis', 'underbody', solid(new THREE.CircleGeometry(0.03, 10), { at: [-0.181, 0.431, -0.868], turn: [0, Math.PI, 0] }));
  } else {
    put('chassis', 'paint_body', join(
      sweep([[-0.86, 0.66, 0.08, 0.07], [-0.66, 0.6, 0.15, 0.15], [-0.36, 0.56, 0.16, 0.16], [-0.12, 0.48, 0.1, 0.1]]),
      sweep([[0.34, 0.6, 0.19, 0.27], [0.42, 0.62, 0.2, 0.3], [0.52, 0.62, 0.11, 0.24]], 2.8),
      sweep([[0.36, 0.98, 0.1, 0.05], [0.46, 0.99, 0.13, 0.08], [0.58, 0.96, 0.09, 0.06]]),
      sweep([[0.38, 0.44, 0.05, 0.03], [0.6, 0.5, 0.075, 0.045], [0.82, 0.42, 0.05, 0.03]])
    ));
    trim('chassis', 'plastic', join(box(0.3, 0.06, 0.62, 0.025, { at: [0, 0.27, 0.1] }), sweep([[-0.6, 0.34, 0.05, 0.05], [-0.3, 0.32, 0.09, 0.08], [0, 0.3, 0.08, 0.05]], 3)));
    trim('chassis', 'blackMatte', sweep([[-0.74, 0.78, 0.1, 0.035], [-0.42, 0.75, 0.15, 0.05], [-0.1, 0.72, 0.11, 0.045]]));
    trim('chassis', 'blackMatte', join(box(0.36, 0.32, 0.36, 0.05, { at: [0, 0.98, -0.8] }), rod([0.08, 0.8, -0.95], [0.08, 0.8, -0.55], 0.014), rod([-0.08, 0.8, -0.95], [-0.08, 0.8, -0.55], 0.014), rod([0, 0.81, -0.75], [0, 0.7, -0.66], 0.03)));
    trim('chassis', 'reflector', box(0.2, 0.03, 0.01, 0.004, { at: [0, 0.89, -0.983] }));
    trim('chassis', 'alloyDark', rod([-0.15, 0.3, -0.35], [-0.16, 0.36, -0.8], 0.045, 0.05));
  }
  // Fork, bars, mirrors
  const top = c.grip[1];
  const stem = c.scooter ? 0.42 : 0.5;
  trim('chassis', 'steel', join(...[1, -1].map((s) => rod([s * 0.075, r, f], [s * 0.07, c.scooter ? 0.5 : 0.84, stem + 0.03], 0.021, 0.024))));
  trim('chassis', 'blackMatte', join(
    rod([-c.grip[0], top, c.grip[2]], [-0.08, top + 0.0, stem], 0.015), rod([c.grip[0], top, c.grip[2]], [0.08, top, stem], 0.015), rod([-0.08, top, stem], [0.08, top, stem], 0.018), rod([0, top, stem], [0, top - 0.18, stem + 0.05], 0.03),
    ...[1, -1].flatMap((s) => [rod([s * (c.grip[0] - 0.12), top, c.grip[2] + 0.04], [s * (c.grip[0] - 0.05), top + 0.18, c.grip[2] + 0.06], 0.011, 0.01, 8), ball(0.058, { at: [s * (c.grip[0] - 0.05), top + 0.2, c.grip[2] + 0.06], scale: [1, 0.68, 0.3] }, 12)])
  ));
  trim('chassis', 'chrome', join(...[1, -1].map((s) => solid(new THREE.CircleGeometry(0.05, 14), { at: [s * (c.grip[0] - 0.05), top + 0.2, c.grip[2] + 0.041], turn: [0, Math.PI, 0], scale: [1, 0.68, 1] }))));
  // Mudguard over the front wheel
  const guard = turned([[r + 0.035, -0.06], [r + 0.05, -0.03], [r + 0.05, 0.03], [r + 0.035, 0.06]], 28);
  guard.t = guard.t.filter((t) => t.every((i) => guard.v[i][1] > r * 0.45));
  guard.v.forEach((v) => { v[1] += r; v[2] += f; });
  put('chassis', 'paint_body', guard);

  // Lamps
  const [ly, lz] = c.lamp;
  lamp('headlight_l', solid(new THREE.SphereGeometry(0.068, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), { at: [0, ly, lz], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.45] }));
  trim('chassis', 'chrome', solid(new THREE.TorusGeometry(0.072, 0.009, 6, 20), { at: [0, ly, lz] }));
  const [ty, tz] = c.tailAt;
  lamp('taillight', box(0.15, 0.022, 0.03, 0.008, { at: [0, ty, tz] }));
  lamp('brakelight', box(0.12, 0.03, 0.03, 0.01, { at: [0, ty - 0.03, tz] }));
  for (const [name, s] of [['indicator_l', 1], ['indicator_r', -1]]) {
    lamp(name, join(ball(0.028, { at: [s * 0.15, ty - 0.03, tz + 0.03], scale: [1.2, 0.8, 0.8] }, 8), ball(0.028, { at: [s * 0.17, ly + 0.02, lz - 0.08], scale: [1.2, 0.8, 0.8] }, 8)));
  }
  trim('chassis', 'white', box(0.17, 0.11, 0.008, 0.003, { at: [0, ty - 0.16, tz + 0.0] }));
  trim('chassis', 'plastic', rod([0, ty - 0.02, tz + 0.06], [0, ty - 0.2, tz + 0.02], 0.02, 0.012, 6));
  rider(c, tools);
  return wheel(r, c.wheelWidth, c.scooter ? 5 : 6, false);
}

export const BIKES = {
  // The common machine; the faired one takes its place now and then
  motorcycle: {
    kind: 'commuter', length: 2.02, width: 0.68, height: 1.05, wheelbase: 1.38, wheelRadius: 0.31, wheelWidth: 0.075,
    seat: [0, 0.8, -0.2], grip: [0.31, 0.99, 0.3], peg: [0.17, 0.35, 0.08], lean: 0.1, kneeUp: 0.13, kneeOut: 0.14,
    lamp: [0.87, 0.6], tailAt: [0.77, -0.84], suit: 'cloth', trousers: 'cabin', helmet: 'red',
  },
  motorcycle_sport: {
    kind: 'sport', length: 2.02, width: 0.68, height: 1.12, wheelbase: 1.38, wheelRadius: 0.31, wheelWidth: 0.13,
    seat: [0, 0.87, -0.3], grip: [0.27, 0.9, 0.36], peg: [0.17, 0.42, -0.26], lean: 0.32, kneeUp: 0.15, kneeOut: 0.36,
    lamp: [0.78, 0.8], tailAt: [0.96, -0.98], suit: 'blackMatte', trousers: 'blackMatte', helmet: 'blackGloss',
  },
  moto_rickshaw: {
    kind: 'cart', cart: 0.6, length: 2.95, width: 1.32, height: 1.91, wheelbase: 2.0, wheelRadius: 0.27, wheelWidth: 0.09,
    seat: [0, 0.82, 0.24], grip: [0.3, 0.98, 0.68], peg: [0.17, 0.35, 0.5], lean: 0.08, kneeUp: 0.13, kneeOut: 0.12,
    lamp: [0.84, 0.92], tailAt: [0.77, -1], suit: 'shirt', trousers: 'cabin', helmet: 'hair',
  },
  bicycle: {
    kind: 'bicycle', pedal: true, length: 1.72, width: 0.6, height: 1.05, wheelbase: 1.08, wheelRadius: 0.33, wheelWidth: 0.05,
    crank: [0.3, -0.06], leg: [0.43, 0.45], seat: [0, 0.93, -0.24], grip: [0.29, 0.99, 0.36], peg: [0.15, 0.3, 0], lean: 0.24, kneeUp: 0, kneeOut: 0,
    suit: 'green', trousers: 'jeans', helmet: 'white',
  },
  scooter: {
    scooter: true, length: 1.82, width: 0.64, height: 1.1, wheelbase: 1.24, wheelRadius: 0.24, wheelWidth: 0.11,
    seat: [0, 0.76, -0.36], grip: [0.3, 1.04, 0.32], peg: [0.12, 0.35, 0.16], lean: 0.08, kneeUp: 0.14, kneeOut: 0.0,
    lamp: [0.97, 0.575], tailAt: [0.68, -0.86], suit: 'shirt', trousers: 'cabin', helmet: 'red',
  },
};
