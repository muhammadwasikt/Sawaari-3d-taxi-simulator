/** Fittings that are not cut from the body: wheels, cabin, mirrors, signs. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { empty, flip, join, rim, shade, solid, turned } from './mesh.mjs';

export const box = (w, h, d, r, place) => solid(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), place);
export const ball = (r, place, detail = 12) => solid(new THREE.SphereGeometry(r, detail, Math.ceil(detail * 0.7)), place);
export const rod = (a, b, r0, r1 = r0, segments = 8) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const g = new THREE.CapsuleGeometry(1, 1, 3, segments);
  const len = A.distanceTo(B);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), up = y > 0;
    const r = up ? r1 : r0;
    p.setXYZ(i, p.getX(i) * r, (up ? len / 2 : -len / 2) + (y - (up ? 0.5 : -0.5)) * r, p.getZ(i) * r);
  }
  g.computeVertexNormals();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  const c = A.add(B).multiplyScalar(0.5);
  g.translate(c.x, c.y, c.z);
  return solid(g);
};

/** One wheel around the X axis with its outer face towards +X. Returns [palette name, mesh] pairs. */
export function wheel(R, W, spokes, heavy, style = {}) {
  const h = W / 2;
  const rim0 = R * (style.size ?? (heavy ? 0.6 : 0.69));
  const S = style.fine ? 32 : 24;
  const tread = [];
  const groove = R * 0.018;
  for (const x of [-0.45, 0.45]) {
    const g = 0.06;
    tread.push([R, (x - g) * h], [R - groove, (x - g * 0.7) * h], [R - groove, (x + g * 0.7) * h], [R, (x + g) * h]);
  }
  const rubber = turned([[R * 0.95, -h * 0.98], [R * 0.985, -h * 0.9], [R, -h * 0.78], ...tread, [R, h * 0.78], [R * 0.985, h * 0.9], [R * 0.95, h * 0.98]], S);
  // Shoulder, a raised line, the belly of the wall, and the lip that keeps the rim off the kerb
  const wall = R - rim0;
  const at = (k) => rim0 + wall * k;
  const side = (s) => turned(style.fine && !heavy
    ? [[R * 0.95, s * h * 0.98], [at(0.78), s * h * 1.02], [at(0.76), s * h * 1.055], [at(0.7), s * h * 1.055], [at(0.68), s * h * 1.025], [at(0.45), s * h * 1.035], [at(0.26), s * h * 1.0], [at(0.24), s * h * 1.04], [at(0.13), s * h * 1.03], [at(0.1), s * h * 0.95], [rim0 * 0.985, s * h * 0.84]]
    : [[R * 0.95, s * h * 0.98], [R * 0.88, s * h * 1.03], [R * 0.79, s * h * 1.0], [rim0 * 1.02, s * h * 0.9], [rim0 * 0.985, s * h * 0.84]], S);
  const lip = turned([[rim0 * 0.985, h * 0.84], [rim0 * 0.985, h * 0.92], [rim0 * 0.94, h * 0.92], [rim0 * 0.9, h * 0.7]], S);
  const barrel = turned([[rim0 * 0.9, h * 0.7], [rim0 * 0.86, -h * 0.4], [rim0 * 0.86, -h * 0.9]], S);
  const back = turned([[rim0 * 0.86, h * (style.fine ? -0.62 : -0.5)], [0, h * (style.fine ? -0.62 : -0.5)]], S);
  const inward = style.fine ? 0.24 : 0;
  const X = (x) => h * (x - inward);
  const disc = turned([[rim0 * 0.74, X(0.02)], [rim0 * 0.74, X(0.1)], [rim0 * 0.36, X(0.1)], [rim0 * 0.34, X(0.24)], [0, X(0.24)]], S);
  const faces = [], behind = [];
  const twin = spokes >= 10;
  for (let i = 0; i < spokes; i++) {
    const a = ((twin ? Math.floor(i / 2) * 2 + 0.5 + (i % 2 ? 0.27 : -0.27) * 2 : i) / spokes) * Math.PI * 2;
    // A spoke is a tapered bar that dishes inwards from rim to hub
    const bar = (wide, back) => {
    // On the finer wheels the hub lies well inside the rim, so that one looks into them
    const steps = style.fine ? [[0.16, 0.2, 0.5], [0.34, 0.32, 0.4], [0.62, 0.6, 0.32], [0.95, 0.88, 0.46]] : [[0.16, 0.44, 0.5], [0.34, 0.58, 0.42], [0.62, 0.74, 0.34], [0.95, 0.86, 0.44]];
    const width = (twin ? 0.075 : 1.05 / (spokes + 1.2)) * rim0 * wide;
    const m = empty();
    for (const [r, x, w] of steps) {
      const half = width * (w / 0.42) * (heavy ? 1.25 : 1);
      for (const [sx, dx, k] of [[-1, -0.13, 1], [-1, 0, 0.72], [1, 0, 0.72], [1, -0.13, 1]]) {
        const u = sx * half * k, v = r * rim0;
        m.v.push([(x + dx - back) * h, Math.cos(a) * v - Math.sin(a) * u, Math.sin(a) * v + Math.cos(a) * u, 0, 0, 0, 0, 0]);
      }
    }
    for (let s = 0; s < steps.length - 1; s++) for (let e = 0; e < 3; e++) {
      const p = s * 4 + e, q = p + 4;
      m.t.push([p, q, q + 1], [p, q + 1, p + 1]);
    }
    return crisp(m);
    };
    faces.push(bar(1, 0));
    if (style.twoTone) behind.push(bar(1.75, 0.07));
  }
  const hub = turned([[rim0 * 0.23, X(0.3)], [rim0 * 0.22, X(0.5)], [rim0 * 0.17, X(0.56)]], 18);
  const cap = turned([[rim0 * 0.17, X(0.56)], [rim0 * 0.1, X(0.6)], [0, X(0.61)]], 18);
  const nuts = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    nuts.push(turned([[0.011, X(0.36)], [0.011, X(0.53)], [0, X(0.54)]], 6, true));
    nuts.at(-1).v.forEach((v) => { v[1] += Math.cos(a) * rim0 * 0.265; v[2] += Math.sin(a) * rim0 * 0.265; });
  }
  // Closed towards the car, where one looks at it under the bumper
  const inner = flip(turned([[rim0 * 0.985, -h * 0.84], [rim0 * 0.9, -h * 0.72], [0, -h * 0.66]], S));
  return [
    ['rubber', rubber], ['sidewall', join(side(1), flip(side(-1)), ...(style.open ? [] : [inner]))], ['alloy', join(lip, hub, ...faces)],
    ['alloyDark', join(barrel, back, ...nuts)], ['steel', disc], ['plastic', cap], ['blackGloss', join(...behind)],
  ];
}

/** Flat shading with split vertices, faces turned away from the wheel's axle plane. */
function crisp(mesh) {
  const out = empty();
  for (const t of mesh.t) {
    const part = shade({ v: t.map((i) => [...mesh.v[i]]), t: [[0, 1, 2]] });
    if (part.v[0][3] < 0) {
      part.t = [[0, 2, 1]];
      part.v.forEach((v) => { v[3] *= -1; v[4] *= -1; v[5] *= -1; });
    }
    const base = out.v.length;
    out.v.push(...part.v);
    out.t.push(part.t[0].map((i) => i + base));
  }
  return out;
}

const seat = (x, y, z, w = 0.5) => join(
  box(w, 0.15, 0.52, 0.06, { at: [x, y, z + 0.04], turn: [-0.12, 0, 0] }),
  box(w, 0.6, 0.15, 0.06, { at: [x, y + 0.32, z - 0.24], turn: [-0.24, 0, 0] })
);
const headrest = (x, y, z) => box(0.25, 0.17, 0.1, 0.045, { at: [x, y + 0.7, z - 0.35], turn: [-0.2, 0, 0] });

/**
 * The seats of the player's own cars, made to measure for the people who sit in them: the cushion as low as heads need
 * it under a low roof, and the upright behind the line of a back that leans a little.
 */
/** `behind`: how far the cushion goes back; in front it is short there, for the toes of the one behind. */
const bodySeat = (x, top, z, w = 0.5, behind = 0.2) => join(
  box(w, 0.09, 0.26 + behind, 0.042, { at: [x, top - 0.045, z + 0.13 - behind / 2] }),
  box(w, 0.58, 0.09, 0.04, { at: [x, top + 0.33, z - 0.306], turn: [-0.17, 0, 0] })
);
const bodyRest = (x, top, z) => box(0.25, 0.17, 0.09, 0.04, { at: [x, top + 0.685, z - 0.375], turn: [-0.14, 0, 0] });
/** Upper side of the cushions. */
export const cushionOf = (c) => {
  if (c.rickshaw || c.kind === 'auto') return c.seatY + 0.075;
  const roof = Math.max(...c.cabin.roof.map((p) => p[1]));
  return Math.max(floorOf(c) + 0.02, Math.min(c.seatY + 0.015, roof - 1.07));
};

/** Height of the cabin floor: low enough for legs, above the pan under the car. */
export const floorOf = (c) => {
  if (c.rickshaw || c.kind === 'auto') return 0.35;
  const low = c.bottom[Math.floor(c.bottom.length / 2)][1];
  return Math.min(c.seatY - 0.1, Math.max(low + 0.075, c.seatY - 0.36));
};

/** Seats, dashboard and a generic driver, simple because they are seen through tinted glass. */
export function interior(c) {
  const out = [];
  const x = c.cabin.baseHalf * 0.43;
  const y = c.seatY;
  const [front, ...rest] = c.seats;
  const length = c.cabin.cowl - c.cabin.rearBase;
  const floor = floorOf(c);
  // What the seats stand on
  const stand = (x0, z0, w) => box(w * 0.86, Math.max(0.03, y - 0.05 - floor), 0.4, 0.02, { at: [x0, (y - 0.05 + floor) / 2, z0 + 0.03] });
  out.push(['cabin', solid(new THREE.BoxGeometry(c.cabin.baseHalf * 1.8, 0.04, length * (c.bus ? 0.95 : 0.78)), { at: [0, floor, (c.cabin.cowl + c.cabin.rearBase) / 2] })]);
  const dashZ = Math.min(c.cabin.cowl - 0.22, front + 0.86);
  const top = cushionOf(c);
  const dashY = c.wheelY - 0.07;
  out.push(['cabin', join(
    box(c.cabin.baseHalf * 1.8, c.hd ? 0.19 : 0.24, 0.42, c.hd ? 0.08 : 0.09, { at: [0, dashY - (c.hd ? 0.025 : 0.05), dashZ] }),
    box(0.34, 0.09, 0.2, 0.04, { at: [x, dashY + 0.08, dashZ - 0.08] }),
    // Between seats made to measure it is level with them: the driver slides over it to the other window
    c.hd ? box(0.22, Math.max(0.03, top - 0.06 - floor), 0.9, 0.02, { at: [0, (Math.max(floor + 0.03, top - 0.06) + floor) / 2, front + 0.3] }) : box(0.22, 0.26, 0.9, 0.05, { at: [0, y - 0.02, front + 0.3] })
  )]);
  out.push(['blackGloss', box(0.26, 0.15, 0.02, 0.008, { at: [0, dashY + 0.12, dashZ - 0.2], turn: [-0.15, 0, 0] })]);
  // Under a seat made to measure there is room for the toes of whoever sits behind
  const foot = (x0, z0, w, at = 0.12) => box(w * 0.86, Math.max(0.03, top - 0.08 - floor), 0.24, 0.02, { at: [x0, (top - 0.08 + floor) / 2, z0 + at] });
  if (c.hd) {
    out.push(['cabin', join(foot(x, front, 0.5), foot(-x, front, 0.5))]);
    out.push(['seat', join(bodySeat(x, top, front, 0.5, 0.11), bodySeat(-x, top, front, 0.5, 0.11), bodyRest(x, top, front), bodyRest(-x, top, front))]);
  } else {
    out.push(['cabin', join(stand(x, front, 0.5), stand(-x, front, 0.5))]);
    out.push(['seat', join(seat(x, y, front), seat(-x, y, front), headrest(x, y, front), headrest(-x, y, front))]);
  }
  for (const z of rest) {
    // A bench: two places with a narrower one between them, parted by seams, belts and their buckles
    const w = c.cabin.baseHalf * 1.55;
    const side = w * 0.385;
    if (c.hd) {
      out.push(['cabin', foot(0, z, w, 0)]);
      out.push(['seat', join(
        bodySeat(-(w - side) / 2, top, z, side), bodySeat((w - side) / 2, top, z, side), bodySeat(0, top - 0.012, z, w - side * 2 + 0.012),
        bodyRest(x, top, z), bodyRest(-x, top, z)
      )]);
      out.push(['blackMatte', join(...[-1, 1].flatMap((s) => [
        box(0.05, 0.045, 0.035, 0.008, { at: [s * (w * 0.115 + 0.03), top + 0.01, z - 0.2] }),
        rod([s * (w / 2 - 0.1), top + 0.54, z - 0.292], [s * (w / 2 - 0.05), top + 0.03, z - 0.2], 0.012, 0.012, 4),
      ]))]);
      continue;
    }
    if (!c.bus) out.push(['cabin', stand(0, z, w)]);
    out.push(['seat', join(
      seat(-(w - side) / 2, y, z, side), seat((w - side) / 2, y, z, side), seat(0, y - 0.012, z, w - side * 2 + 0.012),
      headrest(x, y, z), headrest(-x, y, z)
    )]);
    out.push(['blackMatte', join(...[-1, 1].flatMap((s) => [
      box(0.05, 0.045, 0.035, 0.008, { at: [s * (w * 0.115 + 0.03), y + 0.085, z - 0.13] }),
      rod([s * (w / 2 - 0.1), y + 0.62, z - 0.24], [s * (w / 2 - 0.05), y + 0.1, z - 0.1], 0.012, 0.012, 4),
    ]))]);
  }
  // Rear shelf or load floor closes the view into the boot
  const shelfZ = rest.length ? rest.at(-1) - 0.42 : front - 0.5;
  if (!c.box && !c.ward && !c.module && shelfZ > c.cabin.rearBase + 0.1) {
    const d = shelfZ - c.cabin.rearBase - 0.12;
    out.push(['cabin', solid(new THREE.BoxGeometry(c.cabin.baseHalf * 1.55, 0.03, d), { at: [0, c.cabin.base + 0.03, shelfZ - d / 2] })]);
  }
  return { parts: out, ...driverOf(c, x) };
}

/** The person at the wheel, `x` metres left of the middle. */
export function driverOf(c, x) {
  const y = c.seatY, front = c.seats[0];
  const driver = [];
  const s = [x, y + 0.1, front];
  // As far as arms reach with the elbows bent: 0.5 left every driver's hands 20 cm short of it
  const wheelAt = [x, c.wheelY, front + (c.reach ?? 0.33)];
  const shoulder = y + 0.56;
  driver.push(['shirt', join(
    solid(new THREE.SphereGeometry(1, 14, 10), { at: [x, y + 0.36, front - 0.12], scale: [0.2, 0.32, 0.135], turn: [-0.18, 0, 0] }),
    ...[-1, 1].flatMap((k) => [
      rod([x + k * 0.19, shoulder, front - 0.13], [x + k * 0.24, shoulder - 0.25, front + 0.1], 0.058, 0.046),
      rod([x + k * 0.24, shoulder - 0.25, front + 0.1], [x + k * 0.15, wheelAt[1] - 0.0, wheelAt[2] - 0.06], 0.046, 0.034),
    ])
  )]);
  driver.push(['skin', join(
    ball(0.105, { at: [x, shoulder + 0.22, front - 0.13], scale: [0.78, 1.12, 0.94] }, 14),
    rod([x, shoulder + 0.02, front - 0.15], [x, shoulder + 0.13, front - 0.14], 0.055, 0.05),
    ...[-1, 1].map((k) => ball(0.042, { at: [x + k * 0.155, wheelAt[1] + 0.01, wheelAt[2] - 0.03] }, 8))
  )]);
  driver.push(['hair', ball(0.112, { at: [x, shoulder + 0.255, front - 0.15], scale: [0.8, 1.0, 0.95] }, 14)]);
  driver.push(['cabin', rod([s[0], y + 0.1, front + 0.1], [s[0], y + 0.06, front + 0.5], 0.13, 0.08)]);
  return { driver, wheelAt };
}

/** With its column, which turns with it and ends in the dashboard. */
export function steeringWheel() {
  const m = [solid(new THREE.TorusGeometry(0.18, 0.016, 6, 20)), box(0.12, 0.09, 0.03, 0.012), rod([0, 0, 0.01], [0, 0, 0.36], 0.034, 0.042, 8)];
  for (const a of [0, Math.PI, -Math.PI / 2]) m.push(box(0.12, 0.028, 0.014, 0.005, { at: [Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0], turn: [0, 0, a] }));
  return join(...m);
}

/** Door mirror for the left side, at the front corner of the window. */
export function mirror(at, big, hd = false) {
  if (hd) return mirrorHd(at, Number(hd));
  const k = big ? 1.35 : 1;
  const c = [at[0] + 0.115 * k, at[1] + 0.075 * k, at[2] + 0.02];
  const shellGeo = new THREE.SphereGeometry(1, 16, 12);
  const housing = solid(shellGeo, { at: c, scale: [0.105 * k, 0.075 * k, 0.07], turn: [0, -0.2, 0] });
  // Flat back with the glass in it
  const cutZ = c[2] - 0.022;
  housing.v.forEach((v) => { if (v[2] < cutZ) { v[2] = cutZ; v[3] = 0; v[4] = 0; v[5] = -1; } });
  return {
    paint: housing,
    glass: solid(new THREE.CircleGeometry(1, 18), { at: [c[0], c[1], cutZ - 0.002], turn: [0, Math.PI, 0], scale: [0.086 * k, 0.058 * k, 1] }),
    arm: rod([at[0] - 0.02, at[1] - 0.005, at[2] + 0.01], [c[0] - 0.05, c[1] - 0.04, c[2] + 0.02], 0.024, 0.02),
  };
}

/** A mirror as cars have it: a flat-backed shell that narrows towards the door, on a short foot. */
function mirrorHd(at, k) {
  const c = [at[0] + 0.125 * (0.5 + k / 2), at[1] + 0.085 * k, at[2] + 0.015];
  // On a van it is taller, not wider
  const [w, h, d] = [0.112, 0.074 * k * k, 0.062];
  const pow = (v, p) => Math.sign(v) * Math.abs(v) ** p;
  const body = empty();
  const [U, V] = [36, 18];
  for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) {
    const a = (i / U) * Math.PI * 2, b = (j / V) * Math.PI / 2;
    // A rounded rectangle at the back, rolled over to the front
    const e = 0.55;
    const [x, y] = [pow(Math.cos(a), e) * Math.cos(b) ** 0.62, pow(Math.sin(a), e) * Math.cos(b) ** 0.62];
    const out = (x + 1) / 2;
    const tall = 0.8 + 0.2 * out;
    body.v.push([c[0] + x * w, c[1] + y * h * tall - (1 - out) * 0.008, c[2] - 0.022 + Math.sin(b) * d * (1 - 0.35 * out) - out * 0.012, 0, 0, 0, 0, 0]);
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const p = j * (U + 1) + i, q = p + U + 1;
    body.t.push([p, p + 1, q + 1], [p, q + 1, q]);
  }
  shade(body);
  const back = (k, z) => {
    const m = empty();
    m.v.push([c[0], c[1], c[2] - 0.022 - 0.006 - z, 0, 0, -1, 0, 0]);
    for (let i = 0; i <= U; i++) {
      const v = body.v[i];
      m.v.push([c[0] + (v[0] - c[0]) * k, c[1] + (v[1] - c[1]) * k, v[2] - z, 0, 0, -1, 0, 0]);
    }
    for (let i = 0; i < U; i++) m.t.push([0, i + 2, i + 1]);
    return m;
  };
  return {
    paint: body,
    glass: back(0.88, 0.002),
    arm: join(back(1, 0), rod([at[0] - 0.02, at[1] - 0.01, at[2] + 0.015], [c[0] - 0.05, c[1] - 0.05, c[2] + 0.012], 0.03, 0.022, 14)),
  };
}

export { rim };
