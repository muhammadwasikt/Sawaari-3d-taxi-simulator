import { random } from '../core/random.ts';
import { PARAPET, STOREY, type House } from './house.ts';
import { FRONTS } from './fronts.ts';
import { dye, L, type Colour } from './layers.ts';
import { frame, type Frame, type Paint, type Sink } from './sink.ts';

const RAW: Paint = { layer: L.CEMENT, colour: dye('#d2cbbd') };
const BLOCK: Paint = { layer: L.BLOCK, colour: dye('#ffffff') };
const ROOF: Paint = { layer: L.CEMENT, colour: dye('#cfc6b5') };
const LEDGE: Paint = { layer: L.CEMENT, colour: dye('#e2dac9') };
const DARK: Paint = { layer: L.PLAIN, colour: dye('#1b1c1f') };
const GLASS: Paint = { layer: L.GLASS, colour: dye('#2b3a42') };
/** The picture of a gate, a door or a window, tinted like the thing itself; where the kit has bigger edges than the hole, it covers them too */
function flatFront(s: Sink, f: Frame, part: string, x: number, y: number, z: number, colour: Colour, dim = 1): void {
  const p = FRONTS[part];
  if (p) s.quad(f, [x + p[4], y + p[6], z, x + p[5], y + p[6], z, x + p[5], y + p[7], z, x + p[4], y + p[7], z], { layer: L.FRONT, colour }, [dim, dim, dim, dim], [p[0], p[1], p[2], p[1], p[2], p[3], p[0], p[3]]);
}
const DEEP = 0.12;

type Hole = [x0: number, x1: number, y0: number, y1: number];

/** A wall with openings, their reveals, and shade gathering at its foot and under what stands over it */
function pierced(s: Sink, f: Frame, x0: number, x1: number, y0: number, y1: number, z: number, holes: Hole[], paint: Paint, foot: boolean, under: boolean): void {
  const cut = (list: number[], a: number, b: number) => [...new Set(list.filter((v) => v >= a && v <= b).map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
  const xs = cut([x0, x1, ...holes.flatMap((h) => [h[0], h[1]])], x0, x1);
  const ys = cut([y0, y1, ...(foot ? [y0 + 0.5] : []), ...(under ? [y1 - 0.6] : []), ...holes.flatMap((h) => [h[2], h[3]])], y0, y1);
  const shade = (y: number) => (foot ? 0.48 + 0.52 * Math.min(1, (y - y0) / 0.5) : 1) * (under ? 0.34 + 0.66 * Math.min(1, (y1 - y) / 0.6) : 1);
  for (let j = 0; j + 1 < ys.length; j++) {
    const my = (ys[j] + ys[j + 1]) / 2;
    for (let i = 0; i + 1 < xs.length; i++) {
      const open = (k: number) => { const mx = (xs[k] + xs[k + 1]) / 2; return holes.some((h) => mx > h[0] && mx < h[1] && my > h[2] && my < h[3]); };
      if (open(i)) continue;
      let k = i;
      while (k + 2 < xs.length && !open(k + 1)) k++; // one long piece instead of many
      s.wall(f, xs[i], xs[k + 1], ys[j], ys[j + 1], z, paint, shade(ys[j]), shade(ys[j + 1]));
      i = k;
    }
  }
  const b = z - DEEP - 0.04, a = [0.85, 0.85, 0.85, 0.85];
  for (const [l, r, d, u] of holes) {
    s.quad(f, [l, d, z, l, d, b, l, u, b, l, u, z], paint, a);
    s.quad(f, [r, d, b, r, d, z, r, u, z, r, u, b], paint, a);
    s.quad(f, [l, u, b, r, u, b, r, u, z, l, u, z], paint, [0.5, 0.5, 0.6, 0.6]);
    if (d > y0 + 0.02) s.quad(f, [l, d, z, r, d, z, r, d, b, l, d, b], paint, a);
  }
}

export function buildHouse(s: Sink, h: House, lod: 0 | 1 | 2): void {
  const { plot, plinth, ground, over, palette, floors } = h;
  const w = plot.w / 2 - 0.01, d = plot.d;
  const f = frame(plot.x + (Math.cos(plot.face) * d) / 2, plot.z + (Math.sin(plot.face) * d) / 2, plot.face); // origin at the front edge of the plot
  const r = random(h.seed ^ 0x5bd1e995);
  const front: Paint = { layer: h.front, colour: h.front === L.TILE || h.front === L.STRIP || h.front === L.PLASTER || h.front === L.GROOVE ? dye(h.colour) : dye('#ffffff') };
  const side: Paint = { layer: h.side, colour: h.sideColour };
  const trim: Paint = { layer: L.PLASTER, colour: palette[1] };
  const g0 = plinth, g1 = plinth + ground, top = h.height, crown = top + PARAPET;
  const suffix = lod === 1 ? '_1' : '';
  const z0 = -over;
  const flat: Paint = h.kind === 'shops' || h.kind === 'flats' ? { layer: L.PLASTER, colour: palette[0] } : front;

  if (lod === 2) {
    // From far: the box, its openings as dark patches
    s.quad(f, [-w, 0, z0, w, 0, z0, w, g1, z0, -w, g1, z0], flat, [0.7, 0.7, over ? 0.6 : 1, over ? 0.6 : 1]);
    if (floors > 1 || over) { s.wall(f, -w, w, g1, crown, 0, front); if (over) s.quad(f, [-w, g1, -over, w, g1, -over, w, g1, 0, -w, g1, 0], RAW, [0.4, 0.4, 0.4, 0.4]); }
    else s.wall(f, -w, w, g1, crown, 0, front);
    s.quad(f, [-w, 0, -d, -w, 0, z0, -w, crown, z0, -w, crown, -d], side, [0.75, 0.75, 1, 1]);
    s.quad(f, [w, 0, z0, w, 0, -d, w, crown, -d, w, crown, z0], side, [0.75, 0.75, 1, 1]);
    s.quad(f, [w, 0, -d, -w, 0, -d, -w, crown, -d, w, crown, -d], side, [0.75, 0.75, 1, 1]);
    s.quad(f, [-w, crown - 0.1, 0, w, crown - 0.1, 0, w, crown - 0.1, -d, -w, crown - 0.1, -d], ROOF);
    const gate: Paint = { layer: h.kind === 'house' || h.kind === 'shed' ? L.METAL : L.PLAIN, colour: h.kind === 'house' || h.kind === 'shed' ? palette[2] : DARK.colour };
    for (const o of h.openings) s.wall(f, o.x - o.w / 2, o.x + o.w / 2, g0 + o.y, g0 + o.y + o.h, z0 + 0.04, o.part.startsWith('window') ? GLASS : gate);
    const n = Math.max(1, Math.floor((2 * w) / 2.6));
    for (let k = 1; k < floors; k++) for (let i = 0; i < n; i++) {
      const x = -w + ((i + 0.5) * 2 * w) / n, y = g1 + (k - 1) * STOREY + 0.95;
      s.wall(f, x - 0.62, x + 0.62, y, y + 1.2, 0.03, h.upper === 'windows' ? GLASS : DARK);
    }
    return;
  }

  // ---- ledge, steps and ramps
  if (h.kind !== 'shed') s.box(f, -w, w, 0, g0, z0 - 0.05, 0, LEDGE, 'bf', 0.65);
  for (const t of h.steps) {
    if (t.ramp) {
      const y = g0 - 0.02, a = t.x - t.w / 2, b = t.x + t.w / 2;
      s.quad(f, [a, 0, t.deep, b, 0, t.deep, b, y, 0, a, y, 0], LEDGE, [0.8, 0.8, 1, 1]);
      s.quad(f, [a, 0, 0, a, 0, t.deep, a, y, 0, a, y, 0], LEDGE, [0.6, 0.6, 0.8, 0.8]);
      s.quad(f, [b, 0, t.deep, b, 0, 0, b, y, 0, b, y, 0], LEDGE, [0.6, 0.6, 0.8, 0.8]);
    } else for (let k = 0; k < t.n; k++) {
      s.box(f, t.x - t.w / 2, t.x + t.w / 2, 0, (g0 * (t.n - k)) / (t.n + 1), (t.deep * k) / t.n, (t.deep * (k + 1)) / t.n, LEDGE, 'bf', 0.7);
    }
  }

  // ---- ground floor
  const holes: Hole[] = h.openings.map((o) => [o.x - o.w / 2, o.x + o.w / 2, g0 + o.y, g0 + o.y + o.h]);
  const vents: number[] = [];
  h.openings.forEach((o, i) => { if (o.part.startsWith('gate')) { holes[i][3] += 0.6; vents.push(i); } });
  if (lod === 0) pierced(s, f, -w, w, g0, g1, z0, holes, flat, true, over > 0);
  else s.quad(f, [-w, g0, z0, w, g0, z0, w, g1, z0, -w, g1, z0], flat, [0.7, 0.7, over ? 0.5 : 1, over ? 0.5 : 1]);
  const inset = lod === 0 ? -0.06 : 0.03; // the frame stands 3 cm before the wall; level with it the two would flicker
  for (const o of h.openings) {
    const shop = o.part.startsWith('shop');
    const window = o.part.startsWith('window');
    // Rooms go into the wall; from some way off a flat picture must do
    if (lod === 1 && shop) s.quad(f, [o.x - 1.2, g0, z0 + 0.03, o.x + 1.2, g0, z0 + 0.03, o.x + 1.2, g0 + 2.5, z0 + 0.03, o.x - 1.2, g0 + 2.5, z0 + 0.03],
      o.part === 'shop_shut' ? { layer: L.SHUTTER, colour: palette[2] } : { layer: L.GOODS, colour: [0.72, 0.7, 0.66] }, null, o.part === 'shop_shut' ? null : goodsUv(o.part));
    else if (lod === 1) flatFront(s, f, o.part, o.x, g0 + o.y, z0 + 0.03, palette[window ? 1 : 2]);
    else s.part(o.part + suffix, f, o.x, g0 + o.y, z0 + (shop || window ? 0 : inset), palette);
  }
  if (lod === 0 && h.kind === 'house' && (h.seed & 3) < 2) { // electricity meter beside the gate
    const o = h.openings[0], x = o.x - o.w / 2 - 0.2;
    if (x > -w + 0.12) s.part('meter', f, x, g0 + 1.35, z0, palette);
  }
  for (const i of vents) {
    const o = h.openings[i];
    if (lod === 0) s.part(i % 2 ? 'vent_a' : 'vent_b', f, o.x, g0 + o.h + 0.05, z0 - 0.05, palette);
    else flatFront(s, f, i % 2 ? 'vent_a' : 'vent_b', o.x, g0 + o.h + 0.05, z0 + 0.025, palette[1]);
  }

  // ---- under the overhang
  if (over) {
    s.quad(f, [-w, g1, z0, w, g1, z0, w, g1, 0, -w, g1, 0], RAW, [0.4, 0.4, 0.62, 0.62]);
    if (lod === 0 && h.kind !== 'shops' && h.kind !== 'flats') for (let i = 0, n = Math.max(2, Math.round((2 * w) / 2.8) + 1); i < n; i++) s.part('bracket', f, -w + 0.12 + ((2 * w - 0.24) * i) / (n - 1), g1 - 0.46, z0, palette);
  }

  // ---- upper floors
  const per = h.kind === 'flats' ? 3 : 2.5;
  const n = Math.max(1, Math.floor((2 * w - 0.4) / per));
  for (let k = 1; k < floors; k++) {
    const y0 = g1 + (k - 1) * STOREY, y1 = y0 + STOREY;
    // The top floor is often not finished yet
    const bare = h.upper === 'raw' || (k === floors - 1 && h.roof.rods && h.kind === 'house');
    const paint = bare ? BLOCK : h.kind === 'flats' && k % 2 ? { layer: L.PLASTER, colour: palette[1] } : front;
    if (h.upper === 'gallery' && !bare) {
      const back = -1.25;
      s.quad(f, [-w, y0 + 0.02, 0, w, y0 + 0.02, 0, w, y0 + 0.02, back, -w, y0 + 0.02, back], LEDGE, [0.8, 0.8, 0.45, 0.45]);
      s.quad(f, [-w, y1 - 0.3, back, w, y1 - 0.3, back, w, y1 - 0.3, 0, -w, y1 - 0.3, 0], RAW, [0.35, 0.35, 0.6, 0.6]);
      s.quad(f, [-w, y0, back, w, y0, back, w, y1, back, -w, y1, back], { layer: L.PLASTER, colour: palette[0] }, [0.6, 0.6, 0.42, 0.42]);
      for (const sx of [-1, 1]) s.quad(f, sx < 0 ? [-w, y0, 0, -w, y0, back, -w, y1, back, -w, y1, 0] : [w, y0, back, w, y0, 0, w, y1, 0, w, y1, back], { layer: L.PLASTER, colour: palette[0] }, [0.7, 0.55, 0.45, 0.6]);
      s.wall(f, -w, w, y1 - 0.42, y1, 0, front);
      const m = Math.max(1, Math.round((2 * w) / 3));
      for (let i = 0; i <= m; i++) { const x = -w + 0.14 + ((2 * w - 0.28) * i) / m; s.box(f, x - 0.13, x + 0.13, y0, y1 - 0.4, -0.27, 0, front, 'bt'); }
      const rails = Math.max(1, Math.round(2 * w - 0.2)), span = (2 * w - 0.2) / rails;
      if (lod === 0) for (let i = 0; i < rails; i++) s.part(h.rail, f, -w + 0.1 + (i + 0.5) * span, y0 + 0.02, -0.13, palette, { sx: span });
      else if (h.rail !== 'rail_a') s.wall(f, -w, w, y0, y0 + 0.95, -0.04, { layer: L.PLASTER, colour: palette[0] });
      flatFront(s, f, 'door_a', 0, y0, back + 0.03, palette[2], 0.55);
      if (2 * w > 5) for (const sx of [-1, 1]) flatFront(s, f, 'window_b', sx * w * 0.6, y0 + 0.9, back + 0.03, palette[1], 0.65);
      continue;
    }
    const name = bare && (h.seed >> k) & 1 ? 'window_hole' : h.window;
    const xs = Array.from({ length: n }, (_, i) => -w + ((i + 0.5) * 2 * w) / n);
    const tall = name === 'window_d' ? 0.9 : 1.2;
    if (lod === 0) {
      pierced(s, f, -w, w, y0, y1, 0, name === 'window_d' ? xs.map((x) => [x - 0.65, x + 0.65, y0 + 1, y0 + 1.9] as Hole) : xs.map((x) => [x - 0.65, x + 0.65, y0 + 1, y0 + 1 + tall] as Hole), paint, false, false);
      for (const x of xs) s.part(name, f, x, y0 + 1, name === 'window_d' ? 0.004 : 0, palette);
      if (!bare && r() < 0.35) s.part('aircon', f, xs[Math.floor(r() * n)] + 1.12, y0 + 0.5, 0, palette);
    } else {
      s.wall(f, -w, w, y0, y1, 0, paint);
      for (const x of xs) flatFront(s, f, name, x, y0 + 1, 0.03, palette[1]);
    }
  }
  if (h.bands && h.upper !== 'raw') for (let k = 0; k < floors; k++) { const y = g1 + k * STOREY; s.box(f, -w - 0.02, w + 0.02, y - 0.12, y + 0.12, -0.02, 0.09, trim, 'f'); }
  else for (let k = 0; k < floors; k++) { const y = g1 + k * STOREY; s.box(f, -w, w, y - 0.2, y, -0.02, 0.02, RAW, 'f'); }

  // ---- sides and back: bare blocks with a ring of concrete at every floor
  const flank = (free: boolean, q: (y0: number, y1: number, p: Paint, a: number[]) => void) => {
    const low = free ? 0.62 : 1;
    q(0, 0.6, side, [low, low, 1, 1]);
    q(0.6, crown, side, [1, 1, 1, 1]);
    if (free && lod === 0 && side.layer !== L.PLASTER) for (let k = 0; k < floors; k++) { const y = g1 + k * STOREY; q(y - 0.22, y, RAW, [1, 1, 1, 1]); }
  };
  let lift = 0;
  const at = () => (lift === 0 ? 0 : 0.012);
  flank(!!(plot.free & 1), (a, b, p, sh) => { lift = p === RAW ? 1 : 0; const x = -w - at(); s.quad(f, [x, a, -d, x, a, a < g1 ? z0 : 0, x, b, a < g1 ? z0 : 0, x, b, -d], p, sh); });
  flank(!!(plot.free & 2), (a, b, p, sh) => { lift = p === RAW ? 1 : 0; const x = w + at(); s.quad(f, [x, a, a < g1 ? z0 : 0, x, a, -d, x, b, -d, x, b, a < g1 ? z0 : 0], p, sh); });
  flank(!!(plot.free & 4), (a, b, p, sh) => { lift = p === RAW ? 1 : 0; const z = -d - at(); s.quad(f, [w, a, z, -w, a, z, -w, b, z, w, b, z], p, sh); });
  if (over) for (const sx of [-1, 1]) { // the cheek of the overhang
    const x = sx * w;
    s.quad(f, sx < 0 ? [x, g1, z0, x, g1, 0, x, crown, 0, x, crown, z0] : [x, g1, 0, x, g1, z0, x, crown, z0, x, crown, 0], side);
  }
  if (lod === 0 && plot.free & 3 && d > 6) {
    const sx = plot.free & 1 ? -1 : 1, sf = frame(f.x + f.rx * sx * w, f.z + f.rz * sx * w, plot.face + (sx * Math.PI) / 2); // looks along the free side
    for (let k = 0; k < floors; k++) {
      const y = g1 + (k - 1) * STOREY;
      s.part('pipe', sf, sx * (d * 0.45), k ? y : 0.0, 0, palette, { sy: k ? 1 : (g1 / 3.15) });
      if (k && r() < 0.6) s.part('window_hole', sf, sx * (d * (0.55 + r() * 0.2)), y + 1.1, 0.17, palette, { sx: 0.6, sy: 0.75 });
    }
    if (r() < 0.6) s.part('meter', sf, sx * (over + 0.8), 1.5, 0, palette);
  }

  // ---- roof
  if (h.kind === 'shed') {
    const iron: Paint = { layer: L.IRON, colour: dye('#d9d3ca') };
    s.quad(f, [-w - 0.15, top - 0.1, 0.35, w + 0.15, top - 0.1, 0.35, w + 0.15, top + 0.35, -d - 0.1, -w - 0.15, top + 0.35, -d - 0.1], iron);
    s.quad(f, [w + 0.15, top - 0.11, 0.35, -w - 0.15, top - 0.11, 0.35, -w - 0.15, top + 0.34, -d - 0.1, w + 0.15, top + 0.34, -d - 0.1], iron, [0.4, 0.4, 0.4, 0.4]);
    return;
  }
  s.quad(f, [-w, top, 0, w, top, 0, w, top, -d, -w, top, -d], ROOF, [0.8, 0.8, 0.8, 0.8]);
  const rim: Paint = h.upper === 'raw' ? BLOCK : { layer: L.PLASTER, colour: palette[0] };
  s.wall(f, -w, w, top, crown, 0, rim);
  const t = 0.15;
  s.quad(f, [w, top, -t, -w, top, -t, -w, crown, -t, w, crown, -t], side, [0.7, 0.7, 1, 1]);
  s.quad(f, [-w, top, -d + t, w, top, -d + t, w, crown, -d + t, -w, crown, -d + t], side, [0.7, 0.7, 1, 1]);
  s.quad(f, [-w + t, top, 0, -w + t, top, -d, -w + t, crown, -d, -w + t, crown, 0], side, [0.7, 0.7, 1, 1]);
  s.quad(f, [w - t, top, -d, w - t, top, 0, w - t, crown, 0, w - t, crown, -d], side, [0.7, 0.7, 1, 1]);
  const cap = h.upper === 'raw' ? RAW : trim, c = crown, o = 0.05;
  s.box(f, -w - o, w + o, c, c + 0.08, -t - o, o, cap, 'b');
  s.box(f, -w - o, w + o, c, c + 0.08, -d - o, -d + t + o, cap, 'b');
  s.box(f, -w - o, -w + t + o, c, c + 0.08, -d + t, -t, cap, 'bnf');
  s.box(f, w - t - o, w + o, c, c + 0.08, -d + t, -t, cap, 'bnf');
  const { roof } = h;
  let high = top;
  if (roof.hut) {
    const x = roof.hut * (w - 1.45), z = -d + 1.6;
    s.box(f, x - 1.25, x + 1.25, top, top + 2.4, z - 1.4, z + 1.4, side, 'b', 0.7);
    s.box(f, x - 1.4, x + 1.4, top + 2.4, top + 2.55, z - 1.55, z + 1.55, RAW, '');
    s.wall(f, x - 0.45, x + 0.45, top, top + 2, z + 1.42, { layer: L.METAL, colour: palette[2] });
    high = top + 2.55;
    if (roof.tank) s.part(roof.tank + suffix, f, x, high, z, palette, { sx: 0.9, sz: 0.9 });
  } else if (roof.tank) s.part(roof.tank + suffix, f, w * 0.5, top, -d * 0.65, palette);
  if (roof.solar) s.part('solar' + suffix, f, -roof.hut * w * 0.3, top, -d * 0.4, palette, { turn: Math.atan2(-f.rz, -f.oz) });
  if (roof.washing && lod === 0) s.part('washing', f, 0, top, -1.6, palette, { sx: Math.min(1, w / 1.9) });
  if (roof.dish && lod === 0) s.part('dish', f, w * 0.6, top + PARAPET, -0.08, palette, { turn: r() * 6 });
  if (roof.rods) for (const sx of [-1, 1]) for (const z of [-0.2, -d + 0.2]) s.part('rods' + suffix, f, sx * (w - 0.2), crown - 0.1, z, palette);

  // ---- signs and shades of shops
  if (h.kind === 'shops' || h.kind === 'flats') {
    h.openings.forEach((q, i) => {
      if (!q.part.startsWith('shop')) return;
      const sign = signFor(q.part, h.sign + i);
      s.part('signboard' + suffix, f, q.x, g0 + 2.62, z0 + 0.02, palette, { sx: 0.93, du: (sign % 2) * 0.5, dv: -(sign >> 1) * 0.125 });
      const v = r();
      if (q.part !== 'shop_shut' && plot.apron > (over ? 2.6 : 1.2) && v < (over ? 0.45 : 0.7)) s.part((v < 0.24 ? 'canopy_tin' : 'canopy_cloth') + suffix, f, q.x, 0.18, 0.02, palette, { sz: Math.min(1, plot.apron / 2.6) });
    });
  }
}

/** Boards in tools/signs.html, two in a row */
function signFor(shop: string, n: number): number {
  const of: Record<string, number[]> = { shop_store: [0, 4, 1, 5], shop_tyres: [3, 7], shop_cloth: [8], shop_kitchen: [2, 9], shop_shut: [6, 1, 10, 11, 7] };
  const list = of[shop] ?? [0];
  return list[n % list.length];
}

function goodsUv(part: string): number[] {
  const k = part === 'shop_tyres' ? 2 : part === 'shop_cloth' ? 3 : 0, u = (k % 2) / 2, v = 0.5 - (k >> 1) / 2;
  return [u, v, u + 0.5, v, u + 0.5, v + 0.5, u, v + 0.5];
}
