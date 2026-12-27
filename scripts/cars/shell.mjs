/** The two smooth surfaces every car is cut from: the lower body and the greenhouse. */
import { clamp, curve, empty, lerp, shade, smooth } from './mesh.mjs';

/** Half plan outline as evenly spaced unit points {x, z, s}, from the front centre to the rear centre. */
function outline(halfWidth, halfLength, nFront, nRear, step) {
  const fine = [];
  const N = 4000;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI;
    const front = a <= Math.PI / 2;
    const n = front ? nFront : nRear;
    const x = Math.pow(Math.abs(Math.sin(a)), 2 / n);
    const z = Math.pow(Math.abs(Math.cos(a)), 2 / n) * (front ? 1 : -1);
    fine.push([x, z]);
  }
  const len = [0];
  for (let i = 1; i <= N; i++) {
    len.push(len[i - 1] + Math.hypot((fine[i][0] - fine[i - 1][0]) * halfWidth, (fine[i][1] - fine[i - 1][1]) * halfLength));
  }
  const total = len[N];
  const count = Math.round(total / step);
  const points = [];
  for (let k = 0, i = 0; k <= count; k++) {
    const want = (k / count) * total;
    while (i < N - 1 && len[i + 1] < want) i++;
    const t = clamp((want - len[i]) / (len[i + 1] - len[i] || 1), 0, 1);
    points.push({ x: lerp(fine[i][0], fine[i + 1][0], t), z: lerp(fine[i][1], fine[i + 1][1], t), s: want });
  }
  points[0].x = 0;
  points[count].x = 0;
  /** Distance along the outline at which it turns the corner. */
  const corner = (from, to) => {
    let best = 0, score = Infinity;
    for (let i = from; i < to; i++) {
      const dx = Math.abs(points[i + 1].x - points[i].x) * halfWidth, dz = Math.abs(points[i + 1].z - points[i].z) * halfLength;
      if (Math.abs(dx - dz) < score) [score, best] = [Math.abs(dx - dz), points[i].s];
    }
    return best;
  };
  const middle = points.findIndex((p) => p.z < 0);
  return { points, total, frontCorner: corner(0, middle - 1), rearCorner: total - corner(middle, count) };
}

/** Quarter-circle rounding: how far a wall has moved in, `d` below its top edge. */
const roundEdge = (d, r) => (d >= r ? 0 : r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))));

/**
 * Sweeps wall and top over the outline. `at(p, h)` gives the position for h 0..1 up the
 * wall and 1..2 from the edge to the centre line. s is signed (left is positive).
 */
function sweep(plan, rows, at) {
  const cols = [];
  for (let i = plan.points.length - 1; i >= 0; i--) cols.push([plan.points[i], -1]);
  for (let i = 1; i < plan.points.length; i++) cols.push([plan.points[i], 1]);
  const mesh = empty();
  for (const [p, side] of cols) for (const h of rows) {
    const [x, y, z] = at(p, h);
    mesh.v.push([x * side, y, z, 0, 0, 0, p.s * side, h]);
  }
  const R = rows.length;
  for (let c = 0; c < cols.length - 1; c++) for (let r = 0; r < R - 1; r++) {
    const a = c * R + r, b = a + R;
    const area = (i, j, k) => {
      const [A, B, C] = [mesh.v[i], mesh.v[j], mesh.v[k]];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    };
    if (area(a, b, b + 1) > 1e-8) mesh.t.push([a, b, b + 1]);
    if (area(a, b + 1, a + 1) > 1e-8) mesh.t.push([a, b + 1, a + 1]);
  }
  return shade(mesh);
}

export function createBody(c, step = 0.042) {
  const b = c.length / 2;
  const half = c.width / 2;
  const plan = outline(half, b, c.planFront, c.planRear, step);
  const top = curve(c.top);
  const bottom = curve(c.bottom);
  const side = curve(c.side);
  const front = curve(c.front);
  const rear = curve(c.rear);
  const crown = curve(c.crown);
  const taper = curve(c.taper);
  const zAxle = c.wheelbase / 2;
  const flare = (z, y) => {
    const d = Math.min(Math.hypot(z - zAxle, y - c.wheelRadius), Math.hypot(z + zAxle, y - c.wheelRadius)) - c.archRadius;
    return c.flare * Math.exp(-((Math.max(0, d) / c.flareWidth) ** 2));
  };
  const wall = (p, y) => {
    const zn = p.z;
    const yt = top(zn), yb = bottom(zn);
    const v = clamp((y - yb) / (yt - yb), 0, 1);
    const e = roundEdge(yt - y, c.edge);
    const ends = zn > 0 ? front(y / c.height) : rear(y / c.height);
    const z = zn * (b - ends - e);
    const flank = smooth(0.8, 0.97, p.x);
    let hollow = side(v);
    if (c.hd) {
      // Towards the wheels the hollow of the doors runs out, so that the lip of the arch is one clean curve
      const d = Math.min(Math.hypot(z - zAxle, y - c.wheelRadius), Math.hypot(z + zAxle, y - c.wheelRadius)) - c.archRadius;
      hollow = lerp(Math.min(hollow, 0.012), hollow, smooth(0.02, 0.26, d));
    }
    const x = p.x * (half * taper(zn) - hollow - e + flare(z, y) * flank);
    return [x, y, z];
  };
  const at = (p, h) => {
    const yt = top(p.z), yb = bottom(p.z);
    if (h <= 1) return wall(p, yb + (yt - yb) * h);
    const E = wall(p, yt);
    const q = h - 1;
    const inland = smooth(0, 0.4, b - Math.abs(E[2]));
    const across = 1 - (1 - q) ** 2;
    const crease = c.crease * Math.exp(-((((1 - q) * p.x - 0.62) / 0.09) ** 2)) * smooth(0, 0.5, E[2] - c.cowl) * inland;
    return [E[0] * (1 - q), yt + crown(p.z) * across * inland + crease, E[2]];
  };
  const rows = c.hd ? [0, 0.03, 0.06, 0.1, 0.14, 0.17, 0.2, 0.235, 0.27, 0.32, 0.37, 0.42, 0.47, 0.52, 0.56, 0.6, 0.64, 0.68, 0.7, 0.72, 0.735, 0.75, 0.765, 0.785, 0.81, 0.84, 0.88, 0.915, 0.94, 0.96, 0.975, 0.988, 0.996, 1, 1.03, 1.06, 1.1, 1.14, 1.18, 1.22, 1.26, 1.3, 1.34, 1.38, 1.42, 1.5, 1.6, 1.7, 1.8, 1.9, 2] : [0, 0.05, 0.1, 0.16, 0.22, 0.28, 0.34, 0.4, 0.46, 0.52, 0.58, 0.63, 0.68, 0.72, 0.76, 0.8, 0.84, 0.88, 0.915, 0.94, 0.96, 0.975, 0.988, 0.996, 1, 1.03, 1.06, 1.1, 1.16, 1.24, 1.32, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2];
  const mesh = sweep(plan, rows, at);
  const nearest = (z) => {
    let best = plan.points[0], d = Infinity;
    for (const p of plan.points) {
      const e = Math.abs(p.z * b - z);
      if (e < d && p.x > 0.7) [d, best] = [e, p];
    }
    return best;
  };
  return {
    plan,
    mesh,
    /** Height of the lower edge of the body at z. */
    low: (z) => bottom(clamp(z / b, -1, 1)),
    /** Point on the left flank at a given z and y. */
    flank: (z, y) => wall(nearest(z), y),
    /** Point on the nose (or tail) at a distance s from the centre line. */
    end: (s, y, isFront) => {
      const want = isFront ? s : plan.total - s;
      let best = plan.points[0];
      for (const p of plan.points) if (Math.abs(p.s - want) < Math.abs(best.s - want)) best = p;
      return wall(best, y);
    },
    /** Height of the bonnet, boot or belt line at a place. */
    topAt: (x, z) => {
      const p = nearest(clamp(z, -b * 0.985, b * 0.985));
      const xe = wall(p, top(z / b))[0];
      const q = clamp(1 - Math.abs(x) / xe, 0, 1);
      return top(z / b) + crown(z / b) * (1 - (1 - q) ** 2) * smooth(0, 0.4, b - Math.abs(z));
    },
  };
}

export function createGreenhouse(c, step = 0.042) {
  const g = c.cabin;
  const mid = (g.cowl + g.rearBase) / 2;
  const plan = outline(g.baseHalf, (g.cowl - g.rearBase) / 2, g.planFront, g.planRear, step);
  const roof = curve(g.roof);
  const wallAt = (p, y) => {
    const yr = roof(p.z);
    const u = clamp((y - g.base) / (yr - g.base), 0, 1);
    const e = roundEdge(yr - y, g.edge);
    const bow = Math.sin(Math.PI * u);
    const zf = lerp(g.cowl, g.header, u) + g.bowFront * bow - e * 1.4;
    const zr = lerp(g.rearBase, g.rearHeader, u) - g.bowRear * bow + e * 1.4;
    const z = p.z >= 0 ? mid + p.z * (zf - mid) : mid + p.z * (mid - zr);
    const x = p.x * (lerp(g.baseHalf, g.roofHalf, u) + 0.018 * bow - e);
    return [x, y, z];
  };
  const at = (p, h) => {
    const yr = roof(p.z);
    if (h <= 1) return wallAt(p, g.base + (yr - g.base) * h);
    const E = wallAt(p, yr);
    const q = h - 1;
    const inland = smooth(0, 0.35, Math.min(wallAt(plan.points[0], roof(1))[2] - E[2], E[2] - wallAt(plan.points.at(-1), roof(-1))[2]));
    return [E[0] * (1 - q), yr + g.crown * (1 - (1 - q) ** 2) * inland, E[2]];
  };
  const rows = [0, 0.08, 0.15, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.76, 0.81, 0.85, 0.89, 0.925, 0.95, 0.97, 0.985, 0.995, 1, 1.04, 1.1, 1.18, 1.28, 1.4, 1.55, 1.7, 1.85, 2];
  return { plan, mesh: sweep(plan, rows, at), roof, wallAt, mid };
}
