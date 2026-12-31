#!/usr/bin/env node
/**
 * Builds the vehicles in public/assets/models. Everything is generated
 * here; no outside model or texture is used.
 *
 * Usage: node scripts/build-cars.mjs [out-dir] [class ...]
 * Not the rickshaw: `tuk_tuk.glb` and `tuk_tuk_hd.glb` come from scripts/blender/rickshaw and are newer than what this
 * file would write. Name the classes you want, or put those two back afterwards.
 * Needs, outside the game's own dependencies (set TOOLS_DIR to where they are installed):
 *   npm i --no-save meshoptimizer @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions
 *
 * Each car is one smooth body surface. Lamps, glass, grille, doors and panel joints are
 * cut out of that surface, so they sit flush as on a real car. Node and material names
 * are the ones src/3d/vehicleBuilder.ts looks for.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { CLASSES, PAINT } from './cars/classes.mjs';
import { createBody, createGreenhouse } from './cars/shell.mjs';
import { both, clamp, curve, cut, empty, flip, join, lerp, offset, poly, refine, rim, rolled, rrect, shade, solid, take } from './cars/mesh.mjs';
import { BIKES, buildBike } from './cars/bikes.mjs';
import { buildRickshaw } from './cars/rickshaw.mjs';
import { ball, box, floorOf, interior, mirror, rod, steeringWheel, wheel } from './cars/parts.mjs';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const { MeshoptSimplifier, MeshoptEncoder } = await import(need.resolve('meshoptimizer'));
const { Document, NodeIO, VertexLayout } = await import(need.resolve('@gltf-transform/core'));
const { EXTMeshoptCompression, KHRMeshQuantization } = await import(need.resolve('@gltf-transform/extensions'));
const { quantize, reorder } = await import(need.resolve('@gltf-transform/functions'));
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;

const PALETTE = Object.keys(JSON.parse(fs.readFileSync(new URL('../src/3d/vehicles/trimPalette.json', import.meta.url))));
const swatch = (name) => {
  const i = PALETTE.indexOf(name);
  if (i < 0) throw new Error(`No palette colour "${name}"`);
  return [(i + 0.5) / PALETTE.length, 0.5];
};
const JOINT = 0.009;
/** Parts seen only in shadow or through glass, which can be simplified harder. */
const ROUGH = new Set(['underbody', 'cabin', 'headliner', 'seat', 'shirt', 'skin', 'hair', 'lampDark', 'tailHousing', 'blackMatte']);

function buildCar(file, c) {
  const id = file.replace(/_hd$/, '');
  /** node name -> { at, parent, meshes: material -> [{mesh, uv}] } */
  const nodes = new Map();
  const node = (name, parent = 'chassis', at = [0, 0, 0]) => {
    if (!nodes.has(name)) nodes.set(name, { at, parent, meshes: new Map() });
    return nodes.get(name);
  };
  const put = (name, material, mesh, uv = null) => {
    if (!mesh || mesh.t.length === 0) return;
    if (c.hd && material === 'paint_body') mesh = rolled(mesh);
    const m = node(name).meshes;
    if (!m.has(material)) m.set(material, []);
    m.get(material).push({ mesh, uv });
  };
  const trim = (name, colour, mesh) => {
    const [u, v] = swatch(colour);
    put(name, 'trim', mesh, () => [u, v]);
    nodes.get(name).meshes.get('trim').at(-1).colour = colour;
  };

  node('chassis', null);
  if (BIKES[id]) {
    const z = c.wheelbase / 2;
    const corners = c.cart ? [['wheel_fl', 0, 1], ['wheel_rl', 1, -1], ['wheel_rr', -1, -1]] : [['wheel_fl', 0, 1], ['wheel_rl', 0, -1]];
    return finish(buildBike(c, { put, trim, node }), corners, () => c.cart ?? 0, z, null);
  }
  /** What a rickshaw is made of from afar: its thin sheets have two sides, which run into each other when they get few triangles. */
  const distant = {
    paint: (mesh) => distant.sheets.push(mesh), sheets: [],
    trim: (colour, mesh) => distant.trims.push([colour, mesh]), trims: [],
  };
  if (c.kind === 'auto') return finish(buildRickshaw(c, { put, trim, node, distant }), [['wheel_fl', 0, 1], ['wheel_rl', 1, -1], ['wheel_rr', -1, -1]], () => c.track, c.wheelbase / 2, null);

  const L = c.length / 2;
  const half = c.width / 2;
  const axle = c.wheelbase / 2;
  const body = createBody(c);
  const cabin = createGreenhouse(c);
  const g = c.cabin;
  const total = body.plan.total;
  const tailS = (p) => total - Math.abs(p.s);
  const isWall = (p) => p.h <= 1.0001;
  const arch = (p) => Math.min(Math.hypot(p.z - axle, p.y - c.wheelRadius), Math.hypot(p.z + axle, p.y - c.wheelRadius)) - c.archRadius;

  /** Where the driver sits over the front wheels, floor, sill and bulkhead leave room for them. */
  const clearOfWheels = (mesh) => (c.hd && c.door.front > axle - c.archRadius
    ? cut(refine(mesh, 5), (p) => Math.max(arch(p), half - 0.44 - Math.abs(p.x)))[1]
    : mesh);

  node('bumper_front', 'chassis', [0, 0.45, L - 0.15]);
  node('bumper_rear', 'chassis', [0, 0.45, -L + 0.15]);
  node('left_side');
  node('right_side');
  node('hood', 'chassis', [0, body.topAt(0, c.cowl), c.cowl]);

  // ---- Lower body --------------------------------------------------------
  let shell = body.mesh;
  const underCabin = (p) => (p.h > 1.02
    ? (Math.abs(p.x / g.baseHalf) ** g.planFront + Math.abs((p.z - cabin.mid) / ((g.cowl - g.rearBase) / 2)) ** g.planFront) ** (1 / g.planFront) - 0.965
    : 1);
  shell = cut(shell, underCabin)[1];
  const bed = c.bed ? (p) => (p.h > 1.01 ? rrect(0, (c.bed.front - L + 0.1) / 2, c.bed.half, (c.bed.front + L - 0.1) / 2, 0.04)(p.x, p.z) : 1) : null;
  if (bed) shell = cut(shell, bed)[1];
  const archCut = (p) => (isWall(p) && Math.abs(p.x) > half * 0.6 ? arch(p) : 1);
  if (c.hd) {
    // The squares of the shell are far larger than a bend of the arch: finer along its edge, or it comes out ragged
    const [band, others] = cut(shell, (p) => (isWall(p) && Math.abs(p.x) > half * 0.6 ? Math.abs(arch(p)) - 0.02 : 1));
    shell = join(others, refine(band, 1));
  }
  shell = cut(shell, archCut)[1];
  const uncut = shell;
  // Cut out of the shell or put into its holes; the distant model has a shell without holes and joints instead, see `finish`
  const fromShell = new Set();
  const skin = (mesh) => (fromShell.add(mesh), mesh);

  // Dark surface behind the panels, seen only through the joints
  const holes = [];
  const lowEdge = c.bottom[Math.floor(c.bottom.length / 2)][1];
  const skirt = c.cladding ?? 0.045;

  const front = (p) => (isWall(p) && p.z > axle * 0.6 ? 0 : 1);
  const back = (p) => (isWall(p) && p.z < -axle * 0.6 ? 0 : 1);
  const at = (where, shape) => (p) => (where(p) ? 1 : shape(where === front ? Math.abs(p.s) : tailS(p), p.y));

  // Head lamps
  const lampShape = poly(c.lamp, 0.008);
  const lamp = at(front, lampShape);
  holes.push(lamp);
  let lampArea;
  [lampArea, shell] = take(shell, lamp, JOINT);
  for (const sign of [1, -1]) {
    const area = cut(lampArea, (p) => -p.s * sign)[0];
    const beam = sign > 0 ? 'headlight_l' : 'headlight_r';
    const flash = sign > 0 ? 'indicator_l' : 'indicator_r';
    put('bumper_front', 'lens', area);
    trim('bumper_front', 'lampDark', offset(area, -0.05));
    trim('bumper_front', 'lampHousing', rim(area, 0.05));
    const xs = c.lamp.map((p) => p[0]);
    const [s0, s1] = [Math.min(...xs), Math.max(...xs)];
    const yMid = (s) => {
      const ys = [];
      for (let y = c.lamp[0][1] - 0.1; y < c.lamp[0][1] + 0.5; y += 0.004) if (lampShape(s, y) < 0) ys.push(y);
      return ys.length ? [(ys[0] + ys.at(-1)) / 2, (ys.at(-1) - ys[0]) / 2] : [c.lamp[0][1], 0.03];
    };
    // Light guide along the lower edge, amber at the outer end
    const guide = cut(cut(area, (p) => lampShape(Math.abs(p.s), p.y) + 0.007)[0], (p) => -(lampShape(Math.abs(p.s), p.y) + 0.019))[0];
    const lower = cut(guide, (p) => p.y - yMid(clamp(Math.abs(p.s), s0 + 0.02, s1 - 0.03))[0])[0];
    const [day, turn] = cut(lower, (p) => Math.abs(p.s) - lerp(s0, s1, 0.72));
    put('bumper_front', beam, offset(day, -0.012));
    put('bumper_front', flash, offset(turn, -0.012));
    for (const k of c.roundLamps ? [0.45] : [0.26, 0.52]) {
      const s = lerp(s0, s1, k);
      const [y, hh] = yMid(s);
      const r = c.roundLamps ? hh * 0.8 : clamp(hh * 0.86, 0.018, 0.042);
      const [x, py, z] = body.end(s, y, true);
      const px = x * sign * 0.985;
      if (!c.squareLamps) trim('bumper_front', 'chrome', solid(new THREE.TorusGeometry(r * 1.12, r * 0.13, 6, 18), { at: [px, py, z - 0.03] }));
      if (c.squareLamps) put('bumper_front', beam, box(r * 1.9, r * 1.5, 0.03, 0.012, { at: [px, py, z - 0.035] }));
      else put('bumper_front', beam, solid(new THREE.SphereGeometry(r, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), { at: [px, py, z - 0.045], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.55] }));
    }
  }

  // Grille and lower intake: a recess with bars that follow the nose
  for (const part of [c.grille, c.intake, c.slots]) {
    if (!part) continue;
    const bars = part.bars ?? 2;
    const shape = part.points ? poly(part.points, 0.012) : rrect(0, part.y, part.w, part.h, Math.min(0.035, part.h * 0.7));
    const hole = at(front, shape);
    holes.push(hole);
    let area;
    [area, shell] = take(shell, hole);
    const frame = cut(area, (p) => -(shape(Math.abs(p.s), p.y) + 0.011));
    trim('bumper_front', part === c.grille && (part.pattern !== 'mesh' || part.framed) ? 'chrome' : 'blackGloss', frame[0]);
    const inner = frame[1];
    const deep = c.hd ? 0.085 : 0.045;
    trim('bumper_front', 'underbody', offset(inner, -deep));
    trim('bumper_front', 'blackMatte', rim(inner, deep));
    if (part === c.slots) continue;
    const diagonal = (v) => Math.abs(((((v / 0.046) % 1) + 1) % 1) - 0.5) * 0.046;
    const wave = part.pattern === 'wave'
      ? (p) => Math.abs((((Math.abs(p.s) + 0.007 * Math.sin(p.y * 62) + 0.05) / 0.03) % 1) - 0.5) * 0.03 - 0.0065
      : part.pattern === 'mesh'
      ? (p) => Math.min(diagonal(p.s + p.y), diagonal(p.s - p.y)) - 0.0045
      : part.upright
      ? (p) => Math.abs((((Math.abs(p.s) + 0.03) / 0.115) % 1) - 0.5) * 0.115 - 0.036
      : (p) => Math.abs((((p.y - part.y + part.h) / ((part.h * 2) / bars)) % 1) - 0.5) * ((part.h * 2) / bars) - Math.min(0.011, (part.h * 0.55) / bars);
    const slats = cut(refine(inner, part.pattern ? 3 : 2), wave)[0];
    trim('bumper_front', part.upright || part.pattern === 'mesh' ? 'plastic' : 'chrome', offset(slats, -0.014));
    if (part.pattern !== 'mesh') trim('bumper_front', 'plastic', rim(offset(slats, -0.014), part.pattern ? 0.008 : 0.014));
  }

  // One gloss black panel across the lower face; the beams sit behind it
  if (c.mask) {
    const shape = poly(c.mask.points, 0.03);
    const hole = at(front, shape);
    holes.push(hole);
    let area;
    [area, shell] = take(shell, hole);
    if (c.lamp2) [, area] = cut(area, at(front, poly(c.lamp2.points, 0.01)));
    trim('bumper_front', 'blackGloss', offset(area, -0.006));
    trim('bumper_front', 'blackMatte', rim(area, 0.03));
  }

  // Dark pocket below a slim upper lamp, with the main beam in it
  if (c.lamp2) {
    const shape = poly(c.lamp2.points, 0.01);
    const pocket = at(front, shape);
    holes.push(pocket);
    let area;
    [area, shell] = c.mask ? [cut(uncut, pocket)[0], shell] : take(shell, pocket, JOINT);
    put('bumper_front', 'lens', area);
    trim('bumper_front', 'lampDark', offset(area, -0.05));
    trim('bumper_front', 'blackGloss', rim(area, 0.05));
    for (const sign of [1, -1]) for (const s of c.lamp2.beams) {
      const [x, y, z] = body.end(s, c.lamp2.y, true);
      trim('bumper_front', 'chrome', solid(new THREE.TorusGeometry(0.036, 0.004, 6, 18), { at: [x * sign * 0.985, y, z - 0.03] }));
      put('bumper_front', sign > 0 ? 'headlight_l' : 'headlight_r', solid(new THREE.SphereGeometry(0.031, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), { at: [x * sign * 0.985, y, z - 0.045], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.55] }));
    }
  }
  // Round fog lamps in the bumper corners
  if (c.fog) {
    const [fs, fy, fr] = c.fog;
    const pod = at(front, (s, y) => Math.hypot(s - fs, y - fy) - fr);
    holes.push(pod);
    // A finer patch keeps the small circle round
    const [patch, around] = cut(shell, at(front, rrect(fs, fy, fr * 1.4, fr * 1.4)));
    const [area, left] = cut(refine(patch, 2), pod);
    shell = join(around, left);
    const [ring, glass] = cut(area, (p) => fr * 0.72 - Math.hypot(Math.abs(p.s) - fs, p.y - fy));
    trim('bumper_front', 'blackGloss', ring);
    put('bumper_front', 'lens', glass);
    trim('bumper_front', 'lampHousing', offset(glass, -0.025));
    trim('bumper_front', 'chrome', rim(glass, 0.025));
  }

  // Tail lamps
  const tailShape = poly(c.tail, 0.008);
  const tail = at(back, tailShape);
  holes.push(tail);
  let tailArea;
  [tailArea, shell] = take(shell, tail, JOINT);
  const ts = c.tail.map((p) => p[0]), ty = c.tail.map((p) => p[1]);
  const [t0, t1] = [Math.min(...ts), Math.max(...ts)];
  const [y0, y1] = [Math.min(...ty), Math.max(...ty)];
  const tall = y1 - y0 > t1 - t0;
  put('body_lamps', c.hd ? 'lens_red' : 'lens', tailArea);
  // A box behind the cover, deep enough to look into
  const deepLamp = c.hd ? 0.075 : 0.04;
  trim('body_lamps', c.hd ? 'lampDark' : 'tailHousing', offset(tailArea, -deepLamp));
  trim('body_lamps', c.hd ? 'blackGloss' : 'tailHousing', rim(tailArea, deepLamp));
  {
    const d = (p) => tailShape(tailS(p), p.y);
    const [ring, core] = cut(cut(refine(tailArea, 1), (p) => d(p) + 0.006)[0], (p) => -(d(p) + 0.025));
    if (c.hd) {
      // A light guide that stands free along the edge, with sides of its own
      put('body_lamps', 'taillight', offset(ring, -0.014));
      put('body_lamps', 'taillight', rim(offset(ring, -0.014), 0.02));
    } else put('body_lamps', 'taillight', offset(ring, -0.012));
    const field = cut(core, (p) => d(p) + 0.031)[0];
    // Across a wide lamp: reverse, brake, indicator. A tall lamp stacks them.
    const along = tall ? (p) => (p.y - y0) / (y1 - y0) : (p) => (tailS(p) - t0) / (t1 - t0);
    const [low, rest] = cut(field, (p) => (along(p) - 0.24) * 0.2);
    const [mid, high] = cut(rest, (p) => (along(p) - 0.7) * 0.2);
    put('body_lamps', 'reverselight', offset(cut(low, (p) => Math.max((along(p) - 0.21) * 0.2, tall ? -1 : p.y - lerp(y0, y1, 0.52)))[0], c.hd ? -0.042 : -0.016));
    // Fine ribs in the brake lamp catch the light like moulded optics
    mid.v.forEach((v) => { v[7] = Math.min(v[7], 1); });
    const fine = c.hd ? mid : refine(mid, 1);
    const step = c.hd ? 0.034 : 0.022;
    const rib = (p) => Math.abs((((tall ? p.y : tailS(p)) / step) % 1) - 0.5) * step - step * 0.386;
    const ribs = cut(cut(fine, (p) => (0.29 - along(p)) * 0.2)[0], rib)[0];
    if (c.hd) {
      // Steps of a reflector: every rib is a bar with sides, before a dark ground
      put('body_lamps', 'brakelight', offset(ribs, -0.036));
      put('body_lamps', 'brakelight', rim(offset(ribs, -0.036), 0.016));
      // Walls between the chambers
      for (const k of [0.255, 0.71]) trim('body_lamps', 'alloy', rim(offset(cut(field, (p) => (Math.abs(along(p) - k) - 0.008) * 0.2)[0], -0.026), 0.045));
      for (const k of [0.255, 0.71]) trim('body_lamps', 'alloy', offset(cut(field, (p) => (Math.abs(along(p) - k) - 0.008) * 0.2)[0], -0.026));
    } else put('body_lamps', 'brakelight', offset(ribs, -0.016));
    const amber = cut(high, (p) => (0.72 - along(p)) * 0.2)[0];
    put('body_lamps', 'indicator_l', offset(cut(amber, (p) => -p.s)[0], c.hd ? -0.038 : -0.016));
    put('body_lamps', 'indicator_r', offset(cut(amber, (p) => p.s)[0], c.hd ? -0.038 : -0.016));
  }

  // Number plate recess at the back, reflectors in the bumper
  const plateHole = c.plateX
    ? (p) => (p.x > 0 ? at(back, rrect(c.plateX, c.plateRear, 0.25, 0.062, 0.012))(p) : 1)
    : at(back, rrect(0, c.plateRear, 0.28, 0.065, 0.012));
  holes.push(plateHole);
  let plateArea;
  [plateArea, shell] = take(shell, plateHole);
  trim('body_lamps', 'plastic', offset(plateArea, -0.018));
  trim('body_lamps', 'blackMatte', rim(plateArea, 0.018));

  // Bonnet
  let hood;
  [hood, shell] = take(shell, (p) => Math.max(1.07 - p.h, c.cowl + 0.04 - p.z), JOINT);
  if (!c.bus && !c.box) put('hood', 'paint_body', skin(hood));
  else shell = join(shell, hood);
  // Drain panel between bonnet and windscreen
  let cowlPanel;
  [cowlPanel, shell] = cut(shell, (p) => Math.max(1.1 - p.h, p.z - c.cowl - 0.06, g.cowl - 0.3 - p.z));
  trim('chassis', 'plastic', cowlPanel);

  // Dark skirt along the bottom, then the bumpers
  const bumpers = [
    ['bumper_front', (p) => Math.max(axle + c.archRadius * 0.62 - p.z, Math.min(p.y - c.bumperY, Math.max(Math.abs(p.s) - c.lamp[0][0] - 0.02, p.h - 1.07)))],
    ['bumper_rear', (p) => Math.max(p.z + axle + c.archRadius * 0.62, p.y - c.rearBumperY)],
  ];
  const reflect = at(back, rrect(Math.min(0.74, half * 0.8), c.rearBumperY - 0.13, 0.07, 0.013, 0.008));
  const valance = (p) => p.y - (lowEdge + (c.valance ?? 0.1) + (c.diffuser ?? 0.13) * clamp((0.68 * half - Math.abs(p.x)) / 0.1, 0, 1) * (p.z < 0 ? 1 : 0));
  for (const [name, area] of bumpers) {
    let bumper;
    [bumper, shell] = take(shell, area, JOINT);
    const [dark, painted] = cut(bumper, valance);
    if (c.skid) {
      const [plate, rest] = cut(dark, (p) => Math.abs(p.x) - 0.5 * half + (p.y - lowEdge) * 0.5);
      trim(name, 'alloy', plate);
      trim(name, 'plastic', rest);
    } else trim(name, 'plastic', dark);
    if (name === 'bumper_rear') {
      let [red, rest] = cut(painted, reflect);
      if (c.hd) {
        // Smaller than the squares of the shell, so these are made finer around it first
        const [near, others] = cut(painted, at(back, rrect(Math.min(0.74, half * 0.8), c.rearBumperY - 0.13, 0.1, 0.04, 0.01)));
        [red, rest] = cut(refine(near, 3), reflect);
        rest = join(others, rest);
      }
      trim(name, 'reflector', red);
      put(name, 'paint_body', skin(rest));
    } else put(name, 'paint_body', skin(painted));
  }
  let sill;
  [sill, shell] = cut(shell, (p) => (isWall(p) ? p.y - lowEdge - skirt : 1));
  trim('chassis', 'plastic', skin(sill));

  // Boot lid or tailgate joint
  const lid = (p) => (isWall(p)
    ? (back(p) ? 1 : Math.max(tailS(p) - c.lid.w, c.lid.y - p.y))
    : Math.max(Math.abs(p.x) - c.lid.w, p.z - g.rearBase - 0.1));
  let rearSkin = null;
  if (!c.box && !c.module) {
    const [panel, rest] = take(shell, lid, JOINT);
    const halves = c.twinRear ? cut(panel, (p) => 0.0045 - Math.abs(p.x))[0] : panel;
    if (c.rearDoors) {
      rearSkin = halves;
      shell = rest;
    } else shell = join(rest, halves);
  }

  // Doors. The rear right one and the driver's are separate, hinged parts.
  const doorShape = (z0, z1) => {
    const low = lowEdge + skirt + 0.012;
    const lean = z1 < c.door.split - 0.3 && !c.bus ? 0.13 : 0;
    const area = poly([[z0 - 0.03, low + 0.03], [z1 + 0.03, low + 0.03], [z1 + 0.03, g.base + 0.05], [z1 + 0.03 + lean, 4], [z0 - 0.03, 4]], 0.03);
    return (p) => Math.max(area(p.z, p.y), c.archRadius + 0.045 - (arch(p) + c.archRadius));
  };
  const onFlank = (d, sign) => (p) => (Math.sign(p.s) === sign && Math.abs(p.x) > half * 0.5 && (p.h <= (c.twoDoor ? 1.5 : 1.09) || p.h > 2) ? d(p) : 1);
  const frontDoor = doorShape(c.door.front, c.door.split);
  const rearDoor = doorShape(c.door.mid ?? c.door.split, c.door.rear);
  const opening = c.box || c.bus ? null : c.twoDoor ? frontDoor : rearDoor;
  const hinged = opening ? [
    { name: 'door_rr', group: 'right_side', sign: -1, shape: opening, z: c.twoDoor ? c.door.front : (c.door.mid ?? c.door.split) },
    { name: 'door_fl', group: 'left_side', sign: 1, shape: frontDoor, z: c.door.front },
  ] : [];
  for (const d of hinged) node(d.name, d.group, [d.sign * (body.flank(d.z, c.rearBumperY)[0] - 0.03), 0, d.z - 0.01]);
  if (!c.box) for (const sign of [1, -1]) for (const d of c.twoDoor ? [frontDoor] : [frontDoor, rearDoor]) {
    const [panel, rest] = take(shell, onFlank(d, sign), JOINT);
    const own = hinged.find((o) => o.sign === sign && o.shape === d);
    if (own) {
      own.skin = panel;
      shell = rest;
    } else shell = join(rest, panel);
  }
  put('body_hull', 'paint_body', skin(shell));
  const rearZ = body.end(0, 1, false)[2];
  if (c.rearDoors) {
    holes.push(lid);
    for (const [name, s] of [['rear_door_l', 1], ['rear_door_r', -1]]) {
      node(name, 'chassis', [s * (c.lid.w - 0.01), 0, rearZ + 0.03]);
      if (c.ambulance) {
        // One solid painted panel from the step to the roof, with a small frosted window, a rubber seal, hinges and a handle
        const [w, y0, y1, t] = [c.lid.w + 0.012, c.lid.y - 0.01, c.rearTop, 0.045];
        const [x, y, z] = [s * (w / 2 + 0.002), (y0 + y1) / 2, rearZ + t / 2 - 0.02];
        const back = z - t / 2, inside = z + t / 2;
        put(name, 'paint_body', box(w - 0.004, y1 - y0, t, 0.01, { at: [x, y, z] }));
        trim(name, 'blackMatte', box(w - 0.05, y1 - y0 - 0.05, 0.012, 0.003, { at: [x, y, inside + 0.004] }));
        trim(name, 'white', box(w - 0.09, y1 - y0 - 0.09, 0.014, 0.004, { at: [x, y, inside + 0.007] }));
        const pane = y1 - 0.4;
        for (const [face, k] of [[back, -1], [inside + 0.013, 1]]) {
          trim(name, 'blackGloss', box(0.46, 0.41, 0.012, 0.004, { at: [x, pane, face] }));
          trim(name, 'steel', box(0.4, 0.35, 0.012, 0.004, { at: [x, pane, face + k * 0.004] }));
        }
        trim(name, 'red', box(w - 0.004, 0.1, 0.004, 0.001, { at: [x, 0.812, back - 0.0005] }));
        for (const h of [y0 + 0.2, y, y1 - 0.2]) trim(name, 'steel', box(0.07, 0.09, 0.022, 0.005, { at: [s * (w - 0.03), h, back - 0.004] }));
        trim(name, 'chrome', box(0.03, 0.24, 0.03, 0.008, { at: [s * 0.075, 1.12, back - 0.012] }));
        trim(name, 'steel', box(0.022, y1 - y0 - 0.2, 0.02, 0.005, { at: [s * 0.05, y, inside + 0.02] }));
        const width = 0.98;
        put(name, 'livery_nose', solid(new THREE.PlaneGeometry(width / 2 - 0.004, 0.2), { at: [s * (width / 4 + 0.002), 1.4, back - 0.003], turn: [0, Math.PI, 0] }), (v) => [0.5 - v[0] / width, (v[1] - 1.3) / 0.2]);
        // Black frame of the opening, which closes the gap to the rounded corners of the body
        trim('chassis', 'blackMatte', box(0.05, y1 - y0, 0.14, 0.004, { at: [s * (w + 0.008), y, rearZ + 0.08] }));
        if (s > 0) trim('chassis', 'blackMatte', join(box(w * 2 + 0.06, 0.05, 0.14, 0.004, { at: [0, y1 + 0.012, rearZ + 0.08] }), box(w * 2 + 0.06, 0.05, 0.14, 0.004, { at: [0, y0 - 0.012, rearZ + 0.08] })));
        continue;
      }
      const leaf = cut(rearSkin, (p) => -p.x * s)[0];
      put(name, 'paint_body', leaf);
      trim(name, 'cabin', flip(offset(leaf, -0.04)));
      trim(name, 'blackMatte', rim(leaf, 0.04, true));
    }
  }
  for (const { name, sign, shape, skin: panel } of hinged) {
    holes.push(onFlank(shape, sign));
    put(name, 'paint_body', skin(panel));
    trim(name, 'seat', flip(offset(panel, -0.05)));
    trim(name, 'blackMatte', rim(panel, 0.05, true));
  }

  // What one sees of the body from inside: the lining of the walls. Without it one looks through an
  // open door straight out through the other side
  const closed = !c.bus && !c.box;
  const wallsEnd = Math.max(-axle + 0.05, c.ward ? c.ward.front : c.module ? c.module.front - 0.1 : c.seats.at(-1) - (c.bed ? 0.4 : 0.62));
  if (!closed) {
    const walls = cut(uncut, (p) => (Math.abs(p.x) > half * 0.5 && p.h < 1.25 ? Math.max(p.z - c.cowl, (c.bus ? -L + 0.2 : g.rearBase - 0.05) - p.z) : 1))[0];
    trim('chassis', 'seat', flip(offset(walls, -0.055)));
  }
  if (closed) {
    let walls = cut(uncut, (p) => (Math.abs(p.x) > half * 0.5 && p.h < 1.25 ? Math.max(p.z - c.door.front - 0.12, wallsEnd - p.z) : 1))[0];
    for (const { shape, sign } of hinged) walls = cut(walls, onFlank(shape, sign))[1];
    trim('chassis', 'seat', flip(offset(walls, -0.055)));
    // Sill between the floor and the skirt, with a scuff plate
    const floor = floorOf(c);
    const y0 = lowEdge + 0.05, y1 = floor + 0.06;
    const [z0, z1] = [c.door.front - 0.03, (c.twoDoor ? c.door.split : c.door.rear) + 0.06];
    const out = Math.min(body.flank(z0, y0 + 0.05)[0], body.flank(z1, y0 + 0.05)[0]) - 0.035;
    for (const s of [1, -1]) {
      trim('chassis', 'cabin', clearOfWheels(box(0.2, y1 - y0 + 0.02, z0 - z1, 0.012, { at: [s * (out - 0.1), (y0 + y1) / 2, (z0 + z1) / 2] })));
      trim('chassis', 'steel', clearOfWheels(box(0.07, 0.006, (z0 - z1) * 0.7, 0.002, { at: [s * (out - 0.045), y1 + 0.012, (z0 + z1) / 2] })));
    }
    // A pickup's cab has a back wall
    if (c.bed) trim('chassis', 'cabin', box(half * 1.86, c.top[0][1] - y0, 0.03, 0.006, { at: [0, (c.top[0][1] + y0) / 2, wallsEnd + 0.02] }));
    // Bulkhead before the feet
    const top = c.top[Math.floor(c.top.length / 2)][1] - 0.06;
    trim('chassis', 'cabin', clearOfWheels(box(half * 1.86, top - y0, 0.03, 0.006, { at: [0, (top + y0) / 2, axle - 0.05 > c.seats[0] + 0.7 ? Math.min(z0 + 0.12, axle - 0.05) : z0 + 0.12] })));
    trim('chassis', 'seat', clearOfWheels(box(out * 2 - 0.3, 0.02, z0 - wallsEnd, 0.004, { at: [0, floor + 0.012, (z0 + wallsEnd) / 2] })));
  }

  let inner = uncut;
  for (const h of holes) inner = cut(inner, h)[1];
  // Shallow in the finer bodies: looked at along the bonnet, a deep joint is hidden for a stretch and then not, and breaks up into dots
  put('chassis', 'seam', offset(inner, c.hd ? -0.006 : -0.022));
  const floorLow = lowEdge + 0.03;
  // The floor pan has the outline of the body, so that no corner of it sticks out under a round bumper
  {
    const low = curve(c.bottom);
    const pan = empty();
    const [in1, in2, up] = c.hd ? [0.8, 0.84, 0.07] : [0.86, 0.9, 0.035];
    for (const p of body.plan.points) for (const s of [1, -1]) pan.v.push([s * p.x * half * in1, Math.max(floorLow, low(p.z) + up), p.z * L * in2, 0, -1, 0, 0, 0]);
    for (let i = 0; i < body.plan.points.length - 1; i++) pan.t.push([i * 2, i * 2 + 2, i * 2 + 3], [i * 2, i * 2 + 3, i * 2 + 1]);
    const [A, B, C] = pan.t[Math.floor(pan.t.length / 2)].map((i) => pan.v[i]);
    const down = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]) < 0 ? pan : { v: pan.v, t: pan.t.map(([a, b, d]) => [a, d, b]) };
    trim('chassis', 'underbody', both(down));
  }

  // Wheel arches: a painted lip that turns inwards and a dark tub
  for (const zc of [axle, -axle]) for (const sign of [1, -1]) {
    const lip = empty(), tub = empty();
    const N = 30;
    for (let i = 0; i <= N; i++) {
      const a = lerp(-0.42, Math.PI + 0.42, i / N);
      const y = c.wheelRadius + Math.sin(a) * c.archRadius, z = zc + Math.cos(a) * c.archRadius;
      const x = body.flank(z, Math.max(y, lowEdge + 0.005))[0];
      const n = [0, -Math.sin(a), -Math.cos(a)];
      for (const [m, d0, d1] of [[lip, 0.001, 0.045], [tub, 0.045, 0.42]]) {
        m.v.push([(x - d0) * sign, y, z, ...n, 0, 0], [(x - d1) * sign, y, z, ...n, 0, 0]);
        // The lip ends with the body; further down it would hang in the air
        if (i < N && Math.min(y, c.wheelRadius + Math.sin(lerp(-0.42, Math.PI + 0.42, (i + 1) / N)) * c.archRadius) > (m === lip ? body.low(z) + 0.004 : 0)) {
          const k = i * 2;
          m.t.push(...(sign > 0 ? [[k, k + 1, k + 3], [k, k + 3, k + 2]] : [[k, k + 3, k + 1], [k, k + 2, k + 3]]));
        }
      }
    }
    if (c.archTrim) trim('chassis', 'plastic', both(lip));
    else put('chassis', 'paint_body', skin(both(lip)));
    trim('chassis', 'underbody', both(tub));
    trim('chassis', 'underbody', both(solid(new THREE.CircleGeometry(c.archRadius, 24), { at: [sign * (half - 0.4), c.wheelRadius, zc], turn: [0, (sign * Math.PI) / 2, 0] })));
  }
  if (c.archTrim) {
    const [flares] = cut(uncut, (p) => (isWall(p) && Math.abs(p.x) > half * 0.6 ? arch(p) - 0.055 : 1));
    trim('chassis', 'plastic', join(offset(flares, 0.012), rim(offset(flares, 0.012), 0.012, true)));
  }

  // ---- Greenhouse ----------------------------------------------------------
  const roofOf = cabin.roof(0);
  const height = roofOf - g.base;
  const { frontCorner, rearCorner, total: cabinTotal } = cabin.plan;
  const endOfGlass = (() => {
    const zn = (c.dloEnd - cabin.mid) / ((g.cowl - g.rearBase) / 2);
    return cabin.plan.points.reduce((best, p) => (Math.abs(p.z - zn) < Math.abs(best.z - zn) && p.x > 0.5 ? p : best), cabin.plan.points[Math.floor(cabin.plan.points.length / 2)]).s;
  })();
  const above = (p, d) => body.topAt(p.x, p.z) + d - p.y;
  const round = (a, b, r) => (a > -r && b > -r ? Math.hypot(a + r, b + r) - r : Math.max(a, b));
  const pillarF = c.bus || c.box ? 0.03 : 0.035;
  const windscreen = (p) => (isWall(p) && p.z > cabin.mid ? round(Math.abs(p.s) - frontCorner + pillarF, Math.max(above(p, 0.012), (p.h - 0.925) * height), 0.05) : 1);
  const rearGlass = (p) => (isWall(p) && p.z < cabin.mid && !c.box && !c.module && !c.ambulance
    ? round(cabinTotal - Math.abs(p.s) - rearCorner + 0.07, Math.max(above(p, 0.03), (c.glassRear - p.h) * height, (p.h - 0.9) * height), 0.05)
    : 1);
  const sideGlass = (p) => (isWall(p)
    ? round(Math.max(frontCorner + 0.055 - Math.abs(p.s), Math.abs(p.s) - endOfGlass, (c.closedFrom ?? -99) - p.z), Math.max(above(p, 0.03), (p.h - 0.88) * height), 0.045)
    : 1);
  let house = cut(cabin.mesh, (p) => (isWall(p) ? p.y - (body.topAt(p.x, p.z) - 0.04) : 1))[1];
  const housePlain = house;
  const rearUpper = c.rearDoors && ((p) => (isWall(p) && p.z < cabin.mid ? Math.max(cabinTotal - Math.abs(p.s) - c.lid.w + 0.02, c.rearTop ? p.y - c.rearTop : (p.h - 0.93) * height) : 1));
  let rearTop = null;
  if (rearUpper) [rearTop, house] = take(house, rearUpper, JOINT);
  for (const d of hinged) {
    d.upper = (p) => (Math.sign(p.s) === d.sign && isWall(p) ? Math.max(d.shape({ ...p, y: Math.max(p.y, g.base + 0.06) }), (p.h - 0.925) * height, frontCorner + 0.03 - Math.abs(p.s), Math.abs(p.s) - endOfGlass - 0.05) : 1);
    // A coupe has doors without a frame: the pane alone goes with them
    if (c.twoDoor && !c.ambulance) d.upper = (p) => (Math.sign(p.s) === d.sign && isWall(p) ? round(Math.max(frontCorner + 0.069 - Math.abs(p.s), c.pillars[0] + 0.042 - p.z), (p.h - 0.88) * height + 0.014, 0.045) : 1);
    [d.top, house] = take(house, d.upper, JOINT);
  }
  const glaze = (mesh, target) => {
    let rest = mesh;
    for (const [d, pillars] of [[windscreen, []], [rearGlass, c.twinRear ? ['x'] : []], [sideGlass, c.extraPillar ? [...c.pillars, c.door.rear] : c.pillars]]) {
      let area;
      [area, rest] = cut(rest, d);
      const [pane, surround] = cut(area, (p) => {
        let e = d(p) + (d === sideGlass ? 0.014 : 0.024);
        for (const at of pillars) e = Math.max(e, at === 'x' ? 0.03 - Math.abs(p.x) : 0.042 - Math.abs(p.z - at));
        return e;
      });
      // The front side windows can be let down into the door
      let fixed = pane;
      const own = target === 'door_fl' ? 'pane_drv' : c.twoDoor ? (target === 'door_rr' ? 'pane_kerb' : null) : target === 'chassis' ? 'pane_kerb' : null;
      if (d === sideGlass && closed && own) {
        const s = own === 'pane_drv' ? 1 : -1;
        let slides;
        [slides, fixed] = cut(pane, (p) => Math.max(c.pillars[0] - p.z, -p.x * s));
        const ys = slides.v.map((v) => v[1]), zs = slides.v.map((v) => v[2]);
        const [low, high] = [Math.min(...ys), Math.max(...ys)];
        const xOf = (y) => Math.max(...slides.v.filter((v) => Math.abs(v[1] - y) < 0.05).map((v) => Math.abs(v[0])));
        const [below, above] = [xOf(low), xOf(high)];
        node(own, target, [s * below, low, (Math.min(...zs) + Math.max(...zs)) / 2]).extras = { slide: high - low + 0.02, lean: Math.atan2(below - above, high - low) };
        put(own, 'glass_tinted', skin(slides));
        put(own, 'glass_inner', flip(offset(slides, -0.004)));
        trim(own, 'blackMatte', rim(slides, 0.004, true));
      }
      put(target, 'glass_tinted', skin(fixed));
      // From inside one sees a pane as well, only lighter
      put(target, 'glass_inner', flip(offset(fixed, -0.004)));
      if (d === windscreen) {
        // Same curve as the glass; the game shows it when the screen is broken
        const y0 = Math.min(...pane.v.map((v) => v[1])), y1 = Math.max(...pane.v.map((v) => v[1]));
        put('windscreen_crack', 'crack', offset(pane, 0.004), (v) => [0.5 + v[0] / (g.baseHalf * 1.9), (v[1] - y0) / (y1 - y0)]);
      }
      trim(target, 'blackGloss', skin(surround));
      // Pillars and frames have an inner side as well
      trim(target, 'cabin', flip(offset(surround, -0.014)));
      // and between the two an edge, or one looks behind the outer sheet from the side
      trim(target, 'blackMatte', rim(surround, 0.014, true));
    }
    return rest;
  };
  const roofPaint = glaze(house, 'chassis');
  if (c.blackRoof) trim('chassis', 'blackGloss', skin(roofPaint));
  else put('roof_cap', 'paint_body', skin(roofPaint));
  let lining = housePlain;
  for (const d of [windscreen, rearGlass, sideGlass, ...hinged.map((d) => d.upper), ...(rearUpper ? [rearUpper] : [])]) lining = cut(lining, d)[1];
  if (c.ambulance) {
    // White walls where the patient rides
    const [ward, front] = cut(lining, (p) => p.z - c.ward.front);
    trim('chassis', 'white', flip(offset(ward, -0.03)));
    lining = front;
  }
  trim('chassis', 'headliner', flip(offset(lining, -0.03)));
  if (rearTop && !c.ambulance) for (const [name, s] of [['rear_door_l', 1], ['rear_door_r', -1]]) {
    const leaf = cut(cut(rearTop, (p) => -p.x * s)[0], (p) => 0.0045 - Math.abs(p.x))[0];
    put(name, 'paint_body', glaze(leaf, name));
    trim(name, 'cabin', flip(offset(cut(leaf, rearGlass)[1], -0.03)));
  }
  for (const { name, top } of hinged) {
    const frame = glaze(top, name);
    if (c.blackRoof) trim(name, 'blackGloss', skin(frame));
    else put(name, 'paint_body', skin(frame));
    trim(name, 'cabin', flip(offset(cut(top, sideGlass)[1], -0.03)));
    trim(name, 'blackMatte', rim(cut(top, sideGlass)[1], 0.03, true));
  }
  // The distant model: one closed skin, and everything on it laid on top. Nothing gapes, however few triangles it has
  const patches = [];
  {
    const lay = (colour, mesh, area, out = 0.012) => {
      const [piece] = cut(mesh, area);
      if (piece.t.length) patches.push([colour, offset(piece, out)]);
    };
    const wide = (shape, by) => (p) => shape(p) - by;
    for (const part of [c.grille, c.intake]) if (part) lay('plastic', uncut, at(front, part.points ? poly(part.points, 0.012) : rrect(0, part.y, part.w, part.h, Math.min(0.035, part.h * 0.7))));
    if (c.mask) lay('blackGloss', uncut, at(front, poly(c.mask.points, 0.03)), 0.01);
    lay('farHeadlamp', uncut, wide(lamp, 0.004), 0.014);
    if (c.lamp2) for (const sign of [1, -1]) for (const s of c.lamp2.beams) lay('farHeadlamp', uncut, at(front, (u, y) => Math.hypot(u - s, y - c.lamp2.y) - 0.045), 0.018);
    lay('farTaillamp', uncut, wide(tail, 0.004), 0.014);
    lay('plastic', uncut, at(back, rrect(0, c.plateRear, 0.26, 0.06, 0.01)));
    lay('plastic', uncut, (p) => (isWall(p) ? p.y - lowEdge - skirt : 1), 0.006);
    for (const [, area] of bumpers) lay('plastic', uncut, (p) => (isWall(p) ? Math.max(area(p), valance(p)) : 1), 0.008);
    for (const d of [windscreen, rearGlass, sideGlass]) lay('farGlass', housePlain, d, 0.01);
  }

  // Armrest, handle and pull of every door
  if (closed) for (const sign of [1, -1]) for (const [zf, zr, isRear] of c.twoDoor ? [[c.door.front, c.door.split, false]] : [[c.door.front, c.door.split, false], [c.door.mid ?? c.door.split, c.door.rear, true]]) {
    const own = hinged.find((o) => o.sign === sign && (o.shape === rearDoor) === isRear);
    const target = own ? own.name : 'chassis';
    const belt = c.top[Math.floor(c.top.length / 2)][1];
    const mid = (zf + zr) / 2 + (isRear ? 0.12 : -0.08);
    const long = Math.min(0.56, (zf - zr) * 0.55);
    const wall = (z, y) => body.flank(z, y)[0] - 0.05;
    const arm = belt - 0.24;
    trim(target, 'cabin', box(0.085, 0.05, long, 0.02, { at: [sign * (wall(mid, arm) - 0.03), arm, mid] }));
    trim(target, 'cabin', box(0.03, 0.028, 0.17, 0.012, { at: [sign * (wall(mid, arm) - 0.06), arm + 0.075, mid + 0.02] }));
    for (const dz of [-0.075, 0.075]) trim(target, 'cabin', box(0.045, 0.06, 0.024, 0.008, { at: [sign * (wall(mid, arm) - 0.035), arm + 0.05, mid + 0.02 + dz] }));
    const lever = mid + long * 0.42;
    trim(target, 'blackMatte', box(0.008, 0.06, 0.15, 0.003, { at: [sign * (wall(lever, belt - 0.12) - 0.003), belt - 0.12, lever] }));
    trim(target, 'chrome', box(0.014, 0.022, 0.115, 0.006, { at: [sign * (wall(lever, belt - 0.12) - 0.012), belt - 0.12, lever] }));
    // Darker upper edge and a pocket at the foot
    trim(target, 'cabin', box(0.03, 0.06, zf - zr - 0.12, 0.014, { at: [sign * ((c.hd ? Math.min(...[mid, zf - 0.06, zr + 0.06].map((z) => wall(z, belt - 0.045))) : wall(mid, belt - 0.045)) - 0.004), belt - 0.045, (zf + zr) / 2] }));
    trim(target, 'cabin', clearOfWheels(box(0.04, 0.13, long * 0.9, 0.016, { at: [sign * (wall(mid, arm - 0.3) - 0.012), arm - 0.3, mid] })));
  }

  // ---- Fittings --------------------------------------------------------------
  const cab = interior(c);
  // The first part is the floor
  cab.parts.forEach(([colour, mesh], i) => trim('chassis', colour, i ? mesh : clearOfWheels(mesh)));
  // Left out for the player's car, whose driver is a real figure
  for (const [colour, mesh] of cab.driver) trim('driver', colour, mesh);
  nodes.set('steering_wheel', { at: cab.wheelAt, turn: [0.42, 0, 0], parent: 'chassis', meshes: new Map() });
  const [su, sv] = swatch('cabin');
  nodes.get('steering_wheel').meshes.set('trim', [{ mesh: steeringWheel(), uv: () => [su, sv] }]);

  // Mirrors sit at the foot of the windscreen pillar
  const mirrorCol = cabin.plan.points.find((p) => p.s > frontCorner + 0.12);
  const mirrorAt = cabin.wallAt(mirrorCol, body.topAt(0.8 * half, cabin.wallAt(mirrorCol, g.base + 0.1)[2]) + 0.05);
  const m = mirror(mirrorAt, c.height > 1.9, c.hd && (c.mirror ?? 1));
  const mirrored = (mesh) => ({ v: mesh.v.map(([x, y, z, nx, ny, nz, s, h]) => [-x, y, z, -nx, ny, nz, s, h]), t: mesh.t.map(([a, b, d]) => [a, d, b]) });
  for (const [name, f] of [['left_side', (x) => x], ['right_side', mirrored]]) {
    if (c.blackMirrors) trim(name, 'blackGloss', f(m.paint));
    else put(name, 'paint_body', f(m.paint));
    trim(name, c.hd ? 'steel' : 'chrome', f(m.glass));
    trim(name, 'blackMatte', f(m.arm));
  }
  // Pull handles near the rear edge of each door
  if (!c.box && !c.bus) {
    const y = c.top[Math.floor(c.top.length / 2)][1] - 0.13;
    for (const sign of [1, -1]) for (const [zEdge, isRear] of c.twoDoor ? [[c.door.split, false]] : [[c.door.split, false], [c.door.rear, true]]) {
      const z = zEdge + 0.16;
      const [x] = body.flank(z, y);
      const handle = c.hd ? box(0.024, 0.03, 0.215, 0.012, { at: [sign * (x + 0.021), y, z] }) : box(0.026, 0.026, 0.19, 0.012, { at: [sign * (x + 0.016), y, z] });
      const cup = solid(new THREE.SphereGeometry(1, c.hd ? 18 : 12, 8), { at: [sign * (x - 0.004), y - 0.004, z], scale: c.hd ? [0.009, 0.038, 0.09] : [0.007, 0.03, 0.075] });
      const target = sign > 0 ? (hinged.length && (c.twoDoor || !isRear) ? 'door_fl' : 'left_side') : (c.twoDoor || isRear) ? 'door_rr' : 'right_side';
      if (c.flushHandles) {
        trim(target, 'blackGloss', box(0.008, 0.024, 0.2, 0.003, { at: [sign * (x - 0.001), y, z] }));
        continue;
      }
      put(target, 'paint_body', handle);
      trim(target, 'blackMatte', cup);
      // Feet that hold it, a bright line along it, and the lock
      if (c.hd) {
        trim(target, 'blackMatte', join(...[-0.088, 0.088].map((d) => box(0.022, 0.02, 0.028, 0.006, { at: [sign * (x + 0.006), y, z + d] }))));
        trim(target, 'chrome', box(0.004, 0.007, 0.17, 0.0015, { at: [sign * (x + 0.0335), y + 0.002, z] }));
        if (!isRear) trim(target, 'steel', solid(new THREE.CylinderGeometry(0.009, 0.009, 0.006, 12), { at: [sign * (x + 0.001), y - 0.002, z + 0.135], turn: [0, 0, Math.PI / 2] }));
      }
    }
  }
  // Wipers
  for (const [x, len] of [[0.36, 0.52], [-0.24, 0.5]]) {
    const k = g.baseHalf / 0.845;
    const foot = (px, dy) => {
      const col = cabin.plan.points.reduce((a, p) => (p.z > 0 && Math.abs(p.x * g.baseHalf - Math.abs(px)) < Math.abs(a.x * g.baseHalf - Math.abs(px)) ? p : a));
      const w = cabin.wallAt(col, body.topAt(0, g.cowl) + dy);
      return [px, w[1], w[2] + 0.012];
    };
    // At rest; the taxi has blades that move instead
    node('wipers_rest');
    trim('wipers_rest', 'blackMatte', rod(foot(x * k, 0.0), foot((x - len) * k, 0.055), 0.007, 0.006, 5));
  }
  // High brake lamp behind the rear window
  if (!c.box && !c.ambulance && !c.module) {
    const w = cabin.wallAt(cabin.plan.points.at(-1), lerp(g.base, cabin.roof(-1), 0.86));
    put('chassis', 'brakelight', box(0.3, 0.018, 0.02, 0.006, { at: [0, w[1], w[2] + 0.04] }));
  }
  // Fins in the dark panel under the rear bumper
  if (!c.box && !c.bus) {
    const low = c.bottom[0][1];
    for (const x of [-0.36, -0.12, 0.12, 0.36]) {
      // Not in front of a number plate that sits low
      if (c.hd && c.plateRear - 0.065 < low + 0.12 && Math.abs(x * half) < 0.3) continue;
      const [, , z] = body.end(Math.abs(x), low + 0.08, false);
      trim('bumper_rear', 'blackGloss', box(0.014, 0.1, 0.09, 0.004, { at: [x * half, low + 0.07, z + 0.025] }));
    }
  }
  // Exhaust and aerial
  if (!c.box && !c.bus) {
    const e = body.end(half * 0.56, lowEdge + 0.09, false);
    trim('bumper_rear', 'chrome', solid(new THREE.CylinderGeometry(0.032, 0.032, 0.12, 14, 1, true), { at: [-e[0], c.bottom[0][1] + 0.012, e[2] + 0.05], turn: [Math.PI / 2, 0, 0], scale: [1.3, 1, 1] }));
    trim('bumper_rear', 'underbody', solid(new THREE.CircleGeometry(0.031, 14), { at: [-e[0], c.bottom[0][1] + 0.012, e[2] + 0.03], turn: [0, Math.PI, 0], scale: [1.3, 1, 1] }));
  }
  // Number plates: empty nodes, the game writes the text
  const pf = body.end(0, c.plateFront, true), pr = body.end(c.plateX ?? 0, c.plateRear, false);
  node('plate_front', 'bumper_front', [0, c.plateFront, pf[2] + 0.012]);
  node('plate_rear', 'chassis', [c.plateX ?? 0, c.plateRear, pr[2] + 0.008]);
  nodes.get('plate_rear').turn = [0, Math.PI, 0];
  trim('bumper_front', 'plastic', box(0.46, 0.125, 0.02, 0.006, { at: [0, c.plateFront, pf[2] + 0.001] }));

  // Decal areas follow the panels; the game supplies the picture
  const decal = (name, z0, z1, ya, yb, middle = (z0 + z1) / 2) => {
    // Words in the middle of the picture come to lie at `middle`, whole on one door
    const moved = 0.5 - (z1 - middle) / (z1 - z0);
    const [area] = cut(uncut, (p) => (isWall(p) && Math.abs(p.x) > half * 0.6 ? rrect((z0 + z1) / 2, (ya + yb) / 2, (z1 - z0) / 2, (yb - ya) / 2)(p.z, p.y) : 1));
    for (const sign of [1, -1]) {
      const [near] = cut(area, (p) => -p.s * sign);
      const uv = (v) => [clamp((sign > 0 ? z1 - v[2] : v[2] - z0) / (z1 - z0) + sign * moved, 0, 1), (v[1] - ya) / (yb - ya)];
      // What lies on a door that opens moves with it
      let rest = near;
      for (const d of hinged) if (d.sign === sign) {
        let piece;
        [piece, rest] = cut(rest, (p) => d.shape(p));
        put(d.name, name, offset(piece, 0.0022), uv);
      }
      put('chassis', name, offset(rest, 0.0022), uv);
    }
  };
  const crease = lerp(lowEdge, c.top[Math.floor(c.top.length / 2)][1], 0.56);
  if (['hatchback', 'sedan', 'taxi_modern', 'suv', 'van', 'pickup', 'jeep_4x4', 'sport_coupe', 'tuk_tuk'].includes(id)) {
    // Where the front door reaches over the wheel, the stripe ends before the arch: a piece of it there would stay behind
    decal('taxi_stripe', Math.max(c.door.rear + 0.06, c.archRadius + 0.06 - axle), Math.min(c.door.front - 0.04, axle - c.archRadius - 0.06), crease - 0.04, crease + 0.04);
    const y = cabin.roof(0.1) + g.crown + (c.rack ? 0.1 : 0);
    const z = lerp(g.header, g.rearHeader, 0.36);
    const n = node('taxi_sign_group', 'chassis', [0, 0, 0]);
    const lit = box(0.5, 0.135, 0.15, 0.03, { at: [0, y + 0.085, z] });
    lit.v.forEach((v) => { v[2] += (v[1] - y - 0.085) * (v[2] > z ? -0.18 : 0.18); });
    n.meshes.set('taxi_sign', [{ mesh: lit, uv: (v) => [v[5] >= 0 ? (v[0] + 0.25) / 0.5 : (0.25 - v[0]) / 0.5, (v[1] - y - 0.0175) / 0.135] }]);
    const [bu, bv] = swatch('blackMatte');
    n.meshes.set('trim', [{ mesh: join(box(0.56, 0.03, 0.2, 0.012, { at: [0, y + 0.008, z] })), uv: () => [bu, bv] }]);
  }
  // Fittings of the finer cars, which one sees from behind and beside while driving
  if (c.hd && !c.box && !c.bus) {
    const topMid = c.top[Math.floor(c.top.length / 2)][1];
    /** A moulding along both sides, cut from the flank so that it follows it, and parted where a door opens. */
    const moulding = (colour, z0, z1, ya, yb, thick) => {
      const inside = rrect((z0 + z1) / 2, (ya + yb) / 2, (z1 - z0) / 2, (yb - ya) / 2, Math.min(0.012, (yb - ya) / 2.2));
      const roughly = rrect((z0 + z1) / 2, (ya + yb) / 2, (z1 - z0) / 2 + 0.06, (yb - ya) / 2 + 0.05);
      const flank = (d) => (p) => (isWall(p) && Math.abs(p.x) > half * 0.6 ? d(p.z, p.y) : 1);
      const [area] = cut(refine(cut(uncut, flank(roughly))[0], 1), flank(inside));
      const lay = (name, mesh) => {
        if (!mesh.t.length) return;
        const up = offset(mesh, thick);
        trim(name, colour, up);
        trim(name, colour, rim(up, thick, true));
      };
      for (const sign of [1, -1]) {
        let [rest] = cut(area, (p) => -p.s * sign);
        // The joints between the doors go through it too
        for (const z of [c.door.split, ...(c.twoDoor ? [] : [c.door.mid ?? c.door.split])]) rest = cut(rest, (p) => 0.005 - Math.abs(p.z - z))[0];
        for (const d of hinged) if (d.sign === sign) {
          let piece;
          [piece, rest] = cut(rest, d.shape);
          lay(d.name, piece);
        }
        lay('chassis', rest);
      }
    };
    const z0 = Math.max(c.door.rear + 0.03, c.archRadius + 0.07 - axle), z1 = Math.min(c.door.front - 0.02, axle - c.archRadius - 0.07);
    const low = lowEdge + skirt;
    // A strip against other people's doors
    if (!c.archTrim && !c.flushHandles) moulding('plastic', z0, z1, low + 0.075, low + 0.13, 0.009);
    else moulding('blackGloss', z0, z1, low + 0.03, low + 0.055, 0.006);
    // The maker's sign, which is nobody's: a small plate with the checks of a taxi
    const emblem = (name, y, front) => {
      const [w, h] = [0.047, 0.017];
      const [, , z] = body.end(0, y, front);
      const [, , up] = body.end(0, y + h, front), [, , down] = body.end(0, y - h, front);
      const k = front ? 1 : -1;
      const lean = -Math.atan2(down - up, 2 * h);
      const plate = (x, dy, pw, ph, out) => box(pw, ph, 0.008, 0.003, { at: [x, y + dy, z + k * out + ((up - down) / (2 * h)) * dy], turn: [lean, 0, 0] });
      trim(name, 'chrome', plate(0, 0, w * 2, h * 2, 0.003));
      trim(name, 'blackGloss', plate(0, 0, w * 2 - 0.009, h * 2 - 0.009, 0.0045));
      trim(name, 'yellow', join(...[-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((n, i) => plate(n * 0.0135, i % 2 ? 0.0058 : -0.0058, 0.0125, 0.0112, 0.006))));
    };
    const bandAcross = c.tail[0][0] < 0.25;
    if (!bandAcross && !c.spare && !c.twinRear && !c.plateX) {
      emblem('body_lamps', Math.min(c.plateRear + 0.13, c.top[0][1] - 0.05), false);
      // Grip of the lid, with the two small lamps for the plate under it
      const y = c.plateRear + 0.078;
      const [, , z] = body.end(0, y, false);
      trim('body_lamps', 'chrome', box(0.5, 0.017, 0.03, 0.006, { at: [0, y, z - 0.012] }));
      trim('body_lamps', 'blackMatte', box(0.44, 0.008, 0.026, 0.003, { at: [0, y - 0.012, z - 0.008] }));
    }
    const grilleTop = c.grille ? (c.grille.points ? Math.max(...c.grille.points.map((p) => p[1])) : c.grille.y + c.grille.h) : c.mask ? c.mask.points[1][1] : 0;
    const noseTop = c.top.at(-1)[1];
    if (grilleTop && noseTop - grilleTop > 0.07) emblem('bumper_front', (noseTop + grilleTop) / 2 - 0.004, true);
    // Flap of the tank on the kerb side of the tail
    {
      const at0 = [Math.max(-axle - 0.12, -L + 0.45), topMid - 0.09];
      const d = (p) => (isWall(p) && p.x < -half * 0.6 ? rrect(at0[0], at0[1], 0.075, 0.062, 0.03)(p.z, p.y) : 1);
      const near = cut(uncut, (p) => d(p) - 0.05)[0];
      const [ring] = cut(refine(near, 3), (p) => Math.abs(d(p)) - 0.0028);
      trim('chassis', 'blackMatte', offset(ring, 0.0012));
    }
  }
  if (c.police) decal('livery', Math.max(c.door.rear + 0.05, c.archRadius + 0.06 - axle), Math.min(c.door.front - 0.03, axle - c.archRadius - 0.06), lowEdge + 0.12, crease + 0.12, (c.door.front + c.door.split) / 2);
  // A frosted window in each side of the ward, laid on the closed wall
  if (c.ambulance) for (const [colour, w, h, out] of [['blackGloss', 0.96, 0.46, 0.003], ['steel', 0.88, 0.38, 0.006]]) {
    const [pane] = cut(cabin.mesh, (p) => (isWall(p) && Math.abs(p.x) > half * 0.6 ? rrect(-0.35, 1.78, w / 2, h / 2)(p.z, p.y) : 1));
    trim('chassis', colour, offset(pane, out));
  }
  if (c.ambulance) decal('livery', -L + 0.35, c.door.split - 0.05, 0.5, 1.2);
  // Words on the bonnet, read from the front
  if (c.ambulance || c.module) {
    const [patch] = cut(uncut, (p) => (p.h > 1.04 && p.z > c.cowl ? Math.max(Math.abs(p.x) - 0.5, Math.abs(p.z - (c.cowl + 0.3)) - 0.13) : 1));
    const zs = patch.v.map((v) => v[2]);
    const [n0, n1] = [Math.min(...zs), Math.max(...zs)];
    put('hood', 'livery_nose', offset(patch, 0.004), (v) => [v[0] + 0.5, 1 - (v[2] - n0) / (n1 - n0)]);
  }

  const roofTop = (z) => cabin.roof((z - cabin.mid) / ((g.cowl - g.rearBase) / 2)) + g.crown;
  const beacon = (z, w, y = roofTop(z)) => {
    trim('chassis', 'plastic', box(w, 0.035, 0.26, 0.015, { at: [0, y + 0.02, z] }));
    put('chassis', 'lightbar_red', box(w * 0.42, 0.085, 0.23, 0.035, { at: [w * 0.27, y + 0.075, z] }));
    put('chassis', 'lightbar_blue', box(w * 0.42, 0.085, 0.23, 0.035, { at: [-w * 0.27, y + 0.075, z] }));
    trim('chassis', 'white', box(w * 0.11, 0.07, 0.2, 0.02, { at: [0, y + 0.07, z] }));
  };
  if (c.police) {
    beacon(lerp(g.header, g.rearHeader, 0.42), 1.16);
    const nose = body.end(0, 0.5, true)[2] + 0.09;
    trim('bumper_front', 'blackMatte', join(...[-0.27, 0.27].map((x) => box(0.05, 0.42, 0.06, 0.02, { at: [x, 0.5, nose] })), rod([-0.5, 0.66, nose - 0.05], [0.5, 0.66, nose - 0.05], 0.022), rod([-0.5, 0.42, nose - 0.05], [0.5, 0.42, nose - 0.05], 0.022)));
  }
  if (c.ward) {
    // Where the patient rides: floor, lining, rails for the stretcher, a bench on one side, cupboards on the other, light
    const { floor: y, front: z0, rear: z1, half: w, high } = c.ward;
    const mid = (z0 + z1) / 2, len = z0 - z1;
    trim('chassis', 'alloyDark', box(w * 2, 0.03, len, 0.004, { at: [0, y - 0.015, mid] }));
    const up = c.ambulance ? high + 0.09 : high;
    trim('chassis', 'white', box(w * 2, up - y, 0.03, 0.004, { at: [0, (y + up) / 2, z0 + 0.015] }));
    for (const s of [1, -1]) trim('chassis', 'white', box(0.02, 0.62, len, 0.004, { at: [s * (w - 0.01), y + 0.31, mid] }));
    for (const x of [0.1, 0.46]) trim('chassis', 'steel', box(0.035, 0.03, len - 0.5, 0.004, { at: [x, y + 0.015, mid - 0.2] }));
    trim('chassis', 'white', box(0.36, 0.34, 1.7, 0.02, { at: [-(w - 0.2), y + 0.17, z1 + 1.55] }));
    trim('chassis', 'seat', box(0.38, 0.08, 1.7, 0.03, { at: [-(w - 0.2), y + 0.38, z1 + 1.55] }));
    trim('chassis', 'seat', box(0.05, 0.4, 1.7, 0.02, { at: [-(w - 0.045), y + 0.68, z1 + 1.55] }));
    trim('chassis', 'white', box(0.24, 0.42, 1.9, 0.02, { at: [w - 0.13, high - 0.34, z1 + 1.75] }));
    for (let k = 0; k < 3; k++) trim('chassis', 'blackMatte', box(0.008, 0.34, 0.012, 0.002, { at: [w - 0.252, high - 0.34, z1 + 1.28 + k * 0.47] }));
    trim('chassis', 'plastic', box(0.16, 0.24, 0.3, 0.02, { at: [w - 0.1, y + 0.86, z1 + 1.9] }));
    trim('chassis', 'blackGloss', box(0.01, 0.15, 0.2, 0.002, { at: [w - 0.186, y + 0.88, z1 + 1.9] }));
    trim('chassis', 'alloy', rod([-0.15, high - 0.09, z1 + 0.4], [-0.15, high - 0.09, z0 - 0.3], 0.014, 0.014, 6));
    put('chassis', 'ward_light', box(0.22, 0.03, len * 0.7, 0.006, { at: [0.28, high - 0.02, mid] }));
  }
  if (c.ambulance) beacon(g.header - 0.42, 1.72, roofTop(g.header - 0.42) - 0.01);
  if (c.module) {
    // The square body: rounded edges, side compartments, rear doors, lamps along the top
    const { front: f, half: w, low, high } = c.module;
    const r = -L + 0.12, mid = (f + r) / 2, len = f - r;
    // Hollow, for the people and the stretcher inside: sides, roof, front, floor, and a frame round the rear doors
    const wall = 0.05;
    for (const s of [1, -1]) {
      put('chassis', 'paint_body', box(wall, high - low, len, 0.012, { at: [s * (w - wall / 2), (high + low) / 2, mid] }));
      put('chassis', 'paint_body', box(w - 0.715, high - low, wall, 0.006, { at: [s * (w + 0.715) / 2, (high + low) / 2, r + wall / 2] }));
    }
    put('chassis', 'paint_body', box(w * 2, wall, len, 0.012, { at: [0, high - wall / 2, mid] }));
    put('chassis', 'paint_body', box(w * 2, high - low, wall, 0.012, { at: [0, (high + low) / 2, f - wall / 2] }));
    put('chassis', 'paint_body', box(1.44, high - 2.33, wall, 0.004, { at: [0, (high + 2.33) / 2, r + wall / 2] }));
    put('chassis', 'paint_body', box(w * 2, 0.15, len, 0.006, { at: [0, low + 0.075, mid] }));
    trim('chassis', 'alloyDark', box(w * 2.02, 0.09, len * 1.01, 0.02, { at: [0, low + 0.03, mid] }));
    for (const s of [1, -1]) {
      // Compartment doors, their handles and a window
      for (const [z0, z1, y0, y1] of [[f - 0.12, f - 0.78, low + 0.2, high - 0.5], [f - 0.9, f - 1.7, low + 0.2, 1.42], [f - 1.82, f - 2.42, low + 0.75, high - 0.5], [f - 2.54, r + 0.12, low + 0.2, 1.62]]) {
        const o = (z0 + z1) / 2, d = z0 - z1;
        for (const [dy, dz, h2, d2] of [[(y1 + y0) / 2, 0, y1 - y0, 0.012], [(y1 + y0) / 2, 1, y1 - y0, 0.012], [y0, 2, 0.012, d], [y1, 2, 0.012, d]]) trim('chassis', 'blackMatte', box(0.006, h2, d2, 0.001, { at: [s * (w + 0.001), dy, dz === 2 ? o : dz ? z1 : z0] }));
        trim('chassis', 'chrome', box(0.016, 0.07, 0.11, 0.006, { at: [s * (w + 0.006), (y0 + y1) / 2, z1 + 0.13] }));
      }
      put('chassis', 'glass_tinted', box(0.01, 0.34, 0.55, 0.004, { at: [s * (w + 0.002), 1.94, f - 1.3] }));
      for (const z of [f - 0.25, r + 0.25]) put('chassis', 'lightbar_red', box(0.05, 0.12, 0.2, 0.012, { at: [s * (w + 0.01), high - 0.16, z] }));
      put('chassis', 'livery', solid(new THREE.PlaneGeometry(len - 0.1, 0.62), { at: [s * (w + 0.0045), 1.33, mid], turn: [0, (s * Math.PI) / 2, 0] }), (v) => [(s > 0 ? f - 0.05 - v[2] : v[2] - r - 0.05) / (len - 0.1), (v[1] - 1.02) / 0.62]);
    }
    // Rear: two doors with windows, step and lamps
    for (const s of [1, -1]) {
      const door = s > 0 ? 'rear_door_l' : 'rear_door_r';
      node(door, 'chassis', [s * 0.715, 0, r - 0.02]);
      put(door, 'paint_body', box(0.705, 1.54, 0.03, 0.01, { at: [s * 0.36, 1.55, r - 0.022] }));
      put(door, 'glass_tinted', box(0.44, 0.42, 0.01, 0.004, { at: [s * 0.36, 1.94, r - 0.036] }));
      trim(door, 'chrome', box(0.025, 0.2, 0.02, 0.006, { at: [s * 0.06, 1.42, r - 0.045] }));
      put('chassis', 'lightbar_red', box(0.2, 0.12, 0.05, 0.012, { at: [s * 0.88, high - 0.16, r - 0.01] }));
      put('chassis', 'brakelight', box(0.14, 0.14, 0.03, 0.01, { at: [s * 0.9, 1.05, r - 0.01] }));
      put('chassis', s > 0 ? 'indicator_l' : 'indicator_r', box(0.14, 0.09, 0.03, 0.01, { at: [s * 0.9, 1.2, r - 0.01] }));
    }
    // Rebate behind the edges of the doors, so that no light shows through
    for (const s of [1, -1]) trim('chassis', 'blackMatte', box(0.05, 1.6, 0.02, 0.002, { at: [s * 0.7, 1.55, r + 0.012] }));
    trim('chassis', 'steel', box(1.7, 0.05, 0.24, 0.015, { at: [0, 0.6, r - 0.09] }));
    beacon(g.header - 0.3, 1.5);
    const white = [];
    for (const x of [-0.6, 0.6]) white.push(box(0.3, 0.1, 0.05, 0.012, { at: [x, high - 0.14, f + 0.012] }));
    trim('chassis', 'white', join(...white));
    put('chassis', 'lightbar_red', box(0.5, 0.12, 0.06, 0.012, { at: [0, high - 0.14, f + 0.012] }));
  }
  if (c.rails) for (const s of [1, -1]) {
    const x = s * (g.roofHalf - 0.045), z0 = g.header - 0.15, z1 = g.rearHeader + 0.2;
    const y = roofTop(-0.6) + 0.02;
    trim('chassis', 'alloy', join(rod([x, y, z0], [x, y, z1], 0.016), ...[z0, (z0 + z1) / 2, z1].map((z) => box(0.03, 0.06, 0.07, 0.012, { at: [x, y - 0.03, z] }))));
  }
  if (c.rack) {
    const y = roofTop(0) + 0.05;
    const bars = [rod([-0.62, y, 0.3], [0.62, y, 0.3], 0.017), rod([-0.62, y, -1.8], [0.62, y, -1.8], 0.017)];
    for (const x of [-0.62, 0.62]) bars.push(rod([x, y, 0.3], [x, y, -1.8], 0.017), rod([x, y - 0.06, 0.1], [x, y, 0.1], 0.014), rod([x, y - 0.06, -1.6], [x, y, -1.6], 0.014));
    for (let z = 0; z > -1.7; z -= 0.3) bars.push(rod([-0.62, y - 0.01, z], [0.62, y - 0.01, z], 0.011, 0.011, 6));
    trim('chassis', 'blackMatte', join(...bars));
  }
  if (c.bullbar) {
    const z = L + 0.05;
    trim('bumper_front', 'blackMatte', join(rod([-0.5, 0.62, z], [-0.38, 0.98, z], 0.025), rod([0.5, 0.62, z], [0.38, 0.98, z], 0.025), rod([-0.38, 0.98, z], [0.38, 0.98, z], 0.025), rod([-0.5, 0.62, z], [0.5, 0.62, z], 0.025)));
  }
  const wheelParts = wheel(c.wheelRadius, c.wheelWidth, c.spokes, c.height > 2.2, { ...c.rim, fine: c.hd });
  if (c.spare) {
    for (const [colour, mesh] of wheel(c.wheelRadius * 0.92, 0.22, c.spokes, false, c.hd ? { ...c.rim, fine: true } : {})) {
      const placed = { v: mesh.v.map(([x, y, z, nx, ny, nz, s, h]) => [z, y + 1.02, -L - 0.07 - x, nz, ny, -nx, s, h]), t: mesh.t };
      trim('chassis', colour, placed);
    }
  }
  if (c.bed) {
    const { front: f, half: w } = c.bed, r = -L + 0.1, y = 0.72, t = c.top[0][1];
    const wall = (a, b, n) => {
      const q = { v: [[a[0], y, a[1]], [b[0], y, b[1]], [b[0], t, b[1]], [a[0], t, a[1]]].map((p) => [...p, ...n, 0, 0]), t: [[0, 1, 2], [0, 2, 3]] };
      const u = [b[0] - a[0], 0, b[1] - a[1]];
      return -u[2] * n[0] + u[0] * n[2] > 0 ? q : { v: q.v, t: q.t.map(([i, j, k]) => [i, k, j]) };
    };
    trim('chassis', 'plastic', join(
      solid(new THREE.PlaneGeometry(w * 2, f - r), { at: [0, y, (f + r) / 2], turn: [-Math.PI / 2, 0, 0] }),
      wall([-w, r], [-w, f], [1, 0, 0]), wall([w, r], [w, f], [-1, 0, 0]), wall([-w, r], [w, r], [0, 0, 1]), wall([-w, f], [w, f], [0, 0, -1]),
      ...[-1, 1].map((s) => box(0.07, 0.03, f - r + 0.04, 0.012, { at: [s * (w + 0.035), t + 0.004, (f + r) / 2] }))
    ));
  }
  if (c.double) {
    // An upper floor like that of many city buses, of no particular make
    const [y0, y1, w, z0, z1] = [2.93, 4.36, 1.19, 4.28, -4.3];
    const mid = (z0 + z1) / 2, len = z0 - z1;
    put('chassis', 'paint_body', box(w * 2, y1 - y0, len, 0.16, { at: [0, (y0 + y1) / 2, mid] }));
    for (const s of [1, -1]) {
      trim('chassis', 'blackGloss', box(0.012, 0.66, len - 0.42, 0.005, { at: [s * (w + 0.001), 3.68, mid] }));
      for (let i = 0; i < 7; i++) put('chassis', 'glass_tinted', box(0.008, 0.58, (len - 0.6) / 7 - 0.06, 0.003, { at: [s * (w + 0.009), 3.68, z1 + 0.3 + (i + 0.5) * ((len - 0.6) / 7)] }));
      trim('chassis', 'white', box(0.01, 0.035, len - 0.4, 0.004, { at: [s * (w + 0.002), 3.2, mid] }));
    }
    trim('chassis', 'blackGloss', join(box(2.02, 0.74, 0.012, 0.005, { at: [0, 3.7, z0 + 0.001] }), box(1.3, 0.5, 0.012, 0.005, { at: [0, 3.72, z1 - 0.001] }), box(1.7, 0.25, 0.03, 0.012, { at: [0, 3.1, z0 + 0.01] })));
    trim('chassis', 'yellow', box(0.9, 0.12, 0.006, 0.002, { at: [-0.2, 3.1, z0 + 0.027] }));
  } else if (c.bus) {
    trim('chassis', 'white', box(1.7, 0.2, 2.2, 0.08, { at: [0, 3.08, -1.6] }));
    trim('chassis', 'blackGloss', box(1.5, 0.26, 0.05, 0.02, { at: [0, 2.74, 4.2] }));
  }
  if (c.box) {
    const f = L - 2.28, r = -L + 0.1, w = 1.17, mid = (f + r) / 2, len = f - r;
    if (c.box === 'fire') {
      const upper = box(w * 2, 1.5, len, 0.05, { at: [0, 1.92, mid] });
      put('chassis', 'paint_body', upper);
      const shutters = [];
      for (const s of [1, -1]) for (let i = 0; i < 4; i++) {
        const z = r + 0.25 + (i + 0.5) * ((len - 0.4) / 4);
        shutters.push(box(0.03, 0.98, (len - 0.4) / 4 - 0.1, 0.01, { at: [s * w, 1.96, z] }));
        for (let k = 0; k < 9; k++) trim('chassis', 'steel', box(0.012, 0.012, (len - 0.4) / 4 - 0.14, 0.004, { at: [s * (w + 0.017), 1.55 + k * 0.1, z] }));
      }
      trim('chassis', 'alloy', join(...shutters));
      trim('chassis', 'white', join(...[1, -1].map((s) => box(0.012, 0.13, c.length * 0.86, 0.004, { at: [s * (half + 0.001), 0.98, -0.3] }))));
      const y = 2.86, rails = [];
      for (const x of [-0.34, 0.34]) rails.push(rod([x, y, r + 0.1], [x, y, L - 0.9], 0.028), rod([x, y + 0.2, r + 0.1], [x, y + 0.2, L - 0.9], 0.02));
      for (let z = r + 0.3; z < L - 0.9; z += 0.36) rails.push(rod([-0.34, y, z], [0.34, y, z], 0.016, 0.016, 6));
      trim('chassis', 'alloy', join(...rails));
      trim('chassis', 'steel', box(0.9, 0.12, 0.8, 0.05, { at: [0, 2.72, r + 0.9] }));
      beacon(g.header - 0.3, 1.6);
    } else if (c.box === 'art') {
      // Painted wooden body, high crown over the cab, chains along the bumper
      const t0 = 1.0, t1 = 2.62;
      trim('chassis', 'wood', join(box(w * 2, 0.12, len, 0.02, { at: [0, t0 - 0.03, mid] }), box(w * 1.96, 0.05, len - 0.1, 0.01, { at: [0, t0 + 0.06, mid] })));
      for (const s of [1, -1]) {
        trim('chassis', 'wood', box(0.06, t1 - t0, len, 0.015, { at: [s * (w - 0.03), (t0 + t1) / 2, mid] }));
        const plane = solid(new THREE.PlaneGeometry(len - 0.04, t1 - t0 - 0.04), { at: [s * (w + 0.003), (t0 + t1) / 2, mid], turn: [0, (s * Math.PI) / 2, 0] });
        put('chassis', 'livery', plane, (v) => [((s > 0 ? f - v[2] : v[2] - r) / len) * 3, (v[1] - t0) / (t1 - t0)]);
        for (let i = 0; i <= 8; i++) trim('chassis', 'yellow', box(0.02, t1 - t0 + 0.06, 0.045, 0.006, { at: [s * (w + 0.012), (t0 + t1) / 2, r + 0.05 + (i * (len - 0.1)) / 8] }));
      }
      for (const [z, turn] of [[r, Math.PI], [f, 0]]) {
        trim('chassis', 'wood', box(w * 2, t1 - t0, 0.06, 0.015, { at: [0, (t0 + t1) / 2, z] }));
        put('chassis', 'livery', solid(new THREE.PlaneGeometry(w * 2 - 0.04, t1 - t0 - 0.04), { at: [0, (t0 + t1) / 2, z + (turn ? -0.034 : 0.034)], turn: [0, turn, 0] }), (v) => [(v[0] / (w * 2) + 0.5) * 1.5, (v[1] - t0) / (t1 - t0)]);
      }
      // The crown leans forward over the windscreen
      const crownAt = L - 0.75, y0 = cabin.roof(0) + g.crown;
      const crown = solid(new THREE.PlaneGeometry(2.3, 0.95), { at: [0, y0 + 0.42, crownAt + 0.12], turn: [0.18, 0, 0] });
      put('chassis', 'livery', crown, (v) => [(v[0] / 2.3 + 0.5) * 1.5, (v[1] - y0 + 0.05) / 0.95]);
      trim('chassis', 'wood', join(box(2.3, 0.95, 0.05, 0.02, { at: [0, y0 + 0.42, crownAt + 0.085], turn: [0.18, 0, 0] }), box(2.2, 0.06, 1.9, 0.02, { at: [0, y0 + 0.05, crownAt - 0.85] })));
      const drops = [];
      for (let i = -9; i <= 9; i++) drops.push(rod([i * 0.115, 0.44, L + 0.02], [i * 0.115, 0.3 - Math.abs(i % 2) * 0.05, L + 0.02], 0.008, 0.012, 5));
      trim('bumper_front', 'chrome', join(...drops, box(2.2, 0.1, 0.06, 0.02, { at: [0, 0.5, L + 0.01] })));
      for (let i = -4; i <= 4; i++) trim('chassis', ['red', 'yellow', 'green'][(i + 6) % 3], ball(0.045, { at: [i * 0.27, y0 + 0.93, crownAt + 0.2] }, 8));
    } else {
      put('chassis', 'paint_body', box(w * 2, 1.72, len - 0.7, 0.14, { at: [0, 1.95, mid + 0.35] }));
      const hopper = box(w * 1.94, 1.5, 1.0, 0.2, { at: [0, 1.75, r + 0.4] });
      put('chassis', 'paint_body', hopper);
      trim('chassis', 'underbody', box(w * 1.6, 0.8, 0.1, 0.04, { at: [0, 1.36, r - 0.07] }));
      trim('chassis', 'plastic', join(...[1, -1].flatMap((s) => [0, 1, 2, 3].map((i) => box(0.05, 1.5, 0.07, 0.02, { at: [s * (w + 0.01), 1.95, r + 1.4 + i * 1.05] })))));
      trim('chassis', 'steel', join(rod([1.0, 2.5, r + 0.1], [1.0, 1.2, r - 0.02], 0.05), rod([-1.0, 2.5, r + 0.1], [-1.0, 1.2, r - 0.02], 0.05)));
      decalBox('livery', -0.6, 1.9);
    }
  }
  function decalBox(name, z0, z1) {
    for (const s of [1, -1]) {
      const plane = solid(new THREE.PlaneGeometry(z1 - z0, 0.7), { at: [s * 1.176, 2.0, (z0 + z1) / 2], turn: [0, (s * Math.PI) / 2, 0] });
      put('chassis', name, plane, (v) => [(s > 0 ? z1 - v[2] : v[2] - z0) / (z1 - z0), (v[1] - 1.65) / 0.7]);
    }
  }

  // Tuck each pair of tyres under the narrowest part of the body above them
  const track = [1, -1].map((side) => {
    const reach = [-0.75, 0, 0.75].map((k) => body.flank(side * axle + k * c.wheelRadius, c.wheelRadius * 1.6)[0]);
    return Math.min(half - 0.03, ...reach) - 0.012 - c.wheelWidth / 2;
  });
  const wx = (sz) => track[sz > 0 ? 0 : 1];
  const corners = [['wheel_fl', 1, 1], ['wheel_fr', -1, 1], ['wheel_rl', 1, -1], ['wheel_rr', -1, -1]];
  if (c.calipers) for (const [name, sx, sz] of corners) {
    const id = name.replace('wheel', 'caliper');
    nodes.set(id, { at: [sx * wx(sz), c.wheelRadius, sz * axle], parent: null, meshes: new Map() });
    trim(id, 'caliper', box(0.05, c.wheelRadius * 0.52, 0.07, 0.02, { at: [sx * (wx(sz) + c.wheelWidth * 0.1), c.wheelRadius, sz * axle - c.wheelRadius * 0.46] }));
  }
  return finish(wheelParts, corners, wx, axle, lowEdge, { skins: [uncut, housePlain], fromShell, patches });

  /** Adds the wheels, then the distant version: two materials and no moving parts. */
  function finish(wheelParts, corners, wx, axle, lowEdge, whole = null) {
  for (const [name, sx, sz] of corners) {
    nodes.set(name, { at: [sx * wx(sz), c.wheelRadius, sz * axle], turn: [0, sx < 0 ? Math.PI : 0, 0], parent: null, meshes: new Map(), share: 'wheel' });
  }
  nodes.get('wheel_fl').meshes.set('trim', wheelParts.map(([colour, mesh]) => {
    const [u, v] = swatch(colour);
    return { mesh, uv: () => [u, v] };
  }));

  const far = { paint: [], trim: [], wheel: [] };
  const near = [...nodes];
  node('far', null);
  for (const [name, n] of near) {
    if (name.startsWith('wheel_') || name.startsWith('caliper_') || name === 'steering_wheel' || name === 'taxi_sign_group' || name === 'windscreen_crack' || name.startsWith('style_b')) continue;
    for (const [material, list] of n.meshes) for (const { mesh, uv } of list) {
      if (whole && (whole.fromShell.has(mesh) || ['bumper_front', 'bumper_rear', 'body_lamps', 'hood'].includes(name)) && !material.startsWith('livery')) continue;
      if (material === 'paint_body') far.paint.push(mesh);
      else if (material === 'canopy' || material === 'frame_paint') put('far', material, c.kind === 'auto' ? simplify(mesh, 0.03, material === 'canopy' ? 120 : 90) : simplify(mesh, 0.012));
      else if (material.startsWith('livery') && (c.box === 'art' || c.cart || c.ambulance || c.module)) put('far', material, c.ambulance ? simplify(offset(mesh, 0.014), 0.003) : mesh, uv);
      else if (material === 'glass_tinted') far.trim.push(['farGlass', mesh]);
      else if (material === 'lens' || material === 'lens_red') far.trim.push([name === 'body_lamps' ? 'farTaillamp' : 'farHeadlamp', offset(mesh, 0.004)]);
      else if (material === 'trim') {
        const colour = PALETTE[Math.floor(uv(mesh.v[0])[0] * PALETTE.length)];
        if (['blackGloss', 'plastic', 'white'].includes(colour) || (c.ambulance && ['steel', 'red'].includes(colour)) || (c.box === 'art' && colour === 'wood') || BIKES[id] || (c.kind === 'auto' && ['blackMatte', 'seat'].includes(colour))) far.trim.push([colour, mesh]);
      }
    }
  }
  if (whole) {
    far.trim.push(...whole.patches);
    if (c.blackRoof) far.trim.push(['blackGloss', whole.skins[1]]);
  }
  for (const [, sx, sz] of corners) {
    const at = [sx * wx(sz), c.wheelRadius, sz * axle];
    far.trim.push(['rubber', solid(new THREE.CylinderGeometry(c.wheelRadius, c.wheelRadius, c.wheelWidth, 14), { at, turn: [0, 0, Math.PI / 2] })]);
    // A dark rim with five spokes: a plain bright disc looks like a toy
    const face = at[0] + sx * (c.wheelWidth / 2 + 0.004);
    const flat = { turn: [0, (sx * Math.PI) / 2, 0] };
    far.wheel.push(['blackMatte', solid(new THREE.CircleGeometry(c.wheelRadius * 0.66, 14), { at: [face, at[1], at[2]], ...flat })]);
    const star = new THREE.BufferGeometry();
    const [points, order] = [[], []];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      for (const [d, w] of [[0.1, -0.2], [0.1, 0.2], [0.64, 0.17], [0.64, -0.17]]) points.push(Math.cos(a + (d < 0.2 ? w * 3 : w)) * c.wheelRadius * d, Math.sin(a + (d < 0.2 ? w * 3 : w)) * c.wheelRadius * d, 0);
      order.push(k * 4, k * 4 + 2, k * 4 + 1, k * 4, k * 4 + 3, k * 4 + 2);
      order.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
    }
    star.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    star.setAttribute('normal', new THREE.Float32BufferAttribute(points.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    star.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((points.length / 3) * 2), 2));
    star.setIndex(order);
    far.wheel.push(['steel', solid(star, { at: [face + sx * 0.006, at[1], at[2]], ...flat })]);
  }
  if (lowEdge !== null) far.trim.push(['underbody', solid(new THREE.BoxGeometry(c.width * 0.78, 0.3, c.length * 0.78), { at: [0, lowEdge + 0.2, 0] })]);
  if (whole) put('far', 'far_paint', simplify(join(whole.skins[0], ...(c.blackRoof ? [] : [whole.skins[1]])), 0.007, 900));
  if (far.paint.length) put('far', 'far_paint', c.kind === 'auto' ? join(...distant.sheets) : simplify(join(...far.paint), 0.015));
  if (c.kind === 'auto') far.trim.push(...distant.trims);
  const byColour = new Map();
  for (const [colour, mesh] of far.trim) byColour.set(colour, [...(byColour.get(colour) ?? []), mesh]);
  for (const [colour, list] of byColour) {
    const [u, v] = swatch(colour);
    put('far', 'far_trim', simplify(join(...list), colour === 'red' || (c.kind === 'auto' && colour === 'rubber') ? 0.001 : whole ? 0.006 : 0.02, 500), () => [u, v]);
  }
  for (const [colour, mesh] of far.wheel) {
    const [u, v] = swatch(colour);
    put('far', 'far_trim', mesh, () => [u, v]);
  }
  // The distant model is drawn from both sides, see farFleet.ts
  return nodes;
  }
}

/** Fewer triangles where the surface is flat, moving nothing further than `error` metres. */
function simplify(mesh, error, limit = Infinity, bend = 0.03) {
  if (mesh.t.length < 40) return mesh;
  // Vertices that match in place and direction become one
  const ids = new Map();
  const v = [];
  const remap = mesh.v.map((p) => {
    const key = `${Math.round(p[0] * 8192)},${Math.round(p[1] * 8192)},${Math.round(p[2] * 8192)},${Math.round(p[3] * 30)},${Math.round(p[4] * 30)},${Math.round(p[5] * 30)}`;
    if (!ids.has(key)) ids.set(key, v.push(p) - 1);
    return ids.get(key);
  });
  const index = [];
  for (const t of mesh.t) {
    const [a, b, c] = t.map((i) => remap[i]);
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  const position = new Float32Array(v.flatMap((p) => p.slice(0, 3)));
  const normal = new Float32Array(v.flatMap((p) => p.slice(3, 6)));
  let [small] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index), position, 3, normal, 3, [bend, bend, bend], null, 0, error, ['ErrorAbsolute']);
  if (small.length / 3 > limit) [small] = MeshoptSimplifier.simplifySloppy(new Uint32Array(index), position, 3, null, limit * 3, 0.1);
  const t = [];
  for (let i = 0; i < small.length; i += 3) t.push([small[i], small[i + 1], small[i + 2]]);
  return { v, t };
}

const MATERIALS = {
  paint_body: { metal: 0.35, rough: 0.3 },
  seam: { color: [0.01, 0.01, 0.01, 1], rough: 0.95 },
  glass_tinted: { color: [0.02, 0.03, 0.04, 0.6], rough: 0.05 },
  glass_inner: { color: [0.02, 0.03, 0.04, 0.2], rough: 0.05 },
  lens: { color: [0.9, 0.95, 1, 0.16], rough: 0.04 },
  lens_red: { color: [0.2, 0.005, 0.008, 0.6], rough: 0.04 },
  headlight_l: { color: [0.85, 0.87, 0.9, 1], glow: [1, 0.95, 0.86], rough: 0.15 },
  headlight_r: { color: [0.85, 0.87, 0.9, 1], glow: [1, 0.95, 0.86], rough: 0.15 },
  taillight: { color: [0.42, 0.01, 0.012, 1], glow: [1, 0.004, 0.003], rough: 0.2 },
  brakelight: { color: [0.5, 0.012, 0.014, 1], glow: [1, 0.006, 0.004], rough: 0.2 },
  reverselight: { color: [0.75, 0.76, 0.78, 1], glow: [1, 1, 1], rough: 0.2 },
  indicator_l: { color: [0.62, 0.22, 0.02, 1], glow: [1, 0.42, 0.02], rough: 0.25 },
  indicator_r: { color: [0.62, 0.22, 0.02, 1], glow: [1, 0.42, 0.02], rough: 0.25 },
  canopy: { color: [0.01, 0.1, 0.4, 1], rough: 0.75 },
  frame_paint: { color: [0.7, 0.36, 0.01, 1], rough: 0.35 },
  taxi_sign: { color: [1, 1, 1, 1], glow: [1, 1, 1], rough: 0.35 },
  ward_light: { color: [1, 1, 0.97, 1], glow: [1, 1, 0.94], rough: 0.5 },
  lightbar_red: { color: [0.5, 0.01, 0.01, 1], glow: [1, 0.03, 0.02], rough: 0.15 },
  lightbar_blue: { color: [0.01, 0.06, 0.5, 1], glow: [0.05, 0.2, 1], rough: 0.15 },
};

async function write(id, c, file) {
  const nodes = buildCar(id, c);
  // From afar the plain body of the same outline: with the fine edges in it there are too many triangles, and pressed into few they crumple
  if (c.hd) nodes.set('far', buildCar(id.replace(/_hd$/, ''), CLASSES[id.replace(/_hd$/, '')]).get('far'));
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(id);
  const materials = new Map();
  const material = (name) => {
    if (!materials.has(name)) {
      const s = MATERIALS[name] ?? {};
      const m = doc.createMaterial(name).setMetallicFactor(s.metal ?? 0).setRoughnessFactor(s.rough ?? 0.5).setBaseColorFactor(s.color ?? [1, 1, 1, 1]);
      if (name === 'paint_body') {
        const p = new THREE.Color(PAINT[id] ?? '#94a3b8');
        m.setBaseColorFactor([p.r, p.g, p.b, 1]);
      }
      if (s.glow) m.setEmissiveFactor(s.glow);
      if (s.color?.[3] < 1) m.setAlphaMode('BLEND');
      materials.set(name, m);
    }
    return materials.get(name);
  };
  const root = doc.createNode(id);
  scene.addChild(root);
  const made = new Map();
  const origin = new Map();
  let triangles = 0, farTriangles = 0;
  const make = (name) => {
    if (made.has(name)) return made.get(name);
    const n = nodes.get(name);
    const parent = n.parent ? make(n.parent) : root;
    const base = n.parent ? origin.get(n.parent) : [0, 0, 0];
    const gn = doc.createNode(name).setTranslation(n.at.map((v, i) => v - (n.parent ? base[i] : 0)));
    if (n.extras) gn.setExtras(n.extras);
    if (n.turn) gn.setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.turn)).toArray());
    parent.addChild(gn);
    made.set(name, gn);
    origin.set(name, n.at);
    return gn;
  };
  const shared = new Map();
  for (const [name, n] of nodes) {
    const gn = make(name);
    // Parts are modelled in the car's own axes, except wheels and the steering wheel
    const local = n.turn ? [0, 0, 0] : n.at;
    for (const [mat, list] of n.meshes) {
      const v = [], uv = [], index = [];
      const reduce = name !== 'far';
      const groups = new Map();
      for (const item of list) {
        // Palette colours are told apart by their swatch, pictures by their own mapping: the
        // two sides of a car share the code of it but not the direction
        const key = !item.uv ? '' : mat === 'trim' || mat === 'far_trim' ? item.uv([0, 0, 0, 0, 0, 0]).join() : item.uv;
        groups.set(key, [...(groups.get(key) ?? []), item]);
      }
      for (const items of groups.values()) {
        let mesh = join(...items.map((i) => i.mesh));
        if (reduce) mesh = c.hd && mat === 'seam' ? simplify(mesh, 0.003) : mat === 'seam' || ROUGH.has(items[0].colour) ? simplify(mesh, 0.011) : c.hd && mat === 'paint_body' ? simplify(mesh, name === 'bumper_front' ? 0.0016 : 0.0011, Infinity, /hull|door/.test(name) ? 0.12 : 0.05) : simplify(mesh, c.hd ? (mat === 'paint_body' ? 0.0011 : name.startsWith('wheel') ? 0.0052 : name === 'bumper_front' ? 0.0042 : /light$/.test(mat) ? 0.005 : 0.0026) : c.kind === 'auto' || c.cart ? 0.0028 : name.startsWith('wheel') ? 0.0024 : name === 'bumper_front' && mat === 'trim' ? 0.0032 : 0.0013);
        const map = new Map();
        for (const t of mesh.t) for (const i of t) {
          if (!map.has(i)) {
            map.set(i, v.length);
            v.push(mesh.v[i]);
            uv.push(items[0].uv ? items[0].uv(mesh.v[i]) : [0, 0]);
          }
          index.push(map.get(i));
        }
      }
      if (index.length === 0) continue;
      if (process.env.VERBOSE) console.log('  ', name, mat, index.length / 3);
      if (name === 'far') farTriangles += index.length / 3;
      else triangles += (index.length / 3) * (name === 'wheel_fl' ? (BIKES[id] ? (c.cart ? 3 : 2) : c.kind === 'auto' ? 3 : 4) : 1);
      const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
      const prim = doc.createPrimitive().setMaterial(material(mat)).setIndices(acc('SCALAR', v.length > 65535 ? new Uint32Array(index) : new Uint16Array(index)))
        .setAttribute('POSITION', acc('VEC3', new Float32Array(v.flatMap((p) => [0, 1, 2].map((k) => Math.round((p[k] - local[k]) * 8192) / 8192)))))
        .setAttribute('NORMAL', acc('VEC3', new Float32Array(v.flatMap((p) => p.slice(3, 6)))));
      if (uv.some(([a, b]) => a || b)) prim.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv.flat())));
      const mesh = doc.createMesh(`${name}_${mat}`).addPrimitive(prim);
      if (n.share) shared.set(mat, mesh);
      const direct = ['body_hull', 'hood', 'roof_cap'].includes(name) && !gn.getMesh();
      if (direct) gn.setMesh(mesh);
      else gn.addChild(doc.createNode(`${name}_${mat}`).setMesh(mesh));
    }
  }
  for (const name of ['wheel_fr', 'wheel_rl', 'wheel_rr'].filter((n) => made.has(n))) for (const [mat, mesh] of shared) made.get(name).addChild(doc.createNode(`${name}_${mat}`).setMesh(mesh));

  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ pattern: /^NORMAL$/, quantizeNormal: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE).registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  await io.write(file, doc);
  console.log(`${id}: ${triangles} triangles near, ${farTriangles} far, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

const [, , outDir = 'public/assets/models', ...only] = process.argv;
fs.mkdirSync(outDir, { recursive: true });
for (const [id, c] of Object.entries({ ...CLASSES, ...BIKES })) if (!only.length || only.includes(id)) await write(id, c, path.join(outDir, `${id}.glb`));
