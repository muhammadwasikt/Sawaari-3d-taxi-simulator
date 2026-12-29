/**
 * No house hangs in the air. Parts of houses that begin above the ground, by the map or because a street runs under
 * them, get what carries them: walls down to the ground where neither street nor pavement is, so that the street goes
 * through a passage, and columns under what bridges a wide road. Works on a finished city file, once.
 */
import ClipperLib from 'clipper-lib';

const { Clipper, ClipperOffset, ClipType, PolyType, PolyFillType, JoinType, EndType, PolyTree } = ClipperLib;
/** The file counts in 10 cm, the clipper in millimetres. */
const S = 100;
/** Metres beside the kerb that stay free for those who walk. */
const PAVEMENT_M = 3.4;
/** Higher up a part that touches its tower is a ledge or a crown, and nobody sees under it. */
const LOW_M = 16;
/** Thinner strips are ledges over the wall below. */
const LEDGE_M = 1.2;
const COLUMN_M = 1.1;
const COLUMN_EVERY_M = 9;
const PILLAR = 6;
const BRIDGE = 7;
const ROOF = 5;

const path = (flat) => { const p = []; for (let i = 0; i < flat.length; i += 2) p.push({ X: flat[i] * S, Y: flat[i + 1] * S }); return p; };
const run = (type, subject, clip = []) => {
  const c = new Clipper();
  c.AddPaths(subject, PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, PolyType.ptClip, true);
  const out = new PolyTree();
  c.Execute(type, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return Clipper.PolyTreeToPaths(out);
};
const grow = (paths, metres, join = JoinType.jtMiter) => {
  const o = new ClipperOffset(2, S * 0.2);
  o.AddPaths(paths, join, EndType.etClosedPolygon);
  const out = [];
  o.Execute(out, metres * 10 * S);
  return out;
};
const areaOf = (paths) => Math.abs(paths.reduce((s, p) => s + Clipper.Area(p), 0)) / (S * S * 100);
const has = (paths, X, Y) => { let n = 0; for (const p of paths) { const at = Clipper.PointInPolygon({ X, Y }, p); if (at === -1) return true; n += at; } return n % 2 === 1; };
const boxOf = (p) => p.reduce((b, q) => [Math.min(b[0], q.X), Math.max(b[1], q.X), Math.min(b[2], q.Y), Math.max(b[3], q.Y)], [Infinity, -Infinity, Infinity, -Infinity]);
const near = (a, b, by) => a[0] - by < b[1] && a[1] + by > b[0] && a[2] - by < b[3] && a[3] + by > b[2];

/** A piece with a hole is cut in two through the hole, for a house in the file is one outline. */
function whole(paths) {
  const holes = paths.filter((p) => Clipper.Area(p) < 0);
  if (!holes.length) return paths;
  let left = paths;
  for (const h of holes) {
    const b = boxOf(h);
    const x = Math.round((b[0] + b[1]) / 2);
    const far = 1e9;
    const half = (x0, x1) => run(ClipType.ctIntersection, left, [[{ X: x0, Y: -far }, { X: x1, Y: -far }, { X: x1, Y: far }, { X: x0, Y: far }]]);
    left = [...half(-far, x), ...half(x, far)];
  }
  return left.filter((p) => Clipper.Area(p) > 0);
}

export function carry(file) {
  const count = { raised: 0, resting: 0, ledges: 0, toGround: 0, passages: 0, bridges: 0, columns: 0, open: [] };
  if (file.carried) return count;
  const roads = file.tiles.flatMap((t) => (t.r ?? []).flat().map(path));
  const road = roads.length ? run(ClipType.ctUnion, roads) : [];
  const water = file.tiles.flatMap((t) => (t.w ?? []).flat().map(path));
  const houses = file.buildings.map((b) => { const p = path(b[5]); if (Clipper.Area(p) < 0) p.reverse(); return { b, p, box: boxOf(p) }; });
  /** Walls that have to be put under parts, by house and height, so that parts side by side share one. */
  const under = new Map();
  const added = [];
  for (const h of houses) {
    const [kind, seed, height, low] = h.b;
    if (low <= 10) continue;
    count.raised++;
    const reach = houses.filter((o) => o !== h && near(o.box, h.box, 10 * S));
    const below = reach.filter((o) => o.b[3] < low - 3 && o.b[2] >= low - 10).map((o) => o.p);
    const hangs = grow(grow(below.length ? run(ClipType.ctDifference, [h.p], below) : [h.p], -LEDGE_M / 2), LEDGE_M / 2);
    if (areaOf(hangs) < 6) { count.resting++; continue; }
    const rests = 1 - areaOf(hangs) / areaOf([h.p]);
    const overRoad = areaOf(run(ClipType.ctIntersection, hangs, road));
    if (low >= LOW_M * 10) {
      const touches = reach.some((o) => o.b[3] < low - 10 && o.b[2] > low + 5 && areaOf(run(ClipType.ctIntersection, grow([h.p], 0.6), [o.p])) > 0.5);
      if (rests > 0.3 || touches) { count.ledges++; continue; }
    }
    const street = grow(road, PAVEMENT_M, JoinType.jtRound);
    const free = run(ClipType.ctDifference, hangs, overRoad > 1 ? [...street, ...water] : [...grow(road, 0.9), ...water]);
    if (kind === ROOF && overRoad > 20) {
      // A roof over a wide street is no house of five floors: one glazed floor across it, on columns
      h.b[0] = BRIDGE;
      h.b[2] = low + 42;
      count.bridges++;
      const room = grow(free, -(COLUMN_M / 2 + 0.25));
      const spots = [];
      for (const p of room) {
        const total = p.reduce((s, q, i) => s + Math.hypot(p[(i + 1) % p.length].X - q.X, p[(i + 1) % p.length].Y - q.Y), 0);
        for (let d = 0; d < total; d += 5 * S) {
          let left = d;
          for (let i = 0; i < p.length; i++) {
            const [a, c] = [p[i], p[(i + 1) % p.length]];
            const len = Math.hypot(c.X - a.X, c.Y - a.Y);
            if (left <= len) { spots.push([a.X + ((c.X - a.X) * left) / len, a.Y + ((c.Y - a.Y) * left) / len]); break; }
            left -= len;
          }
        }
      }
      // First beside the street, where the longest span begins, then the others at even distances
      const toRoad = ([x, y]) => Math.min(...street.flatMap((p) => p.map((q) => Math.hypot(q.X - x, q.Y - y))));
      spots.sort((a, b) => toRoad(a) - toRoad(b));
      const stand = [];
      for (const s of spots) if (stand.every((o) => Math.hypot(o[0] - s[0], o[1] - s[1]) > COLUMN_EVERY_M * 10 * S * 0.8)) stand.push(s);
      let turn = 0, longest = 0;
      h.p.forEach((a, i) => { const c = h.p[(i + 1) % h.p.length]; const l = Math.hypot(c.X - a.X, c.Y - a.Y); if (l > longest) [longest, turn] = [l, Math.atan2(c.Y - a.Y, c.X - a.X)]; });
      for (const [x, y] of stand) {
        const r = (COLUMN_M / 2) * 10 * S * Math.SQRT2;
        const ring = [0, 1, 2, 3].flatMap((k) => { const a = turn + Math.PI / 4 + (k * Math.PI) / 2; return [Math.round((x + Math.cos(a) * r) / S), Math.round((y + Math.sin(a) * r) / S)]; });
        added.push([PILLAR, seed, low, 0, 1, ring]);
      }
      count.columns += stand.length;
      if (!stand.length) count.open.push(h.b);
      continue;
    }
    const pieces = grow(grow(free, -1.5), 1.5).filter((p) => areaOf([p]) > 12 || Clipper.Area(p) < 0);
    if (!pieces.length) {
      if (rests < 0.3) count.open.push(h.b);
      else count.resting++;
      continue;
    }
    if (overRoad > 1) count.passages++;
    else count.toGround++;
    const key = `${seed} ${kind} ${low}`;
    if (!under.has(key)) under.set(key, { kind, seed, low, pieces: [] });
    under.get(key).pieces.push(...pieces);
  }
  for (const { kind, seed, low, pieces } of under.values()) {
    for (const p of whole(Clipper.CleanPolygons(run(ClipType.ctUnion, pieces), S * 0.6))) {
      if (areaOf([p]) < 12) continue;
      added.push([kind === ROOF ? 0 : kind, seed, low, 0, 1, p.flatMap((q) => [Math.round(q.X / S), Math.round(q.Y / S)])]);
    }
  }
  file.buildings.push(...added);
  file.carried = 1;
  return count;
}
