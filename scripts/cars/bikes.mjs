/** Motorcycle and scooter with a helmeted rider, made of smooth sweeps along the length of the bike. */
import * as THREE from 'three';
import { curve, empty, join, shade, solid, turned } from './mesh.mjs';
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

function rider(c, trim) {
  const { seat, grip, peg, suit } = c;
  const hip = [0, seat[1] + 0.09, seat[2]];
  const chest = [0, hip[1] + 0.42, hip[2] + c.lean];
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
    trim('chassis', c.trousers, join(rod([s * 0.1, hip[1], hip[2] + 0.02], knee, 0.085, 0.06, 10), rod(knee, foot, 0.058, 0.042, 10)));
    trim('chassis', 'blackMatte', box(0.09, 0.08, 0.26, 0.035, { at: [foot[0], foot[1] - 0.03, foot[2] + 0.06] }));
  }
  trim('chassis', suit, join(...parts));
  trim('chassis', 'blackMatte', join(...skin));
  const head = [0, chest[1] + 0.27, chest[2] + 0.05];
  trim('chassis', 'skin', rod([0, chest[1] + 0.05, chest[2]], [0, chest[1] + 0.17, chest[2] + 0.03], 0.055));
  trim('chassis', c.helmet, ball(0.14, { at: head, scale: [0.9, 1.02, 1.08] }, 18));
  trim('chassis', 'farGlass', solid(new THREE.SphereGeometry(0.143, 16, 6, Math.PI * 1.5 - 1.15 + Math.PI, 2.3, 1.25, 0.6), { at: head, scale: [0.91, 1.02, 1.09] }));
}

/** `put` and `trim` add a mesh to a node, as in build-cars.mjs. Returns the wheel meshes. */
export function buildBike(c, { put, trim }) {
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
    ...[1, -1].flatMap((s) => [rod([s * (c.grip[0] - 0.12), top, c.grip[2] + 0.04], [s * (c.grip[0] - 0.05), top + 0.17, c.grip[2] + 0.06], 0.007, 0.007, 6), ball(0.058, { at: [s * (c.grip[0] - 0.05), top + 0.2, c.grip[2] + 0.06], scale: [1, 0.68, 0.3] }, 12)])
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
  rider(c, trim);
  return wheel(r, c.wheelWidth, c.scooter ? 5 : 6, false);
}

export const BIKES = {
  motorcycle: {
    length: 2.02, width: 0.68, height: 1.12, wheelbase: 1.38, wheelRadius: 0.31, wheelWidth: 0.12,
    seat: [0, 0.88, -0.36], grip: [0.31, 1.02, 0.36], peg: [0.17, 0.4, -0.2], lean: 0.26, kneeUp: 0.13, kneeOut: 0.32,
    lamp: [0.86, 0.68], tailAt: [0.86, -0.92], suit: 'cabin', trousers: 'blackMatte', helmet: 'white',
  },
  scooter: {
    scooter: true, length: 1.82, width: 0.64, height: 1.1, wheelbase: 1.24, wheelRadius: 0.24, wheelWidth: 0.11,
    seat: [0, 0.76, -0.36], grip: [0.3, 1.04, 0.32], peg: [0.12, 0.35, 0.16], lean: 0.08, kneeUp: 0.14, kneeOut: 0.0,
    lamp: [0.97, 0.575], tailAt: [0.68, -0.86], suit: 'shirt', trousers: 'cabin', helmet: 'red',
  },
};
