/**
 * The three-wheeled auto-rickshaw of South Asian streets: an upright front with a tall flat
 * windscreen, a long mudguard over one small wheel, completely open sides with a flat floor, a
 * canvas roof on tubes, one seat for the driver and a bench behind a rail. Drawn from the
 * type, not from one make; no badge.
 *
 * Two looks share the file. `style_a`: two big lamps side by side, the hood folded behind the
 * bench. `style_b`: round lamps low in the panel, the hood closed at the back with a window.
 * The game shows the one that goes with the paint (src/3d/vehicleBuilder.ts).
 */
import * as THREE from 'three';
import { cut, empty, flip, join, lerp, offset, rim, rrect, shade, solid, turned } from './mesh.mjs';
import { ball, box, driverOf, rod, wheel } from './parts.mjs';

/** A curved sheet from a function of two numbers between 0 and 1, seen from both sides. */
function sheet(at, nu, nv, thick = 0.012) {
  const m = leaf(at, nu, nv);
  return join(m, flip(offset(m, -thick)), rim(m, thick), rim(m, thick, true));
}
/** The same with one side only, for the distant shape, which is drawn from both sides. */
function leaf(at, nu, nv) {
  const m = empty();
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) m.v.push([...at(i / nu, k / nv), 0, 0, 0, 0, 0]);
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
    const p = i * (nv + 1) + k, q = p + nv + 1;
    m.t.push([p, q, q + 1], [p, q + 1, p + 1]);
  }
  return shade(m);
}
const tube = (points, r, steps = 24, around = 8, tension = 0.5) => solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', tension), steps, r, around));
const both = (make) => join(make(1), make(-1));

export function buildRickshaw(c, { put, trim, node, distant }) {
  const R = c.wheelRadius;
  const axle = c.wheelbase / 2;
  const floor = 0.33;
  const w = 0.6;
  /** The windscreen leans back only a little. */
  const face = (y) => lerp(0.84, 0.71, (y - 0.96) / 0.66);
  const top = 1.66;

  // ---- Front: a flat panel that goes round into the sides ---------------------
  const plan = (y) => {
    const low = Math.max(0, (0.62 - y) / 0.26);
    return { half: 0.6 - low * 0.09, z: face(0.96) + 0.015 - low * low * 0.07 };
  };
  const panelAt = (u, v) => {
    const y = lerp(0.36, 0.965, v);
    const { half, z } = plan(y);
    // Flat over most of the width, then a quarter turn backwards
    const s = u * 2 - 1;
    const flat = 0.66;
    const a = Math.max(0, (Math.abs(s) - flat) / (1 - flat)) * 1.45;
    const r = half * (1 - 0.7);
    return [Math.sign(s) * (Math.min(Math.abs(s) / flat, 1) * half * 0.7 + Math.sin(a) * r), y, z - (1 - Math.cos(a)) * r * 1.15 - 0.006 * s * s];
  };
  const panel = sheet(panelAt, 36, 10);
  distant.paint(leaf(panelAt, 18, 4));
  put('body_hull', 'paint_body', panel);
  // Pressed line across the panel, and the lower edge
  put('chassis', 'paint_body', tube([[-0.44, 0.955, face(0.96) + 0.02], [0, 0.962, face(0.96) + 0.028], [0.44, 0.955, face(0.96) + 0.02]], 0.014));
  trim('chassis', 'blackMatte', tube([[-0.5, 0.36, 0.66], [-0.36, 0.355, 0.75], [0, 0.35, 0.78], [0.36, 0.355, 0.75], [0.5, 0.36, 0.66]], 0.014));

  // ---- Windscreen in its painted frame ----------------------------------------
  const pane = solid(new THREE.PlaneGeometry(1.22, 0.76, 40, 30), { at: [0, 1.31, 0] });
  const outline = rrect(0, 1.31, 0.585, 0.355, 0.13);
  const [whole] = cut(pane, (p) => Math.max(outline(p.x, p.y), -(p.y - 0.965)));
  const inner = rrect(0, 1.315, 0.535, 0.3, 0.09);
  const [glass, frame] = cut(whole, (p) => inner(p.x, p.y));
  const lean = (m) => ({ v: m.v.map((v) => [v[0], v[1], face(v[1]) - 0.035 * (v[0] / 0.6) ** 2, 0, 0, 1, 0, 0]), t: m.t });
  const ring = shade(lean(frame));
  put('chassis', 'frame_paint', join(offset(ring, 0.016), flip(offset(ring, -0.016)), rim(offset(ring, 0.016), 0.032), rim(offset(ring, 0.016), 0.032, true)));
  const window = shade(lean(glass));
  put('chassis', 'glass_tinted', window);
  put('windscreen_crack', 'crack', offset(window, 0.004), (v) => [0.5 + v[0] / 1.07, (v[1] - 1.015) / 0.6]);
  trim('chassis', 'blackMatte', join(rod([0.12, 0.985, face(0.98) + 0.03], [-0.24, 1.2, face(1.2) + 0.022], 0.007, 0.005, 6), ball(0.016, { at: [0.12, 0.985, face(0.98) + 0.025] }, 8)));

  // ---- Front wheel: fork, spring and the long mudguard --------------------------
  const guardAt = (u, v) => {
    // From the panel over the wheel to a tongue in front of it
    const a = lerp(2.55, 0.12, u);
    const r = R + 0.055 + 0.03 * Math.max(0, 0.9 - a);
    const s = v * 2 - 1;
    const width = lerp(0.115, 0.075, u);
    return [s * width, R + Math.sin(a) * r - 0.035 * s * s, axle + Math.cos(a) * r + (u > 0.75 ? (u - 0.75) * 0.22 : 0)];
  };
  const guard = sheet(guardAt, 26, 8, 0.008);
  distant.paint(leaf(guardAt, 10, 4));
  put('chassis', 'paint_body', guard);
  // The ridge that joins it to the panel
  const ridgeAt = (u, v) => {
    const z = lerp(0.8, axle + 0.12, u), a = (v * 2 - 1) * 1.45;
    const half = lerp(0.2, 0.1, u), y = lerp(0.62, R * 2 + 0.05, Math.sqrt(u));
    return [Math.sin(a) * half, y - (1 - Math.cos(a)) * lerp(0.22, 0.05, u), z];
  };
  put('chassis', 'paint_body', sheet(ridgeAt, 12, 12, 0.008));
  distant.paint(leaf(ridgeAt, 4, 8));
  trim('chassis', 'blackMatte', both((s) => join(rod([s * 0.075, R, axle], [s * 0.075, 0.5, axle - 0.1], 0.017), rod([s * 0.075, 0.5, axle - 0.1], [0, 0.62, 0.79], 0.02))));
  const coils = [];
  for (let i = 0; i < 7; i++) coils.push(solid(new THREE.TorusGeometry(0.027, 0.006, 5, 12), { at: [0.105, R + 0.05 + i * 0.022, axle - 0.02 - i * 0.008], turn: [Math.PI / 2 + 0.35, 0, 0] }));
  trim('chassis', 'steel', join(...coils));

  // ---- Floor, step and sills -----------------------------------------------------
  trim('chassis', 'blackMatte', join(box(1.16, 0.03, 1.5, 0.008, { at: [0, floor, -0.05] }), ...[-3, -2, -1, 0, 1, 2, 3].map((i) => box(0.02, 0.008, 0.7, 0.003, { at: [i * 0.14, floor + 0.018, 0.33] }))));
  put('chassis', 'paint_body', both((s) => join(box(0.035, 0.085, 1.5, 0.012, { at: [s * 0.6, floor - 0.028, -0.05] }), box(0.06, 0.02, 1.02, 0.008, { at: [s * 0.625, floor + 0.012, 0.1] }))));
  trim('chassis', 'underbody', box(0.95, 0.12, 1.9, 0.03, { at: [0, 0.25, -0.3] }));

  // ---- Rear: guard panels beside the bench, boxy wings, engine door ---------------
  const zf = -0.5, zr = -1.33;
  for (const s of [1, -1]) {
    // Side panel: straight top, front edge that falls forward to the step
    const [plate] = cut(solid(new THREE.PlaneGeometry(1.0, 0.7, 30, 20), { turn: [0, Math.PI / 2, 0], at: [0, 0.68, -0.9] }), (p) => {
      const slope = zf - (p.y - 0.36) * 0.42;
      return Math.max(rrect(-0.92, 0.64, 0.42, 0.29, 0.06)(p.z, p.y), p.z - slope);
    });
    const outer = { v: plate.v.map((v) => [s * 0.615, v[1], v[2], s, 0, 0, 0, 0]), t: s > 0 ? plate.t : plate.t.map(([a, b, d]) => [a, d, b]) };
    put('chassis', 'paint_body', join(outer, flip(offset(outer, -0.02)), rim(outer, 0.02), rim(outer, 0.02, true)));
    // From afar: the plate with its sloping front, the rail as an edge, the wing
    const corners = [[-1.33, 0.36], [-1.33, 0.935], [zf - 0.24, 0.935], [zf, 0.36]];
    distant.paint({ v: corners.map(([z, y]) => [s * 0.615, y, z, s, 0, 0, 0, 0]), t: s > 0 ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]] });
    distant.paint(solid(new THREE.BoxGeometry(0.04, 0.035, 0.6), { at: [s * 0.603, 0.935, -1.03] }));
    distant.paint(solid(new THREE.BoxGeometry(0.17, 0.09, 0.62), { at: [s * 0.578, R * 2 + 0.03, -axle] }));
    distant.paint(solid(new THREE.BoxGeometry(0.05, 0.085, 1.5), { at: [s * 0.61, floor - 0.024, -0.05] }));
    distant.trim('farHeadlamp', solid(new THREE.PlaneGeometry(0.2, 0.15), { at: [s * 0.235, 0.775, face(0.96) + 0.03] }));
    distant.trim('farTaillamp', solid(new THREE.PlaneGeometry(0.08, 0.17), { at: [s * 0.5, 0.66, zr - 0.02], turn: [0, Math.PI, 0] }));
    // Rounded rail on top of it
    put('chassis', 'paint_body', tube([[s * 0.607, 0.9, zf - 0.23], [s * 0.607, 0.935, zf - 0.3], [s * 0.607, 0.935, -1.0], [s * 0.6, 0.93, -1.3]], 0.017));
    // Flat wing with its skirt
    const wing = both((k) => (k === s ? join(box(0.17, 0.035, 0.62, 0.014, { at: [s * 0.575, R * 2 + 0.055, -axle] }), box(0.02, 0.1, 0.62, 0.008, { at: [s * 0.652, R * 2 + 0.01, -axle] })) : empty()));
    put('chassis', 'paint_body', wing);
  }
  const backAt = (u, v) => {
    const a = (u * 2 - 1), y = lerp(0.36, 0.93, v);
    return [a * 0.61, y, zr + 0.05 * Math.abs(a) ** 6 + 0.035 * (1 - v) * (1 - v)];
  };
  const back = sheet(backAt, 24, 8);
  distant.paint(flip(leaf(backAt, 8, 2)));
  put('chassis', 'paint_body', back);
  const louvres = [];
  for (let i = 0; i < 6; i++) louvres.push(box(0.5, 0.012, 0.012, 0.004, { at: [0, 0.66 + i * 0.03, zr - 0.006] }));
  trim('chassis', 'blackMatte', join(...louvres, both((s) => box(0.012, 0.03, 0.02, 0.005, { at: [s * 0.28, 0.62, zr - 0.01] }))));
  trim('bumper_rear', 'blackMatte', tube([[-0.58, 0.4, zr + 0.04], [-0.5, 0.39, zr - 0.05], [0.5, 0.39, zr - 0.05], [0.58, 0.4, zr + 0.04]], 0.017, 24, 8, 0.2));
  trim('chassis', 'alloyDark', join(rod([0.3, 0.24, -0.9], [0.3, 0.24, -1.34], 0.03), rod([-0.5, R, -axle], [0.5, R, -axle], 0.022)));

  // ---- Tubes that carry the roof ----------------------------------------------------
  trim('chassis', 'blackMatte', join(
    both((s) => join(
      // Straight front post beside the windscreen, a thin bar half way, one behind the bench
      rod([s * 0.6, 0.93, 0.7], [s * 0.598, top - 0.03, 0.62], 0.018), rod([s * 0.6, floor, -0.13], [s * 0.6, top - 0.02, -0.13], 0.011), rod([s * 0.603, 0.93, -0.84], [s * 0.6, top - 0.02, -0.84], 0.014),
      rod([s * 0.6, top - 0.03, 0.74], [s * 0.6, top - 0.03, -1.05], 0.014),
      // Mirror stalk
      tube([[s * 0.59, 1.16, 0.72], [s * 0.68, 1.2, 0.8], [s * 0.735, 1.31, 0.82]], 0.007, 12, 6)
    )),
    rod([-0.6, 0.93, -0.02], [0.6, 0.93, -0.02], 0.013), rod([-0.6, 0.68, -0.02], [0.6, 0.68, -0.02], 0.011), rod([-0.6, floor, -0.02], [-0.6, 0.93, -0.02], 0.012), rod([0.6, floor, -0.02], [0.6, 0.93, -0.02], 0.012), rod([0, floor, -0.02], [0, 0.93, -0.02], 0.01)
  ));
  const glassOf = (s) => solid(new THREE.CircleGeometry(0.058, 18), { at: [s * 0.735, 1.375, 0.808], turn: [0, Math.PI, 0] });
  trim('chassis', 'chrome', join(glassOf(1), glassOf(-1)));
  trim('chassis', 'blackMatte', both((s) => ball(0.066, { at: [s * 0.735, 1.375, 0.822], scale: [1, 1, 0.36] }, 14)));
  // Straps to hold on to
  trim('chassis', 'plastic', both((s) => tube([[s * 0.5, top - 0.03, -0.42], [s * 0.5, top - 0.2, -0.36], [s * 0.5, top - 0.23, -0.42], [s * 0.5, top - 0.2, -0.48], [s * 0.5, top - 0.03, -0.42]], 0.009, 18, 6)));

  // ---- Roof cloth --------------------------------------------------------------------
  const roofY = (x, z) => top + 0.045 - 0.055 * (Math.abs(x) / 0.63) ** 3 - 0.02 * Math.max(0, z - 0.6) * 6 * 0.3 - 0.008 * Math.sin(((z + 0.13) / 0.62) * Math.PI * 2) ** 2;
  const zRoof = [0.86, -1.1];
  const cloth = sheet((u, v) => {
    const s = u * 2 - 1, z = lerp(zRoof[0], zRoof[1], v);
    // Over the edge it hangs down as a hem
    const flat = 0.8, x = Math.min(1, Math.abs(s) / flat) * 0.632;
    const drop = Math.max(0, (Math.abs(s) - flat) / (1 - flat));
    return [Math.sign(s) * (x + 0.012 * Math.sin(drop * 2.6)), roofY(x, z) - drop * 0.105 - (drop ? 0.006 * Math.sin(z * 26) * drop : 0), z];
  }, 40, 36, 0.008);
  put('chassis', 'canopy', cloth);
  put('chassis', 'canopy', join(
    sheet((u, v) => [(u * 2 - 1) * 0.63, roofY((u * 2 - 1) * 0.63, zRoof[0]) - v * 0.07, zRoof[0] + 0.004], 20, 2, 0.006),
    both((s) => rod([s * 0.644, top - 0.115, zRoof[0]], [s * 0.644, top - 0.115, zRoof[1]], 0.006, 0.006, 6))
  ));

  // a: the back half of the hood lies folded behind the bench
  put('style_a_hood', 'canopy', join(...[0, 1, 2, 3].map((i) => tube([[-0.6, 0.96 + i * 0.012, -0.98 - i * 0.03], [-0.57, 1.0 + i * 0.022, -1.2 - i * 0.03], [0, 1.03 + i * 0.03, -1.25 - i * 0.032], [0.57, 1.0 + i * 0.022, -1.2 - i * 0.03], [0.6, 0.96 + i * 0.012, -0.98 - i * 0.03]], 0.034 - i * 0.003, 26, 8, 0.4))));
  trim('style_a_hood', 'blackMatte', both((s) => rod([s * 0.6, 0.93, -1.1], [s * 0.6, top - 0.03, -1.06], 0.012)));
  // b: closed at the back, with a small window
  const wrap = sheet((u, v) => {
    const s = u * 2 - 1, y = lerp(0.92, top + 0.02, v);
    const a = Math.max(0, (Math.abs(s) - 0.52) / 0.48) * 1.5;
    const zb = lerp(-1.31, -1.1, v ** 1.4);
    const side = Math.max(0, (Math.abs(s) - 0.72) / 0.28);
    return [Math.sign(s) * Math.min(0.632, Math.min(1, Math.abs(s) / 0.52) * 0.5 + Math.sin(Math.min(a, 1.5)) * 0.132), y, zb + (1 - Math.cos(Math.min(a, 1.5))) * 0.1 + side * lerp(0.42, 0.2, v)];
  }, 44, 14, 0.008);
  const hole = rrect(0, 1.36, 0.24, 0.1, 0.03);
  const [seen, hood] = cut(wrap, (p) => (Math.abs(p.x) < 0.35 ? hole(p.x, p.y) : 1));
  put('style_b_hood', 'canopy', hood);
  put('style_b_hood', 'glass_tinted', seen);

  // ---- Seats -----------------------------------------------------------------------
  const rolls = (width, y, z, height, lean0) => join(...Array.from({ length: Math.round(width / 0.115) }, (_, i, n = Math.round(width / 0.115)) => box(width / n - 0.004, height, 0.09, 0.035, { at: [(i - (n - 1) / 2) * (width / n), y, z], turn: [lean0, 0, 0] })));
  const cushion = (width, y, z, deep) => join(...Array.from({ length: 4 }, (_, i) => box(width, 0.1, deep / 4 - 0.003, 0.03, { at: [0, y, z + (i - 1.5) * (deep / 4)] })));
  trim('chassis', 'seat', join(
    cushion(0.46, 0.64, c.seats[0] + 0.02, 0.36), rolls(0.46, 0.86, c.seats[0] - 0.19, 0.24, -0.1),
    cushion(1.13, 0.64, c.seats[1] + 0.02, 0.42), rolls(1.13, 0.92, c.seats[1] - 0.26, 0.42, -0.16)
  ));
  trim('chassis', 'blackMatte', join(box(0.4, 0.26, 0.32, 0.03, { at: [0, 0.46, c.seats[0]] }), box(1.12, 0.25, 0.4, 0.02, { at: [0, 0.46, c.seats[1]] })));
  // Shelf under the windscreen with the one dial
  trim('chassis', 'cabin', join(box(1.0, 0.05, 0.17, 0.02, { at: [0, 0.93, 0.72] }), box(0.95, 0.3, 0.03, 0.01, { at: [0, 0.8, 0.78] })));

  // ---- Lamps ------------------------------------------------------------------------
  const z0 = face(0.96) + 0.02;
  if (c.hd) {
    // A housing one looks into: bowl, bulb and a pane in front
    const bowl = (r, deep) => turned([[r, 0.012], [r * 0.93, 0.004], [r * 0.72, -deep * 0.55], [r * 0.4, -deep * 0.92], [0, -deep]], 28);
    const facing = (m, x, y, z) => ({ v: m.v.map(([a, b, d, na, nb, nd, ...rest]) => [x - d, y + b, z + a, -nd, nb, na, ...rest]), t: m.t });
    for (const [name, s] of [['headlight_l', 1], ['headlight_r', -1]]) {
      const [ax, ay, bx, by] = [s * 0.235, 0.775, s * 0.29, 0.62];
      trim('style_a_lamps', 'blackMatte', box(0.265, 0.21, 0.028, 0.05, { at: [ax, ay, z0 - 0.006] }));
      const frame = solid(new THREE.PlaneGeometry(0.262, 0.207, 40, 32), { at: [ax, ay, z0 + 0.03] });
      const [, border] = cut(frame, (p) => rrect(ax, ay, 0.111, 0.084, 0.03)(p.x, p.y));
      const [bezel] = cut(border, (p) => rrect(ax, ay, 0.1305, 0.103, 0.045)(p.x, p.y));
      trim('style_a_lamps', 'chrome', join(bezel, rim(bezel, 0.036), rim(bezel, 0.036, true)));
      trim('style_a_lamps', 'chrome', facing(bowl(0.08, 0.018), ax, ay, z0 + 0.028));
      put('style_a_lamps', name, ball(0.036, { at: [ax, ay, z0 + 0.02], scale: [1, 1, 0.45] }, 16));
      put('style_a_lamps', 'lens', box(0.224, 0.17, 0.012, 0.03, { at: [ax, ay, z0 + 0.03] }));
      trim('style_b_lamps', 'blackMatte', solid(new THREE.CylinderGeometry(0.084, 0.07, 0.05, 28), { at: [bx, by, z0 - 0.012], turn: [Math.PI / 2, 0, 0] }));
      trim('style_b_lamps', 'chrome', join(solid(new THREE.TorusGeometry(0.083, 0.011, 10, 32), { at: [bx, by, z0 + 0.018] }), facing(bowl(0.078, 0.014), bx, by, z0 + 0.016)));
      put('style_b_lamps', name, ball(0.034, { at: [bx, by, z0 + 0.02], scale: [1, 1, 0.5] }, 16));
      put('style_b_lamps', 'lens', solid(new THREE.SphereGeometry(0.078, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), { at: [bx, by, z0 + 0.018], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.32] }));
    }
    // Pressed field between the lamps and one on each side panel, as thin sheet needs them
    put('chassis', 'paint_body', both((s) => tube([[s * 0.615 + s * 0.002, 0.8, -0.86], [s * 0.617, 0.8, -1.2], [s * 0.617, 0.56, -1.24], [s * 0.617, 0.5, -0.78], [s * 0.617, 0.8, -0.86]], 0.007, 40, 6, 0.1)));
    put('chassis', 'paint_body', tube([[-0.4, 0.5, z0 - 0.012], [-0.2, 0.52, z0 - 0.004], [0, 0.525, z0 - 0.002], [0.2, 0.52, z0 - 0.004], [0.4, 0.5, z0 - 0.012]], 0.008, 24, 6));
    // Tail lamps on a black plate
    trim('chassis', 'blackGloss', both((s) => box(0.1, 0.27, 0.014, 0.03, { at: [s * 0.5, 0.7, zr - 0.005] })));
    trim('chassis', 'chrome', both((s) => join(...[0.79, 0.7, 0.61].map((y) => solid(new THREE.TorusGeometry(0.04, 0.004, 6, 22), { at: [s * 0.5, y, zr - 0.013] })))));
  }
  for (const [name, s] of c.hd ? [] : [['headlight_l', 1], ['headlight_r', -1]]) {
    put('style_a_lamps', name, box(0.225, 0.17, 0.03, 0.045, { at: [s * 0.235, 0.775, z0 + 0.008] }));
    put('style_b_lamps', name, solid(new THREE.SphereGeometry(0.078, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), { at: [s * 0.29, 0.62, z0 + 0.004], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.45] }));
  }
  if (!c.hd) trim('style_a_lamps', 'blackGloss', both((s) => box(0.265, 0.21, 0.03, 0.055, { at: [s * 0.235, 0.775, z0 - 0.004] })));
  if (!c.hd) trim('style_a_lamps', 'chrome', both((s) => solid(new THREE.TorusGeometry(0.062, 0.006, 6, 24), { at: [s * 0.235, 0.775, z0 + 0.024] })));
  if (!c.hd) trim('style_b_lamps', 'chrome', both((s) => solid(new THREE.TorusGeometry(0.083, 0.011, 8, 26), { at: [s * 0.29, 0.62, z0 + 0.004] })));
  for (const [name, s] of [['indicator_l', 1], ['indicator_r', -1]]) {
    put('chassis', name, join(box(0.075, 0.045, 0.03, 0.014, { at: [s * 0.44, 0.88, z0 - 0.022], turn: [0, s * 0.45, 0] }), ball(0.032, { at: [s * 0.5, 0.79, zr - 0.012], scale: [1, 1, 0.5] }, 12)));
  }
  put('chassis', 'taillight', both((s) => ball(0.04, { at: [s * 0.5, 0.7, zr - 0.014], scale: [1, 1, 0.5] }, 14)));
  put('chassis', 'brakelight', both((s) => ball(0.034, { at: [s * 0.5, 0.61, zr - 0.012], scale: [1, 1, 0.5] }, 14)));
  node('plate_rear', 'chassis', [0, 0.5, zr - 0.012]).turn = [0, Math.PI, 0];

  // ---- Driver and handlebar -------------------------------------------------------------
  const cab = driverOf(c, 0);
  for (const [colour, mesh] of cab.driver) trim('driver', colour, mesh);
  const [, wy, wz] = cab.wheelAt;
  node('driver').extras = { figure: { hip: [0, c.seatY + 0.17, c.seats[0] - 0.02], hands: [0.25, wy, wz - 0.03], feet: [0.17, floor + 0.05, c.seats[0] + 0.46], lean: 0.05, knees: 0.12 } };
  node('steering_wheel', 'chassis', cab.wheelAt).turn = [0.42, 0, 0];
  trim('steering_wheel', 'cabin', join(rod([-0.27, 0.02, -0.05], [0, 0, 0], 0.014), rod([0.27, 0.02, -0.05], [0, 0, 0], 0.014), rod([0, 0, 0], [0, -0.42, 0.13], 0.022)));

  // Lit sign on the roof
  const y = top + 0.055, z = 0.36;
  node('taxi_sign_group', 'chassis', [0, 0, 0]);
  const lit = box(0.42, 0.115, 0.13, 0.028, { at: [0, y + 0.075, z] });
  put('taxi_sign_group', 'taxi_sign', lit, (v) => [v[5] >= 0 ? (v[0] + 0.21) / 0.42 : (0.21 - v[0]) / 0.42, (v[1] - y - 0.0175) / 0.115]);
  trim('taxi_sign_group', 'blackMatte', box(0.47, 0.025, 0.17, 0.01, { at: [0, y + 0.006, z] }));

  // Small wheels with a chrome cap, seen from both sides
  const parts = wheel(R, c.wheelWidth, 6, false, { size: 0.6, open: true, fine: c.hd }).filter(([name]) => name === 'rubber' || name === 'sidewall');
  const h = c.wheelWidth / 2, rim0 = R * 0.62;
  const dish = turned([[rim0, h * 0.86], [rim0 * 0.94, h * 0.9], [rim0 * 0.84, h * (c.hd ? 0.12 : 0.45)], [rim0 * 0.5, h * (c.hd ? 0.02 : 0.34)], [rim0 * 0.46, h * (c.hd ? 0.4 : 0.62)]], c.hd ? 36 : 26);
  const cap = turned((c.hd ? [[rim0 * 0.46, h * 0.4], [rim0 * 0.4, h * 0.62], [rim0 * 0.2, h * 0.74], [0, h * 0.76]] : [[rim0 * 0.46, h * 0.62], [rim0 * 0.4, h * 0.86], [rim0 * 0.2, h * 0.98], [0, h]]), 24);
  const other = (m) => ({ v: m.v.map(([x, a, b, nx, ny, nz, ...rest]) => [-x, a, b, -nx, ny, nz, ...rest]), t: m.t.map(([a, b, d]) => [a, d, b]) });
  return [...parts, ['alloy', join(dish, other(dish))], ['chrome', join(cap, other(cap))]];
}

export const RICKSHAW = {
  kind: 'auto', rickshaw: true, length: 2.7, width: 1.3, height: 1.75, wheelbase: 1.9, wheelRadius: 0.2, wheelWidth: 0.1, track: 0.54,
  reach: 0.41, seats: [0.18, -0.62], seatY: 0.56, wheelY: 1.02, bonnetY: 0.96, top: [[-1, 0.93], [1, 0.96]],
  door: { front: 0.6, split: -0.13, rear: -0.13 },
  cabin: { base: 0.93, cowl: 0.84, header: 0.72, rearHeader: -1.1, rearBase: -1.3, baseHalf: 0.6, roofHalf: 0.6, roof: [[-1, 1.68], [0, 1.7], [1, 1.66]] },
};
