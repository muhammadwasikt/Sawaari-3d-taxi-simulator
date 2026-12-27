#!/usr/bin/env node
/**
 * Our streets are canyons: most of the city stands behind the first row of houses. For every place on the streets this
 * works out which pieces of the city can be seen from there at all, whichever way one looks, and writes it to
 * public/assets/cities/seen/<id>.json. Weak devices draw only those. It leans to the side of drawing too much.
 * Run it again when a city file or `GROUP_M` in src/3d/mappedCity.ts has changed; scripts/check-insight.mjs tests it.
 *
 * Usage: node scripts/build-insight.mjs [city ...]
 */
import fs from 'node:fs';
import { EYE_M, PIECE_M, PLACE_M } from '../src/3d/insightRules.mjs';

const DIR = new URL('../public/assets/cities/', import.meta.url);
/** Side of a square of the height map, in metres. */
const GRID_M = 1;
/** From each of the 25 spots of a place. */
const RAYS = 1200;
/**
 * Houses hide as if they were this much thinner on every side. The spots of a place are 5.5 m apart: whoever stands
 * between two of them sees round a corner no further than somebody at a spot round this thinner house.
 */
const THINNER = 3;
/** Lamps, trees, masts and bridges between the houses; tanks and signs on their roofs. */
const LOW_THINGS_M = 14;
const ON_ROOF_M = 16;
/** Things may stand this far over the border of their piece. */
const OVER_M = 26;
const only = process.argv.slice(2);

for (const id of ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']) {
  if (only.length && !only.includes(id)) continue;
  const file = JSON.parse(fs.readFileSync(new URL(`${id}.json`, DIR)));
  // Houses reach over the edge of the map, and they are seen there
  const half = Math.ceil(Math.max(file.half + 60, ...file.buildings.flatMap((b) => b[5].map((v) => Math.abs(v) / 10))) + 20);
  const size = Math.ceil((half * 2) / GRID_M);
  /** Whose houses stand on a metre of ground, and how high: parts of one house may belong to several pieces. */
  const sets = [[]];
  const setOf = new Uint16Array(size * size);
  const known = new Map();
  const joined = (old, piece, height) => {
    const key = `${old}:${piece}:${height}`;
    if (!known.has(key)) {
      const next = sets[old].filter(([p]) => p !== piece);
      next.push([piece, Math.max(height, sets[old].find(([p]) => p === piece)?.[1] ?? 0)]);
      next.sort((a, b) => a[0] - b[0]);
      const name = JSON.stringify(next);
      if (!known.has(name)) known.set(name, sets.push(next) - 1);
      known.set(key, known.get(name));
    }
    return known.get(key);
  };
  let wall = new Float32Array(size * size);
  let inside = wall;
  const from = Math.floor(-half / PIECE_M) - 1;
  const side = Math.floor(half / PIECE_M) + 2 - from;
  const pieceAt = (x, z) => (Math.floor(x / PIECE_M) - from) * side + Math.floor(z / PIECE_M) - from;
  let highest = 0;
  for (const [kind, , height10, underside10, grounded, flat] of file.buildings) {
    const ring = [];
    for (let i = 0; i < flat.length; i += 2) ring.push([flat[i] / 10, flat[i + 1] / 10]);
    const height = height10 / 10;
    highest = Math.max(highest, height + ON_ROOF_M);
    // Kind 5 is a roof on posts
    const solid = grounded === 1 && kind !== 5 && underside10 < 5;
    const piece = pieceAt(...ring[0]);
    const put = (cx, cz, inside) => {
      if (cx < 0 || cz < 0 || cx >= size || cz >= size) return;
      const i = cz * size + cx;
      setOf[i] = joined(setOf[i], piece, height);
      if (inside && solid) wall[i] = Math.max(wall[i], height);
    };
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2));
      for (let k = 0; k <= n; k++) for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) put(Math.floor((a[0] + ((b[0] - a[0]) * k) / n + half) / GRID_M) + ox, Math.floor((a[1] + ((b[1] - a[1]) * k) / n + half) / GRID_M) + oz, false);
    });
    const zs = ring.map((p) => p[1]);
    for (let cz = Math.floor((Math.min(...zs) + half) / GRID_M); cz <= (Math.max(...zs) + half) / GRID_M; cz++) {
      const z = (cz + 0.5) * GRID_M - half;
      const cuts = [];
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        if (a[1] > z !== b[1] > z) cuts.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      });
      cuts.sort((p, q) => p - q);
      for (let i = 0; i + 1 < cuts.length; i += 2) for (let cx = Math.ceil((cuts[i] + half) / GRID_M - 0.5); (cx + 0.5) * GRID_M - half <= cuts[i + 1]; cx++) put(cx, cz, true);
    }
  }
  if (sets.length > 65000) throw new Error('Too many different places');
  for (let round = 0; round < THINNER; round++) {
    const thin = new Float32Array(size * size);
    for (let z = 1; z < size - 1; z++) for (let x = 1; x < size - 1; x++) {
      const i = z * size + x;
      thin[i] = Math.min(wall[i], wall[i - 1], wall[i + 1], wall[i - size], wall[i + size]);
    }
    // Where somebody can stand is told by the houses as they are
    if (round === 0) inside = thin;
    wall = thin;
  }
  const cellOf = (x, z) => {
    const [cx, cz] = [Math.floor((x + half) / GRID_M), Math.floor((z + half) / GRID_M)];
    return cx < 0 || cz < 0 || cx >= size || cz >= size ? -1 : cz * size + cx;
  };
  const look = (x, z, angle, seen) => {
    const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
    /** How steeply one has to look up to get over what stands before. */
    let over = -Infinity;
    let near = 0;
    for (let d = 0.5; ; d += 0.9) {
      const wx = x + dx * d, wz = z + dz * d;
      const cx = Math.floor((wx + half) / GRID_M), cz = Math.floor((wz + half) / GRID_M);
      if (cx < 0 || cz < 0 || cx >= size || cz >= size || over > (highest - EYE_M) / d) return;
      const i = cz * size + cx;
      // What stands low is looked for every four metres: it may stand much further than that over its border
      if (over < (LOW_THINGS_M - EYE_M) / d && d >= near) {
        near = d + 4;
        seen[pieceAt(wx, wz)] = seen[pieceAt(wx + OVER_M, wz)] = seen[pieceAt(wx - OVER_M, wz)] = seen[pieceAt(wx, wz + OVER_M)] = seen[pieceAt(wx, wz - OVER_M)] = 1;
      }
      if (setOf[i]) for (const [piece, height] of sets[setOf[i]]) if (over < (height + ON_ROOF_M - EYE_M) / d) seen[piece] = 1;
      // Not the whole height: roofs have edges and walls step back
      if (wall[i] > 0) over = Math.max(over, (wall[i] - 1 - EYE_M) / d);
    }
  };
  const places = {};
  let [n, sum] = [0, 0];
  const reach = Math.floor((file.half + 60) / PLACE_M);
  const started = Date.now();
  for (let px = -reach - 1; px <= reach; px++) for (let pz = -reach - 1; pz <= reach; pz++) {
    const seen = new Uint8Array(side * side);
    let stood = 0;
    for (let kx = 0; kx <= 4; kx++) for (let kz = 0; kz <= 4; kz++) {
      const [x, z] = [(px + kx / 4) * PLACE_M, (pz + kz / 4) * PLACE_M];
      const i = cellOf(x, z);
      if (i < 0 || inside[i] > 0) continue;
      stood++;
      for (let r = 0; r < RAYS; r++) look(x, z, ((r + ((stood * 7) % 25) / 25) / RAYS) * Math.PI * 2, seen);
    }
    if (stood < 3) continue;
    const bits = Buffer.alloc(Math.ceil((side * side) / 8));
    seen.forEach((on, p) => { if (on) bits[p >> 3] |= 1 << (p & 7); });
    places[`${px},${pz}`] = bits;
    n++;
  }
  // What is seen from the places all round counts as well, for the thinnest gaps
  const out = {};
  for (const key of Object.keys(places)) {
    const [px, pz] = key.split(',').map(Number);
    const all = Buffer.from(places[key]);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) places[`${px + dx},${pz + dz}`]?.forEach((v, i) => { all[i] |= v; });
    for (const v of all) for (let b = v; b; b &= b - 1) sum++;
    out[key] = all.toString('base64').replace(/=+$/, '');
  }
  fs.writeFileSync(new URL(`seen/${id}.json`, DIR), JSON.stringify({ from, side, places: out }));
  console.log(id, `${n} places, ${(sum / n).toFixed(0)} of ${side * side} pieces seen from each, ${Math.round((Date.now() - started) / 1000)} s, ${Math.round(fs.statSync(new URL(`seen/${id}.json`, DIR)).size / 1024)} KB`);
}
