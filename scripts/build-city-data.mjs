#!/usr/bin/env node
/**
 * Turns cached Overture features (scripts/fetch-overture.py) into the compact
 * city files the game loads: public/assets/cities/<id>.json
 *
 * Usage: node scripts/build-city-data.mjs <cache-dir> <out-dir> [city_id ...]
 *
 * The output is a database derived from OpenStreetMap and other ODbL sources
 * and is itself offered under the ODbL. See public/assets/cities/README.txt.
 */
import fs from 'node:fs';
import path from 'node:path';
import ClipperLib from 'clipper-lib';
import { carry } from './lib/carry.mjs';

const RELEASE = '2026-12-16.0';
const HALF = 500; // playable area, metres from the centre
const BUILDING_HALF = 580; // skyline beyond it
const TILE = 125;
const CITIES = {
  metro_central: { lat: 40.7484, lon: -73.9857 },
  london_thames: { lat: 51.5072, lon: -0.1276 },
  tokyo_shibuya: { lat: 35.6595, lon: 139.7004 },
  cairo_nile: { lat: 30.0444, lon: 31.2357 },
};
/** class: [two-way width, one-way width, km/h, rank] */
const ROADS = {
  trunk: [15, 11, 50, 6],
  primary: [14, 10.5, 50, 5],
  secondary: [12, 9.5, 50, 4],
  tertiary: [9.5, 7, 40, 3],
  unclassified: [7.5, 5.6, 30, 2],
  residential: [7, 5.2, 30, 1],
  living_street: [6.5, 5, 20, 1],
};
const MIN_WIDTH = { two: 6.2, one: 4.4 };

const [, , cacheDir, outDir, ...only] = process.argv;
const S = 100; // clipper works in integer centimetres
const { Clipper, ClipperOffset, ClipType, PolyType, PolyFillType, JoinType, EndType, PolyTree } = ClipperLib;

const read = (city, kind) => JSON.parse(fs.readFileSync(path.join(cacheDir, `${city}-${kind}.json`), 'utf8'));
const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts) => pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0);
const toClip = (pts) => pts.map(([x, z]) => ({ X: Math.round(x * S), Y: Math.round(z * S) }));
const dm = (v) => Math.round(v * 10);

function polygonArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}
function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
const boxOf = (ring) => {
  const box = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.max(box[1], x);
    box[2] = Math.min(box[2], z);
    box[3] = Math.max(box[3], z);
  }
  return box;
};
const near = (b, x, z, by) => x > b.box[0] - by && x < b.box[1] + by && z > b.box[2] - by && z < b.box[3] + by;
const covers = (b, x, z) => near(b, x, z, 0) && inside(b.ring, x, z);
function segDist(px, pz, a, b) {
  const vx = b[0] - a[0];
  const vz = b[1] - a[1];
  const l = vx * vx + vz * vz;
  const t = l ? Math.max(0, Math.min(1, ((px - a[0]) * vx + (pz - a[1]) * vz) / l)) : 0;
  return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t);
}
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i][0], pts[i][1], pts[0], pts[pts.length - 1]);
    if (d > worst) [worst, at] = [d, i];
  }
  if (worst <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}
function simplifyRing(ring, tol) {
  const open = dist(ring[0], ring[ring.length - 1]) < 0.01 ? ring.slice(0, -1) : ring;
  if (open.length < 5) return open;
  let far = 1;
  for (let i = 1; i < open.length; i++) if (dist(open[i], open[0]) > dist(open[far], open[0])) far = i;
  return [...simplify(open.slice(0, far + 1), tol).slice(0, -1), ...simplify([...open.slice(far), open[0]], tol).slice(0, -1)];
}
function cut(pts, from, to) {
  const out = [];
  let run = 0;
  const at = (d, a, b, l) => [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l];
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i]);
    if (l < 1e-6) continue;
    if (!out.length && run + l >= from) out.push(at(from - run, pts[i - 1], pts[i], l));
    if (out.length) {
      if (run + l >= to) {
        out.push(at(to - run, pts[i - 1], pts[i], l));
        break;
      }
      out.push(pts[i]);
    }
    run += l;
  }
  return out.filter((p, i) => !i || dist(p, out[i - 1]) > 0.02);
}

function buildCity(id) {
  const { lat, lon } = CITIES[id];
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const project = ([lo, la]) => [(lo - lon) * kx, -(la - lat) * 111320]; // +x east, +z south
  const polygonsOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

  // ---- Buildings ----------------------------------------------------------
  const partsOf = new Map();
  for (const p of read(id, 'building_part')) {
    if (p.is_underground) continue;
    if (!partsOf.has(p.building_id)) partsOf.set(p.building_id, []);
    partsOf.get(p.building_id).push(p);
  }
  let estimated = 0;
  const heightOf = (f, area) => {
    if (f.height) return f.height;
    if (f.num_floors) return f.num_floors * 3.3 + 0.8;
    estimated++;
    const r = (hash(f.id) % 1000) / 1000;
    const [low, high, big] = { tokyo_shibuya: [7, 24, 34], metro_central: [14, 40, 60], london_thames: [13, 23, 28], cairo_nile: [12, 30, 36] }[id];
    if (area < 90) return low + r * 5;
    return area > 900 ? high * 0.6 + r * (big - high * 0.6) : low + 2 + r * (high - low);
  };
  const buildings = [];
  for (const b of read(id, 'building')) {
    if (b.is_underground) continue;
    for (const poly of polygonsOf(b.geometry)) {
      const ring = simplifyRing(poly[0].map(project), 0.25);
      const area = Math.abs(polygonArea(ring));
      if (ring.length < 3 || area < 12) continue;
      if (!ring.some(([x, z]) => Math.abs(x) < BUILDING_HALF && Math.abs(z) < BUILDING_HALF)) continue;
      const height = heightOf(b, area);
      if (height < 2.2) continue;
      const kind = /roof|carport|canopy/.test(b.class ?? '') ? 'roof' : (b.subtype ?? b.class ?? '');
      const parts = (partsOf.get(b.id) ?? []).flatMap((p) =>
        polygonsOf(p.geometry).map((pp) => {
          const r = simplifyRing(pp[0].map(project), 0.25);
          return { ring: r, min: p.min_height ?? 0, height: p.height ?? (p.num_floors ? p.num_floors * 3.3 : height) };
        })
      ).filter((p) => p.ring.length >= 3 && p.height > p.min + 0.5 && Math.abs(polygonArea(p.ring)) > 6);
      buildings.push({ id: b.id, box: boxOf(ring), ring, area, height, min: b.min_height ?? 0, kind, parts });
    }
  }

  // ---- Road centrelines ---------------------------------------------------
  const raw = [];
  const viaducts = [];
  for (const s of read(id, 'segment')) {
    if (s.subtype === 'rail') continue;
    const pts = s.geometry.coordinates.map(project);
    const total = lengthOf(pts);
    const levelShare = (test) =>
      (s.level_rules ?? []).reduce((sum, r) => sum + (test(r.value) ? (r.between ? r.between[1] - r.between[0] : 1) : 0), 0);
    if (s.class === 'motorway' && levelShare((v) => v > 0) > 0.5) {
      viaducts.push({ pts, width: 9 });
      continue;
    }
    const spec = ROADS[s.class];
    if (!spec || s.subtype !== 'road' || total < 1) continue;
    if (/driveway|parking_aisle|alley/.test(s.subclass ?? '')) continue;
    if (levelShare((v) => v < 0) > 0.5) continue; // tunnels: the game world is flat
    const whole = (r) => !r.between || r.between[1] - r.between[0] > 0.6;
    let forward = true;
    let backward = true;
    for (const r of s.access_restrictions ?? []) {
      if (r.access_type !== 'denied' || !whole(r)) continue;
      const w = r.when ?? {};
      const cars = !w.mode || w.mode.some((m) => /^(vehicle|motor_vehicle|car)$/.test(m));
      if (!cars || w.using || w.recognized || w.during || w.vehicle) continue;
      if (w.heading !== 'backward') forward = false;
      if (w.heading !== 'forward') backward = false;
    }
    if (!forward && !backward) continue;
    const en = s.names?.common && (Array.isArray(s.names.common) ? Object.fromEntries(s.names.common) : s.names.common).en;
    const limit = (s.speed_limits ?? []).find((l) => l.max_speed)?.max_speed;
    raw.push({
      pts: forward ? pts : [...pts].reverse(),
      oneWay: !(forward && backward),
      cls: s.class,
      name: en ?? s.names?.primary ?? '',
      speed: limit ? Math.round(limit.value * (limit.unit === 'mph' ? 1.609 : 1)) : spec[2],
      connectors: (s.connectors ?? []).map((c) => ({ id: c.connector_id, at: forward ? c.at : 1 - c.at })),
      total,
    });
  }
  const uses = new Map();
  for (const r of raw) for (const c of r.connectors) uses.set(c.id, (uses.get(c.id) ?? 0) + 1);

  const nodes = new Map();
  let edges = [];
  const outside = []; // drawn, but beyond the playable network
  for (const r of raw) {
    const stops = r.connectors
      .filter((c) => uses.get(c.id) > 1 || c.at < 1e-6 || c.at > 1 - 1e-6)
      .sort((a, b) => a.at - b.at);
    for (let i = 1; i < stops.length; i++) {
      const pts = cut(r.pts, stops[i - 1].at * r.total, stops[i].at * r.total);
      if (pts.length < 2 || stops[i].id === stops[i - 1].id) continue;
      if ([pts[0], pts[pts.length - 1]].some(([x, z]) => Math.abs(x) > HALF || Math.abs(z) > HALF)) {
        outside.push({ pts, oneWay: r.oneWay, cls: r.cls });
        continue;
      }
      nodes.set(stops[i - 1].id, pts[0]);
      nodes.set(stops[i].id, pts[pts.length - 1]);
      edges.push({ a: stops[i - 1].id, b: stops[i].id, pts, oneWay: r.oneWay, cls: r.cls, name: r.name, speed: r.speed });
    }
  }

  // Roads that run underneath or through a building cannot be shown on flat ground
  const solid = buildings.filter((b) => b.kind !== 'roof' && b.min < 4);
  const blockedLength = (pts) => {
    let blocked = 0;
    const total = lengthOf(pts);
    for (let d = 1; d < total; d += 2) {
      const [p] = cut(pts, d, total);
      if (p && solid.some((b) => covers(b, p[0], p[1]))) blocked += 2;
    }
    return blocked;
  };
  for (const e of edges) e.blocked = blockedLength(e.pts);
  const covered = edges.filter((e) => e.blocked > 3);
  edges = edges.filter((e) => e.blocked <= 3 || ROADS[e.cls][3] >= 3);

  const incident = () => {
    const m = new Map();
    for (const e of edges) for (const n of [e.a, e.b]) m.set(n, [...(m.get(n) ?? []), e]);
    return m;
  };
  /** Keep only roads from which every other kept road can be reached legally. */
  const keepConnected = () => {
    const out = new Map();
    const back = new Map();
    const link = (m, from, to) => m.set(from, [...(m.get(from) ?? []), to]);
    for (const e of edges) {
      link(out, e.a, e.b);
      link(back, e.b, e.a);
      if (!e.oneWay) {
        link(out, e.b, e.a);
        link(back, e.a, e.b);
      }
    }
    const reach = (m, start) => {
      const seen = new Set([start]);
      const queue = [start];
      while (queue.length) for (const n of m.get(queue.pop()) ?? []) if (!seen.has(n)) seen.add(n), queue.push(n);
      return seen;
    };
    let best = new Set();
    const done = new Set();
    for (const e of edges) {
      if (done.has(e.a)) continue;
      const f = reach(out, e.a);
      const b = reach(back, e.a);
      const scc = new Set([...f].filter((n) => b.has(n)));
      scc.forEach((n) => done.add(n));
      if (scc.size > best.size) best = scc;
    }
    edges = edges.filter((e) => best.has(e.a) && best.has(e.b));
  };
  // Where the map edge cuts a dual carriageway, let its two halves meet in a turnaround
  const leaves = new Set(edges.map((e) => e.a).concat(edges.filter((e) => !e.oneWay).map((e) => e.b)));
  const arrives = new Set(edges.map((e) => e.b).concat(edges.filter((e) => !e.oneWay).map((e) => e.a)));
  const sources = [...leaves].filter((n) => !arrives.has(n));
  let turnarounds = 0;
  for (const sink of [...arrives].filter((n) => !leaves.has(n))) {
    const from = nodes.get(sink);
    const target = sources
      .filter((n) => dist(nodes.get(n), from) < 70)
      .sort((p, q) => dist(nodes.get(p), from) - dist(nodes.get(q), from))
      .find((n) => blockedLength([from, nodes.get(n)]) === 0);
    if (!target) continue;
    turnarounds++;
    edges.push({ a: sink, b: target, pts: [from, nodes.get(target)], oneWay: true, cls: 'residential', name: '', speed: 20 });
  }
  const before = edges;
  keepConnected();
  const kept = new Set(edges);
  outside.push(...before.filter((e) => !kept.has(e)));

  // Collapse very short links inside one physical junction
  for (let pass = 0; pass < 200; pass++) {
    const short = edges.find((e) => lengthOf(e.pts) < 9 && e.a !== e.b);
    if (!short) break;
    const [pa, pb] = [nodes.get(short.a), nodes.get(short.b)];
    const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
    edges = edges.filter((e) => e !== short);
    for (const e of edges) {
      if (e.a === short.a || e.a === short.b) (e.a = short.a), (e.pts = [mid, ...e.pts.slice(1)]);
      if (e.b === short.a || e.b === short.b) (e.b = short.a), (e.pts = [...e.pts.slice(0, -1), mid]);
    }
    edges = edges.filter((e) => e.a !== e.b || lengthOf(e.pts) > 40);
    nodes.set(short.a, mid);
  }

  // Join pieces of the same street where nothing else meets them
  for (let again = true; again; ) {
    again = false;
    for (const [n, list] of incident()) {
      if (list.length !== 2 || list[0] === list[1]) continue;
      let [p, q] = list;
      if (p.oneWay !== q.oneWay || p.cls !== q.cls) continue;
      if (p.b !== n) [p, q] = [q, p];
      if (p.b !== n && !p.oneWay) p = Object.assign(p, { a: p.b, b: p.a, pts: [...p.pts].reverse() });
      if (q.a !== n && !q.oneWay) q = Object.assign(q, { a: q.b, b: q.a, pts: [...q.pts].reverse() });
      if (p.b !== n || q.a !== n || p.a === q.b) continue;
      if (edges.some((e) => e !== p && e !== q && ((e.a === p.a && e.b === q.b) || (e.a === q.b && e.b === p.a)))) continue;
      const merged = { ...p, b: q.b, pts: [...p.pts, ...q.pts.slice(1)], name: p.name || q.name };
      edges = edges.filter((e) => e !== p && e !== q);
      edges.push(merged);
      again = true;
      break; // the junction index is stale now
    }
  }
  // Two streets between the same pair of junctions: keep the shorter one
  const pair = new Map();
  for (const e of [...edges].sort((x, y) => lengthOf(x.pts) - lengthOf(y.pts))) {
    const key = e.oneWay ? `${e.a}>${e.b}` : [e.a, e.b].sort().join('=');
    if (!pair.has(key) && e.a !== e.b) pair.set(key, e);
  }
  edges = [...pair.values()];
  keepConnected();

  // ---- Widths limited by the real gap between buildings -------------------
  for (const e of edges) {
    const [two, one, , rank] = ROADS[e.cls];
    const want = e.oneWay ? one : two;
    e.rank = rank;
    e.pts = simplify(e.pts, 0.2);
    let gap = Infinity;
    const total = lengthOf(e.pts);
    for (let d = 6; d < total - 6; d += 3) {
      const p = cut(e.pts, d, total)[0];
      if (!p) continue;
      for (const b of solid) {
        if (!near(b, p[0], p[1], want) || inside(b.ring, p[0], p[1])) continue;
        for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) gap = Math.min(gap, segDist(p[0], p[1], b.ring[j], b.ring[i]));
      }
    }
    const min = e.oneWay ? MIN_WIDTH.one : MIN_WIDTH.two;
    e.width = Math.round(Math.max(min, Math.min(want, gap * 2 - 1.6)) * 10) / 10;
  }

  // ---- Junctions ----------------------------------------------------------
  const meets = incident();
  const order = [...meets.keys()].sort((p, q) => nodes.get(p)[1] - nodes.get(q)[1] || nodes.get(p)[0] - nodes.get(q)[0]);
  const nodeIndex = new Map(order.map((n, i) => [n, i]));
  const outNodes = order.map((n) => {
    const list = meets.get(n);
    const widest = [...list].sort((p, q) => q.width - p.width)[0];
    const shortest = Math.min(...list.map((e) => lengthOf(e.pts)));
    const radius = list.length === 1 ? 2 : Math.min(shortest * 0.4, widest.width / 2 + (list.length > 2 ? 2 : 0.5));
    const main = list.filter((e) => e.rank >= 3).length;
    const pts = widest.a === n ? widest.pts : [...widest.pts].reverse();
    const names = [...new Set(list.map((e) => e.name).filter(Boolean))].slice(0, 2);
    const [x, z] = nodes.get(n);
    return {
      x, z, radius,
      signal: list.length >= 3 && main >= 2 ? 1 : 0,
      axis: Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]),
      label: names.join(' / '),
    };
  });

  // ---- Ground surfaces ----------------------------------------------------
  const run = (type, subject, clip) => {
    const c = new Clipper();
    c.AddPaths(subject, PolyType.ptSubject, true);
    if (clip) c.AddPaths(clip, PolyType.ptClip, true);
    const tree = new PolyTree();
    c.Execute(type, tree, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
    return tree;
  };
  const flat = (tree) => ClipperLib.Clipper.PolyTreeToPaths(tree);
  const corridors = [];
  for (const e of outside) {
    const [two, one] = ROADS[e.cls];
    const o = new ClipperOffset(2, S * 0.05);
    o.AddPath(toClip(e.pts), JoinType.jtRound, EndType.etOpenButt);
    const out = [];
    o.Execute(out, ((e.oneWay ? one : two) / 2) * S * 0.9);
    corridors.push(...out);
  }
  for (const e of edges) {
    const o = new ClipperOffset(2, S * 0.05);
    o.AddPath(toClip(e.pts), JoinType.jtRound, EndType.etOpenRound);
    const out = [];
    o.Execute(out, (e.width / 2) * S);
    corridors.push(...out);
  }
  // Round the kerbs at corners: grow then shrink the joined road surface
  const grow = (paths, by) => {
    const o = new ClipperOffset(2, S * 0.05);
    o.AddPaths(paths, JoinType.jtRound, EndType.etClosedPolygon);
    const out = [];
    o.Execute(out, by * S);
    return out;
  };
  let road = grow(grow(flat(run(ClipType.ctUnion, corridors)), 2.4), -2.4);
  road = Clipper.CleanPolygons(road, S * 0.06).filter((p) => Math.abs(Clipper.Area(p)) > S * S * 4);

  const square = (x0, z0, x1, z1) => [toClip([[x0, z0], [x1, z0], [x1, z1], [x0, z1]])];
  const everywhere = square(-BUILDING_HALF, -BUILDING_HALF, BUILDING_HALF, BUILDING_HALF);
  const areaPaths = (features, test) => {
    const paths = [];
    for (const f of features) {
      if (!test(f)) continue;
      for (const poly of polygonsOf(f.geometry)) {
        const clipped = flat(run(ClipType.ctIntersection, [toClip(poly[0].map(project))], everywhere));
        const holes = poly.slice(1).map((h) => toClip(h.map(project)));
        paths.push(...(holes.length ? flat(run(ClipType.ctDifference, clipped, holes)) : clipped));
      }
    }
    return paths.length ? Clipper.CleanPolygons(flat(run(ClipType.ctUnion, paths)), S * 0.15) : [];
  };
  const waterAll = areaPaths(read(id, 'water'), (f) => !/swimming|fountain|ocean/.test(`${f.subtype} ${f.class}`));
  const water = waterAll.length ? flat(run(ClipType.ctDifference, waterAll, grow(road, 2.5))) : [];
  const parks = areaPaths(read(id, 'land_use'), (f) => /park|garden|grass|recreation|cemetery|pitch|playground|horticulture/.test(`${f.subtype} ${f.class}`));
  const greens = parks.length ? flat(run(ClipType.ctDifference, parks, [...grow(road, 2.2), ...water])) : [];

  const ringOut = (p) => p.flatMap((q) => [Math.round(q.X / 10), Math.round(q.Y / 10)]);
  const polysOut = (tree) => {
    const out = [];
    const visit = (node) => {
      for (const child of node.Childs()) {
        if (!child.IsHole() && Math.abs(Clipper.Area(child.Contour())) > S * S * 0.4) {
          out.push([ringOut(child.Contour()), ...child.Childs().map((h) => ringOut(h.Contour()))]);
        }
        child.Childs().forEach(visit);
      }
    };
    visit(tree);
    return out;
  };
  const tiles = [];
  const span = Math.ceil(BUILDING_HALF / TILE);
  for (let tx = -span; tx < span; tx++) {
    for (let tz = -span; tz < span; tz++) {
      const box = square(tx * TILE, tz * TILE, (tx + 1) * TILE, (tz + 1) * TILE);
      const roadPart = polysOut(run(ClipType.ctIntersection, road, box));
      const land = polysOut(run(ClipType.ctDifference, box, [...road, ...water]));
      const waterPart = water.length ? polysOut(run(ClipType.ctIntersection, water, box)) : [];
      const green = greens.length ? polysOut(run(ClipType.ctIntersection, greens, box)) : [];
      tiles.push({ t: [tx, tz], r: roadPart, l: land, ...(waterPart.length ? { w: waterPart } : {}), ...(green.length ? { g: green } : {}) });
    }
  }

  const roadMargin = grow(road, 0.9);
  // Buildings that still stand on a road are shown as raised over it
  const roadGrid = edges.map((e) => ({ e, minX: Math.min(...e.pts.map((p) => p[0])) - 8, maxX: Math.max(...e.pts.map((p) => p[0])) + 8, minZ: Math.min(...e.pts.map((p) => p[1])) - 8, maxZ: Math.max(...e.pts.map((p) => p[1])) + 8 }));
  let raised = 0;
  let trimmed = 0;
  const outBuildings = [];
  for (const b of buildings) {
    const { box } = b;
    const close = roadGrid.filter((r) => r.minX < box[1] && r.maxX > box[0] && r.minZ < box[3] && r.maxZ > box[2]);
    const crosses = close.some(({ e }) => {
      const total = lengthOf(e.pts);
      for (let d = 0; d < total; d += 1.5) {
        const p = cut(e.pts, d, total)[0];
        if (p && covers(b, p[0], p[1])) return true;
      }
      return false;
    });
    let rings = [b.ring];
    let min = b.min;
    if (crosses && min < 4) {
      raised++;
      if (b.height > 14 && b.area > 400) min = 6;
      else continue; // small structure sitting on a road
    } else if (min < 4 && Math.max(Math.abs(box[0]), Math.abs(box[2])) < HALF + 60) {
      const cutAway = flat(run(ClipType.ctDifference, [toClip(b.ring)], roadMargin))
        .map((p) => p.map((q) => [q.X / S, q.Y / S]))
        .filter((r) => polygonArea(r) * Math.sign(polygonArea(b.ring) || 1) !== 0 && Math.abs(polygonArea(r)) > 10);
      const left = cutAway.reduce((s, r) => s + Math.abs(polygonArea(r)), 0);
      if (left < b.area - 0.5) {
        trimmed++;
        rings = cutAway.map((r) => simplifyRing(r, 0.3)).filter((r) => r.length >= 3);
      }
    }
    const kind = /commercial|retail|office/.test(b.kind) ? 1 : /residential|apartments|house/.test(b.kind) ? 2 : /transportation|train/.test(b.kind) ? 3 : /religious|civic|education|medical/.test(b.kind) ? 4 : b.kind === 'roof' ? 5 : 0;
    const seed = hash(b.id) % 9973;
    const emit = (ring, height, low, solidBase) => {
      const r = polygonArea(ring) < 0 ? [...ring].reverse() : ring;
      outBuildings.push([kind, seed, dm(height), dm(low), solidBase ? 1 : 0, r.flatMap(([x, z]) => [dm(x), dm(z)])]);
    };
    if (b.parts.length && rings.length === 1 && rings[0] === b.ring && min === b.min) {
      for (const p of b.parts) emit(p.ring, p.height, p.min, p.min < 4);
    } else {
      for (const r of rings) emit(r, b.height, min, min < 4);
    }
  }

  const data = {
    format: 1,
    city: id,
    release: RELEASE,
    licence: 'ODbL-1.0',
    half: HALF,
    tile: TILE,
    names: [],
    nodes: outNodes.map((n) => [dm(n.x), dm(n.z), dm(n.radius), n.signal, Math.round(n.axis * 100) / 100, n.label]),
    roads: [],
    viaducts: viaducts
      .map((v) => ({ pts: simplify(v.pts, 0.5), width: v.width }))
      .map((v) => [dm(v.width), v.pts.flatMap(([x, z]) => [dm(x), dm(z)])]),
    tiles,
    buildings: outBuildings,
  };
  // Nothing hangs in the air: walls or columns under all that begins above the ground
  const carried = carry(data);
  const nameIndex = new Map();
  for (const e of edges.sort((p, q) => nodeIndex.get(p.a) - nodeIndex.get(q.a) || nodeIndex.get(p.b) - nodeIndex.get(q.b))) {
    if (!nameIndex.has(e.name)) nameIndex.set(e.name, data.names.push(e.name) - 1);
    data.roads.push([nodeIndex.get(e.a), nodeIndex.get(e.b), e.rank, dm(e.width), e.oneWay ? 1 : 0, e.speed, nameIndex.get(e.name), e.pts.flatMap(([x, z]) => [dm(x), dm(z)])]);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const text = JSON.stringify(data);
  fs.writeFileSync(path.join(outDir, `${id}.json`), text);
  const km = edges.reduce((s, e) => s + lengthOf(e.pts), 0) / 1000;
  console.log(
    `${id}: ${outNodes.length} junctions, ${edges.length} roads (${km.toFixed(1)} km, ${edges.filter((e) => e.oneWay).length} one-way), ` +
      `${outNodes.filter((n) => n.signal).length} signals, ${outBuildings.length} building volumes (${estimated} heights estimated, ${raised} over roads, ${trimmed} trimmed, ${carried.toGround + carried.passages} set on the ground, ${carried.bridges} bridges), ` +
      `${covered.length} covered roads, ${outside.length} scenery roads, ${turnarounds} turnarounds, ${viaducts.length} viaduct pieces, ${(text.length / 1024).toFixed(0)} KB`
  );
}

for (const id of only.length ? only : Object.keys(CITIES)) buildCity(id);
