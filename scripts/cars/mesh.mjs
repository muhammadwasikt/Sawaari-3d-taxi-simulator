/** Small mesh toolkit: grids, cutting along curves, offsets. A vertex is [x, y, z, nx, ny, nz, s, h]. */
import * as THREE from 'three';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Smooth curve through [x, y] keys that never overshoots them. */
export function curve(keys) {
  const k = [...keys].sort((a, b) => a[0] - b[0]);
  const n = k.length;
  const d = k.slice(1).map((p, i) => (p[1] - k[i][1]) / (p[0] - k[i][0]));
  const m = k.map((_, i) => {
    if (i === 0) return d[0] ?? 0;
    if (i === n - 1) return d[n - 2];
    return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  });
  return (x) => {
    if (x <= k[0][0]) return k[0][1];
    if (x >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (x > k[i + 1][0]) i++;
    const w = k[i + 1][0] - k[i][0];
    const t = (x - k[i][0]) / w;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * w * m[i] + (3 * t2 - 2 * t3) * k[i + 1][1] + (t3 - t2) * w * m[i + 1];
  };
}

export const empty = () => ({ v: [], t: [] });

export function join(...meshes) {
  const out = empty();
  for (const m of meshes) {
    if (!m) continue;
    const base = out.v.length;
    for (const v of m.v) out.v.push(v);
    for (const t of m.t) out.t.push([t[0] + base, t[1] + base, t[2] + base]);
  }
  return out;
}

/** Vertex normals, shared between vertices at the same place so seams do not show. */
export function shade(mesh) {
  const sum = new Map();
  const key = (v) => `${Math.round(v[0] * 5000)},${Math.round(v[1] * 5000)},${Math.round(v[2] * 5000)}`;
  const keys = mesh.v.map(key);
  for (const [a, b, c] of mesh.t) {
    const [A, B, C] = [mesh.v[a], mesh.v[b], mesh.v[c]];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const wx = C[0] - A[0], wy = C[1] - A[1], wz = C[2] - A[2];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const i of [a, b, c]) {
      const s = sum.get(keys[i]) ?? [0, 0, 0];
      s[0] += n[0]; s[1] += n[1]; s[2] += n[2];
      sum.set(keys[i], s);
    }
  }
  mesh.v.forEach((v, i) => {
    const n = sum.get(keys[i]) ?? [0, 1, 0];
    const l = Math.hypot(...n) || 1;
    v[3] = n[0] / l; v[4] = n[1] / l; v[5] = n[2] / l;
  });
  return mesh;
}

/** Splits a mesh along f = 0 and returns [part where f < 0, part where f >= 0]. */
export function cut(mesh, f) {
  const val = mesh.v.map((v) => f({ x: v[0], y: v[1], z: v[2], nx: v[3], ny: v[4], nz: v[5], s: v[6], h: v[7] }));
  const parts = [empty(), empty()];
  const maps = [new Map(), new Map()];
  const old = (side, i) => {
    let j = maps[side].get(i);
    if (j === undefined) {
      j = parts[side].v.push([...mesh.v[i]]) - 1;
      maps[side].set(i, j);
    }
    return j;
  };
  const mid = (side, p, q) => {
    const id = p < q ? `${p}_${q}` : `${q}_${p}`;
    let j = maps[side].get(id);
    if (j === undefined) {
      const t = val[p] / (val[p] - val[q]);
      const A = mesh.v[p], B = mesh.v[q];
      j = parts[side].v.push(A.map((a, i) => a + (B[i] - a) * t)) - 1;
      maps[side].set(id, j);
    }
    return j;
  };
  for (const tri of mesh.t) {
    const neg = tri.map((i) => val[i] < 0);
    const count = neg.filter(Boolean).length;
    if (count === 0 || count === 3) {
      const side = count === 3 ? 0 : 1;
      parts[side].t.push(tri.map((i) => old(side, i)));
      continue;
    }
    const lone = neg.findIndex((n) => n === (count === 1));
    const [p, q, r] = [tri[lone], tri[(lone + 1) % 3], tri[(lone + 2) % 3]];
    const a = neg[lone] ? 0 : 1;
    const b = 1 - a;
    parts[a].t.push([old(a, p), mid(a, p, q), mid(a, p, r)]);
    parts[b].t.push([mid(b, p, q), old(b, q), old(b, r)], [mid(b, p, q), old(b, r), mid(b, p, r)]);
  }
  return parts;
}

/** Takes the area where the distance `d` is negative out of a mesh, leaving an open joint `gap` wide. */
export function take(mesh, d, gap = 0) {
  const [inside, rest] = cut(mesh, (p) => d(p) + gap / 2);
  return [inside, gap > 0 ? cut(rest, (p) => d(p) - gap / 2)[1] : rest];
}

/** Moves a surface along its normals. */
export const offset = (mesh, d) => ({
  v: mesh.v.map((v) => [v[0] + v[3] * d, v[1] + v[4] * d, v[2] + v[5] * d, ...v.slice(3)]),
  t: mesh.t,
});

export const flip = (mesh) => ({
  v: mesh.v.map((v) => [v[0], v[1], v[2], -v[3], -v[4], -v[5], v[6], v[7]]),
  t: mesh.t.map(([a, b, c]) => [a, c, b]),
});

/** Seen from both sides. */
export const both = (mesh) => join(mesh, flip(mesh));

/** Side walls along the open edge of a surface, `d` metres deep; `outward` faces away from the surface. */
export function rim(mesh, d, outward = false) {
  const seen = new Map();
  for (const t of mesh.t) for (let i = 0; i < 3; i++) {
    const [a, b] = [t[i], t[(i + 1) % 3]];
    const id = a < b ? `${a}_${b}` : `${b}_${a}`;
    seen.set(id, seen.has(id) ? null : [a, b]);
  }
  const out = empty();
  for (const e of seen.values()) {
    if (!e) continue;
    const A = mesh.v[e[0]], B = mesh.v[e[1]];
    // The two halves meet on the centre line; that is a seam, not an edge
    if (Math.abs(A[0]) < 1e-5 && Math.abs(B[0]) < 1e-5) continue;
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    let n = [u[1] * A[5] - u[2] * A[4], u[2] * A[3] - u[0] * A[5], u[0] * A[4] - u[1] * A[3]];
    const l = Math.hypot(...n);
    if (l < 1e-6) continue;
    n = n.map((c) => (outward ? c : -c) / l);
    const down = (V) => [V[0] - V[3] * d, V[1] - V[4] * d, V[2] - V[5] * d, ...n, V[6], V[7]];
    const top = (V) => [V[0], V[1], V[2], ...n, V[6], V[7]];
    const i = out.v.length;
    out.v.push(top(A), top(B), down(B), down(A));
    out.t.push(...(outward ? [[i, i + 2, i + 1], [i, i + 3, i + 2]] : [[i, i + 1, i + 2], [i, i + 2, i + 3]]));
  }
  return out;
}

/** Rolls the open edges of a panel over into the joint, so that light catches them as on pressed steel. */
export function rolled(mesh, w = 0.0028, d = 0.0035) {
  const seen = new Map();
  const key = (v) => `${Math.round(v[0] * 1e4)},${Math.round(v[1] * 1e4)},${Math.round(v[2] * 1e4)}`;
  const ids = mesh.v.map(key);
  for (const t of mesh.t) for (let i = 0; i < 3; i++) {
    const [a, b] = [t[i], t[(i + 1) % 3]];
    const id = ids[a] < ids[b] ? `${ids[a]}_${ids[b]}` : `${ids[b]}_${ids[a]}`;
    seen.set(id, seen.has(id) ? null : [a, b]);
  }
  const edges = [...seen.values()].filter((e) => e && !(Math.abs(mesh.v[e[0]][0]) < 1e-5 && Math.abs(mesh.v[e[1]][0]) < 1e-5));
  const out = new Map();
  for (const e of edges) {
    const [A, B] = e.map((i) => mesh.v[i]);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const n = [u[1] * A[5] - u[2] * A[4], u[2] * A[3] - u[0] * A[5], u[0] * A[4] - u[1] * A[3]];
    const l = Math.hypot(...n);
    if (l < 1e-7) continue;
    for (const i of e) {
      const s = out.get(ids[i]) ?? [0, 0, 0];
      n.forEach((c, k) => (s[k] += c / l));
      out.set(ids[i], s);
    }
  }
  const strip = empty();
  const ring = (i) => {
    const V = mesh.v[i];
    const t = out.get(ids[i]) ?? [0, 0, 0];
    const l = Math.hypot(...t) || 1;
    const N = V.slice(3, 6);
    return [[0, 0, 0], [0.7, 0.3, 1], [1, 1, 2.4]].map(([o, down, lean]) => {
      const n = N.map((c, k) => c + (t[k] / l) * lean);
      const m = Math.hypot(...n) || 1;
      return [...[0, 1, 2].map((k) => V[k] + (t[k] / l) * w * o - N[k] * d * down), ...n.map((c) => c / m), V[6], V[7]];
    });
  };
  for (const [a, b] of edges) {
    const base = strip.v.length;
    strip.v.push(...ring(a), ...ring(b));
    for (const k of [0, 1]) strip.t.push([base + k, base + k + 1, base + 3 + k], [base + 3 + k, base + k + 1, base + 4 + k]);
  }
  // Wound like the panel it belongs to
  const [i, j, k] = strip.t[0] ?? [];
  if (i !== undefined) {
    const [A, B, C] = [strip.v[i], strip.v[j], strip.v[k]];
    const u = [0, 1, 2].map((q) => B[q] - A[q]), v = [0, 1, 2].map((q) => C[q] - A[q]);
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (c[0] * A[3] + c[1] * A[4] + c[2] * A[5] < 0) strip.t = strip.t.map(([p, q, r]) => [p, r, q]);
  }
  return join(mesh, strip);
}

/** A three.js geometry as a mesh, moved into place. */
export function solid(geometry, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
    new THREE.Vector3(...scale)
  );
  const g = geometry.clone().applyMatrix4(m);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const out = empty();
  for (let i = 0; i < p.count; i++) out.v.push([p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), 0, 0]);
  const index = g.index ? [...g.index.array] : [...Array(p.count).keys()];
  for (let i = 0; i < index.length; i += 3) out.t.push([index[i], index[i + 1], index[i + 2]]);
  return out;
}

/** Turned part around the X axis from [radius, x] points; `sharp` keeps every edge crisp. */
export function turned(points, segments, sharp = false) {
  const out = empty();
  const ring = (r, x, nr, nx) => {
    const base = out.v.length;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      out.v.push([x, Math.cos(a) * r, Math.sin(a) * r, nx, Math.cos(a) * nr, Math.sin(a) * nr, 0, 0]);
    }
    return base;
  };
  const normal = (i) => {
    const [a, b] = [points[i], points[i + 1]];
    const dr = b[0] - a[0], dx = b[1] - a[1];
    const l = Math.hypot(dr, dx) || 1;
    return [dx / l, -dr / l];
  };
  for (let i = 0; i < points.length - 1; i++) {
    const n = normal(i);
    const blend = (j) => {
      if (sharp || j < 0 || j > points.length - 2) return n;
      const m = normal(j);
      if (n[0] * m[0] + n[1] * m[1] < 0.6) return n;
      const s = [n[0] + m[0], n[1] + m[1]];
      const l = Math.hypot(...s);
      return [s[0] / l, s[1] / l];
    };
    const n0 = blend(i - 1), n1 = blend(i + 1);
    const a = ring(points[i][0], points[i][1], n0[0], n0[1]);
    const b = ring(points[i + 1][0], points[i + 1][1], n1[0], n1[1]);
    for (let k = 0; k < segments; k++) out.t.push([a + k, b + k, b + k + 1], [a + k, b + k + 1, a + k + 1]);
  }
  // Point the faces the same way as their normals
  out.t = out.t.map(([a, b, c]) => {
    const [A, B, C] = [out.v[a], out.v[b], out.v[c]];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const d = (u[1] * w[2] - u[2] * w[1]) * A[3] + (u[2] * w[0] - u[0] * w[2]) * A[4] + (u[0] * w[1] - u[1] * w[0]) * A[5];
    return d < 0 ? [a, c, b] : [a, b, c];
  });
  return out;
}

// ---- Signed distances in a plane (negative inside) -------------------------
export const rrect = (cx, cy, hw, hh, r = 0) => (u, v) => {
  const qx = Math.abs(u - cx) - hw + r, qy = Math.abs(v - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

/** Polygon with corners rounded outwards by r. */
export const poly = (points, r = 0) => (u, v) => {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    const ex = bx - ax, ey = by - ay, wx = u - ax, wy = v - ay;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
    if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
  }
  return (inside ? -d : d) - r;
};

/** Splits every triangle in four, `levels` times, so that fine patterns can be cut into it. */
export function refine(mesh, levels) {
  let m = mesh;
  for (let l = 0; l < levels; l++) {
    const out = { v: m.v.map((v) => [...v]), t: [] };
    const mids = new Map();
    const mid = (a, b) => {
      const id = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!mids.has(id)) mids.set(id, out.v.push(m.v[a].map((x, i) => (x + m.v[b][i]) / 2)) - 1);
      return mids.get(id);
    };
    for (const [a, b, c] of m.t) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      out.t.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    m = out;
  }
  return m;
}
