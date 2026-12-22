/**
 * Shapes of the generated vehicles, in metres. z points forward, x to the left.
 * Lengths, widths and wheel sizes match VEHICLE_CATALOG in src/constants.ts.
 * All designs are invented; none copies a real model.
 */
const sedan = {
  length: 4.58, width: 1.84, height: 1.44, wheelbase: 2.74, wheelRadius: 0.35, wheelWidth: 0.23,
  archRadius: 0.392, flare: 0.012, flareWidth: 0.07, spokes: 10,
  planFront: 5.6, planRear: 6.6, edge: 0.04, crease: 0.014,
  // Height of the bonnet edge, belt line and boot edge from tail (-1) to nose (1)
  top: [[-1, 0.9], [-0.9, 0.945], [-0.7, 0.955], [-0.35, 0.94], [0.36, 0.925], [0.6, 0.895], [0.85, 0.825], [0.95, 0.785], [1, 0.765]],
  bottom: [[-1, 0.27], [-0.85, 0.22], [-0.6, 0.19], [0.6, 0.19], [0.85, 0.2], [1, 0.22]],
  crown: [[-1, 0.02], [-0.7, 0.03], [0.4, 0.055], [0.8, 0.05], [1, 0.02]],
  // Inward offsets: side by share of wall height, ends by share of car height
  side: [[0, 0.07], [0.08, 0.022], [0.18, 0.012], [0.32, 0.03], [0.5, 0.02], [0.68, 0.0], [0.72, 0.002], [0.79, 0.016], [0.9, 0.024], [1, 0.034]],
  front: [[0.14, 0.1], [0.2, 0.03], [0.28, 0], [0.38, 0.004], [0.46, 0.028], [0.54, 0.07]],
  rear: [[0.16, 0.12], [0.24, 0.03], [0.32, 0], [0.4, 0.012], [0.44, 0.045], [0.6, 0.03], [0.66, 0.045]],
  taper: [[-1, 0.965], [-0.6, 0.995], [0, 1], [0.6, 0.995], [1, 0.95]],
  cowl: 0.86,
  cabin: {
    base: 0.86, cowl: 0.94, header: 0.2, rearHeader: -0.98, rearBase: -1.72, baseHalf: 0.845, roofHalf: 0.6,
    planFront: 5, planRear: 5.5, edge: 0.085, crown: 0.045, bowFront: 0.035, bowRear: 0.03,
    roof: [[-1, 1.345], [-0.4, 1.385], [0.1, 1.395], [1, 1.365]],
  },
  pillars: [-0.14], door: { front: 0.9, split: -0.14, rear: -1.02 }, glassRear: 0.2, dloEnd: -1.2,
  lamp: [[0.53, 0.615], [0.55, 0.665], [0.9, 0.708], [1.16, 0.735], [1.21, 0.725], [0.96, 0.625]],
  grille: { y: 0.575, w: 0.46, h: 0.092, bars: 5 }, intake: { y: 0.315, w: 0.6, h: 0.05 },
  tail: [[0.4, 0.745], [0.4, 0.825], [0.8, 0.85], [1.16, 0.845], [1.2, 0.825], [0.86, 0.735]],
  bumperY: 0.595, rearBumperY: 0.6, lid: { w: 0.66, y: 0.63 }, plateRear: 0.7, plateFront: 0.42,
  seats: [0.12, -0.82], seatY: 0.46, wheelY: 0.86,
};

const vary = (base, change) => ({ ...base, ...change, cabin: { ...base.cabin, ...change.cabin }, door: { ...base.door, ...change.door } });
/** Same shape on another set of outer dimensions. */
function fit(base, { length, width, height, ...rest }) {
  const kz = length / base.length, kx = width / base.width, ky = height / base.height;
  const c = structuredClone(base);
  const g = c.cabin;
  for (const list of [c.top, c.bottom, c.crown, g.roof]) list.forEach((p) => (p[1] *= ky));
  for (const k of ['cowl', 'header', 'rearHeader', 'rearBase']) g[k] *= kz;
  for (const k of ['baseHalf', 'roofHalf']) g[k] *= kx;
  g.base *= ky;
  c.cowl *= kz;
  c.dloEnd *= kz;
  c.pillars = c.pillars.map((z) => z * kz);
  for (const k of ['front', 'split', 'rear']) c.door[k] *= kz;
  for (const list of [c.lamp, c.tail]) list.forEach((p) => { p[0] *= kx; p[1] *= ky; });
  for (const part of [c.grille, c.intake]) { part.y *= ky; part.w *= kx; part.h *= ky; }
  c.lid.w *= kx; c.lid.y *= ky;
  for (const k of ['bumperY', 'rearBumperY', 'plateRear', 'plateFront', 'seatY', 'wheelY']) c[k] *= ky;
  c.seats = c.seats.map((z) => z * kz);
  return vary(c, { length, width, height, ...rest });
}

/** Tail that drops straight down behind the rear seats. */
const twoBox = {
  tail: [[0.56, 0.72], [0.54, 0.86], [0.8, 0.9], [1.08, 0.9], [1.12, 0.87], [0.84, 0.7]],
};

const hatchback = vary(fit(sedan, { length: 3.96, width: 1.76, height: 1.46, wheelbase: 2.48, wheelRadius: 0.33, wheelWidth: 0.22, archRadius: 0.372 }), {
  ...twoBox,
  planRear: 4.6, spokes: 8,
  top: [[-1, 0.93], [-0.8, 0.965], [-0.3, 0.945], [0.4, 0.93], [0.62, 0.9], [0.85, 0.82], [0.95, 0.775], [1, 0.755]],
  cowl: 0.88,
  cabin: { cowl: 0.98, header: 0.3, rearHeader: -1.36, rearBase: -1.84, baseHalf: 0.81, roofHalf: 0.595, base: 0.87, roof: [[-1, 1.355], [-0.3, 1.405], [0.2, 1.41], [1, 1.38]] },
  pillars: [-0.06], door: { front: 0.86, split: -0.06, rear: -0.86 }, seats: [0.2, -0.66], glassRear: 0.3, dloEnd: -1.36,
  lid: { w: 0.62, y: 0.64 }, plateRear: 0.72,
});

const taxi = fit(sedan, { length: 4.64, width: 1.86, height: 1.46, wheelbase: 2.78, spokes: 5 });

const suv = vary(fit(hatchback, { length: 4.68, width: 1.94, height: 1.68, wheelbase: 2.82, wheelRadius: 0.39, wheelWidth: 0.26, archRadius: 0.445 }), {
  planFront: 5, planRear: 5.4, flare: 0.02, edge: 0.06, cladding: 0.1, rails: true, spokes: 5,
  top: [[-1, 1.06], [-0.8, 1.1], [-0.3, 1.09], [0.4, 1.08], [0.62, 1.06], [0.85, 0.99], [0.95, 0.94], [1, 0.915]],
  bottom: [[-1, 0.36], [-0.8, 0.29], [-0.5, 0.26], [0.6, 0.26], [0.85, 0.29], [1, 0.32]],
  cabin: { cowl: 1.0, header: 0.36, rearHeader: -1.72, rearBase: -2.14, base: 1.0, baseHalf: 0.89, roofHalf: 0.68, roof: [[-1, 1.55], [-0.3, 1.61], [0.2, 1.62], [1, 1.59]] },
  door: { front: 0.94, split: -0.08, rear: -1.0 }, pillars: [-0.08], seats: [0.2, -0.76], seatY: 0.64, wheelY: 1.04, glassRear: 0.25, dloEnd: -1.86, extraPillar: true,
  lamp: [[0.52, 0.8], [0.55, 0.86], [0.86, 0.885], [1.12, 0.9], [1.17, 0.885], [0.95, 0.8]],
  grille: { y: 0.73, w: 0.42, h: 0.11, bars: 5 }, intake: { y: 0.42, w: 0.62, h: 0.06 }, bumperY: 0.76, plateFront: 0.55,
  tail: [[0.62, 0.86], [0.6, 1.0], [0.82, 1.035], [1.08, 1.03], [1.12, 1.0], [0.86, 0.84]], lid: { w: 0.7, y: 0.76 }, rearBumperY: 0.72, plateRear: 0.87,
});

const coupe = vary(fit(sedan, { length: 4.52, width: 1.92, height: 1.28, wheelbase: 2.7, wheelRadius: 0.35, wheelWidth: 0.26, archRadius: 0.385 }), {
  planFront: 3.7, planRear: 4.4, flare: 0.03, flareWidth: 0.11, crease: 0.02, spokes: 5, twoDoor: true, dloEnd: -1.2,
  top: [[-1, 0.86], [-0.88, 0.9], [-0.62, 0.9], [-0.3, 0.84], [0.3, 0.81], [0.6, 0.8], [0.82, 0.71], [0.94, 0.645], [1, 0.62]],
  bottom: [[-1, 0.25], [-0.8, 0.17], [-0.5, 0.145], [0.6, 0.145], [0.85, 0.15], [1, 0.17]],
  cowl: 0.72,
  cabin: { base: 0.76, cowl: 0.8, header: 0.0, rearHeader: -0.72, rearBase: -1.78, baseHalf: 0.83, roofHalf: 0.56, roof: [[-1, 1.2], [-0.3, 1.24], [0.2, 1.245], [1, 1.215]], crown: 0.035 },
  door: { front: 0.86, split: -0.52, rear: -0.52 }, pillars: [-0.56], seats: [-0.1, -0.84], seatY: 0.34, wheelY: 0.74,
  lamp: [[0.5, 0.52], [0.52, 0.55], [0.86, 0.595], [1.14, 0.635], [1.18, 0.625], [0.9, 0.53]],
  grille: { y: 0.46, w: 0.34, h: 0.05, bars: 2 }, intake: { y: 0.27, w: 0.66, h: 0.06 }, bumperY: 0.505, plateFront: 0.365,
  tail: [[0.2, 0.76], [0.2, 0.79], [0.8, 0.8], [1.12, 0.8], [1.15, 0.785], [0.86, 0.72]], lid: { w: 0.68, y: 0.6 }, rearBumperY: 0.56, plateRear: 0.64,
});

const police = fit(sedan, { length: 4.76, width: 1.88, height: 1.46, wheelbase: 2.84, wheelRadius: 0.36, wheelWidth: 0.24, archRadius: 0.402, police: true, spokes: 6 });

const pickup = vary(fit(suv, { length: 5.1, width: 1.96, height: 1.74, wheelbase: 3.08, wheelRadius: 0.4, wheelWidth: 0.27, archRadius: 0.462 }), {
  rails: false, extraPillar: false, planRear: 9, spokes: 6, dloEnd: -0.78,
  top: [[-1, 1.1], [-0.5, 1.12], [-0.3, 1.115], [0.3, 1.11], [0.6, 1.1], [0.85, 1.05], [0.95, 1.01], [1, 0.985]],
  crown: [[-1, 0], [-0.3, 0.01], [0.3, 0.05], [0.8, 0.05], [1, 0.02]],
  cowl: 1.02,
  cabin: { base: 1.03, cowl: 1.12, header: 0.52, rearHeader: -0.74, rearBase: -0.92, planRear: 7, baseHalf: 0.89, roofHalf: 0.7, roof: [[-1, 1.64], [-0.3, 1.69], [0.2, 1.695], [1, 1.66]] },
  bed: { front: -1.02, half: 0.76 },
  door: { front: 1.06, split: 0.14, rear: -0.8 }, pillars: [0.14], seats: [0.4, -0.42], glassRear: 0.12,
  tail: [[0.8, 0.8], [0.8, 1.02], [0.93, 1.04], [1.04, 1.04], [1.06, 1.02], [1.02, 0.8]], lid: { w: 0.74, y: 0.74 }, plateRear: 0.62, rearBumperY: 0.7,
  lamp: [[0.56, 0.84], [0.56, 0.94], [0.86, 0.96], [1.1, 0.965], [1.13, 0.95], [1.0, 0.84]],
  grille: { y: 0.82, w: 0.5, h: 0.125, bars: 3 }, intake: { y: 0.46, w: 0.62, h: 0.055 }, bumperY: 0.8,
});

const jeep = vary(fit(suv, { length: 4.56, width: 1.94, height: 1.84, wheelbase: 2.86, wheelRadius: 0.42, wheelWidth: 0.28, archRadius: 0.49 }), {
  planFront: 9, planRear: 10, edge: 0.045, flare: 0.05, flareWidth: 0.06, cladding: 0.13, rails: false, rack: true, spare: true, bullbar: true, spokes: 8, archTrim: true, extraPillar: true, dloEnd: -1.96,
  top: [[-1, 1.16], [-0.3, 1.16], [0.4, 1.155], [0.7, 1.14], [0.95, 1.12], [1, 1.1]],
  front: [[0.16, 0.12], [0.22, 0.04], [0.3, 0], [0.42, 0.01], [0.48, 0.05], [0.62, 0.06]],
  rear: [[0.16, 0.12], [0.24, 0.05], [0.3, 0.02], [0.44, 0.04], [0.63, 0.05]],
  cabin: { base: 1.08, cowl: 0.86, header: 0.5, rearHeader: -2.08, rearBase: -2.19, planFront: 9, planRear: 10, baseHalf: 0.88, roofHalf: 0.78, bowFront: 0.01, bowRear: 0, edge: 0.06, roof: [[-1, 1.78], [0, 1.795], [1, 1.78]], crown: 0.02 },
  cowl: 0.82, door: { front: 0.8, split: -0.08, rear: -0.98 }, pillars: [-0.08], seats: [0.16, -0.74], seatY: 0.76, wheelY: 1.14, glassRear: 0.14,
  lamp: [[0.54, 0.9], [0.54, 1.02], [0.78, 1.02], [0.84, 0.98], [0.84, 0.92], [0.78, 0.9]], roundLamps: true,
  grille: { y: 0.95, w: 0.44, h: 0.1, bars: 7, upright: true }, intake: { y: 0.52, w: 0.55, h: 0.05 }, bumperY: 0.78, plateFront: 0.64,
  tail: [[0.78, 0.82], [0.78, 1.02], [0.9, 1.02], [0.93, 1.0], [0.93, 0.84], [0.9, 0.82]], lid: { w: 0.68, y: 0.78 }, plateRear: 0.62, rearBumperY: 0.74,
});

const van = vary(fit(suv, { length: 4.95, width: 1.98, height: 1.92, wheelbase: 3.05, wheelRadius: 0.38, wheelWidth: 0.26, archRadius: 0.432 }), {
  planFront: 4.6, planRear: 9, cladding: 0.04, rails: false, flare: 0.008, extraPillar: true, spokes: 5, twinRear: true, dloEnd: -2.2,
  top: [[-1, 1.12], [-0.3, 1.12], [0.45, 1.11], [0.7, 1.06], [0.9, 0.95], [1, 0.88]],
  crown: [[-1, 0.01], [0.4, 0.05], [1, 0.02]],
  rear: [[0.14, 0.1], [0.2, 0.03], [0.28, 0], [0.36, 0.03], [0.6, 0.03]],
  cowl: 1.4,
  cabin: { base: 1.02, cowl: 1.52, header: 0.72, rearHeader: -2.3, rearBase: -2.4, planFront: 4.6, planRear: 9, baseHalf: 0.93, roofHalf: 0.8, bowRear: 0, roof: [[-1, 1.85], [0, 1.875], [1, 1.82]], crown: 0.03, edge: 0.09 },
  door: { front: 1.12, split: 0.24, rear: -0.92 }, pillars: [0.24, -0.98], seats: [0.42, -0.6], seatY: 0.74, wheelY: 1.1, glassRear: 0.12,
  lamp: [[0.56, 0.74], [0.56, 0.8], [0.86, 0.9], [1.14, 0.98], [1.2, 0.97], [1.0, 0.78]],
  grille: { y: 0.7, w: 0.42, h: 0.07, bars: 3 }, intake: { y: 0.4, w: 0.66, h: 0.07 }, bumperY: 0.7, plateFront: 0.53,
  tail: [[0.82, 0.78], [0.82, 1.06], [0.92, 1.065], [1.0, 1.06], [1.02, 1.04], [1.0, 0.78]], lid: { w: 0.74, y: 0.66 }, plateRear: 0.8, rearBumperY: 0.62,
});

const ambulance = vary(fit(van, { length: 5.75, width: 2.14, height: 2.48, wheelbase: 3.45, wheelRadius: 0.4, wheelWidth: 0.26, archRadius: 0.452 }), {
  ambulance: true, dloEnd: 0.42, spokes: 6,
  top: [[-1, 1.26], [0.4, 1.26], [0.66, 1.2], [0.9, 1.06], [1, 1.02]],
  lamp: [[0.58, 0.8], [0.58, 0.87], [0.9, 0.93], [1.16, 0.98], [1.22, 0.97], [1.04, 0.83]],
  grille: { y: 0.8, w: 0.46, h: 0.1, bars: 4 }, intake: { y: 0.46, w: 0.68, h: 0.07 }, bumperY: 0.77, plateFront: 0.61,
  cabin: { base: 1.14, cowl: 1.92, header: 1.06, rearHeader: -2.72, rearBase: -2.8, roof: [[-1, 2.4], [0.3, 2.42], [0.75, 2.34], [1, 2.2]], baseHalf: 1.0, roofHalf: 0.9 },
  cowl: 1.78, door: { front: 1.46, split: 0.42, rear: -0.8 }, pillars: [0.42], seats: [0.72, -1.2], seatY: 0.86, wheelY: 1.22,
  tail: [[0.9, 0.9], [0.9, 1.2], [1.0, 1.205], [1.08, 1.2], [1.1, 1.18], [1.08, 0.9]], plateRear: 0.84, lid: { w: 0.8, y: 0.74 }, rearBumperY: 0.7,
});

const bus = vary(fit(van, { length: 8.8, width: 2.42, height: 3.05, wheelbase: 5.1, wheelRadius: 0.48, wheelWidth: 0.3, archRadius: 0.55 }), {
  bus: true, dloEnd: -4.2, planFront: 8, planRear: 11, edge: 0.03, flare: 0, crease: 0, cladding: 0.05, spokes: 8,
  top: [[-1, 1.16], [1, 1.16]], bottom: [[-1, 0.42], [-0.8, 0.34], [0.8, 0.34], [1, 0.38]], crown: [[-1, 0], [1, 0]],
  side: [[0, 0.03], [0.1, 0.006], [0.4, 0], [1, 0.006]],
  front: [[0.1, 0.06], [0.18, 0], [0.38, 0.02]], rear: [[0.1, 0.06], [0.18, 0], [0.38, 0.01]], taper: [[-1, 1], [1, 1]],
  cowl: 4.3,
  cabin: { base: 1.06, cowl: 4.36, header: 4.16, rearHeader: -4.32, rearBase: -4.38, planFront: 8, planRear: 11, baseHalf: 1.2, roofHalf: 1.15, bowFront: 0.03, bowRear: 0, roof: [[-1, 2.98], [1, 2.98]], crown: 0.05, edge: 0.13 },
  door: { front: 4.02, split: 3.1, rear: -0.6 }, pillars: [3.05, 1.9, 0.65, -0.6, -1.85, -3.05], seats: [3.5, 2.2, 1.3, 0.4, -0.5, -1.4, -2.3, -3.2], seatY: 1.0, wheelY: 1.5, glassRear: 0.1,
  lamp: [[0.8, 0.72], [0.8, 0.88], [1.08, 0.9], [1.2, 0.89], [1.2, 0.76], [1.08, 0.72]],
  grille: { y: 0.98, w: 0.5, h: 0.035, bars: 1 }, intake: { y: 0.55, w: 0.6, h: 0.05 }, bumperY: 0.66, plateFront: 0.68,
  tail: [[0.96, 0.8], [0.96, 1.08], [1.08, 1.085], [1.16, 1.08], [1.17, 1.06], [1.16, 0.8]], lid: { w: 0.84, y: 0.72 }, plateRear: 0.62, rearBumperY: 0.66,
});

/** Cab over the front axle with a body behind it. */
const lorry = (length, wheelbase, height, wheelRadius, extra) => vary(bus, {
  length, wheelbase, height, wheelRadius, width: 2.38, archRadius: wheelRadius + 0.07, bus: false,
  cowl: length / 2 - 0.1,
  cabin: { cowl: length / 2 - 0.08, header: length / 2 - 0.34, rearHeader: length / 2 - 2.2, rearBase: length / 2 - 2.2, baseHalf: 1.17, roofHalf: 1.08, roof: [[-1, height - 0.32], [1, height - 0.4]], edge: 0.12, planRear: 11 },
  door: { front: length / 2 - 0.42, split: length / 2 - 1.36, rear: length / 2 - 1.36 }, pillars: [length / 2 - 1.42], seats: [length / 2 - 1.1], seatY: 1.02, wheelY: 1.5, glassRear: 0.12, dloEnd: length / 2 - 1.36, twoDoor: true, ...extra,
});

/** Three-wheeled auto-rickshaw: a rounded tub, a soft roof and open sides. */
const rickshaw = {
  length: 2.86, width: 1.42, height: 1.72, wheelbase: 2.04, wheelRadius: 0.25, wheelWidth: 0.14,
  rickshaw: true, archRadius: 0.285, flare: 0.015, flareWidth: 0.05, spokes: 6, twoDoor: true,
  planFront: 2.7, planRear: 6, edge: 0.05, crease: 0,
  top: [[-1, 0.86], [-0.3, 0.86], [0.1, 0.84], [0.5, 0.86], [0.8, 0.88], [1, 0.86]],
  bottom: [[-1, 0.3], [-0.6, 0.25], [0.5, 0.25], [0.8, 0.33], [1, 0.42]],
  crown: [[-1, 0.01], [0.4, 0.02], [1, 0.03]],
  side: [[0, 0.06], [0.12, 0.012], [0.4, 0], [0.75, 0.008], [1, 0.03]],
  front: [[0.2, 0.1], [0.3, 0.02], [0.38, 0], [0.5, 0.05]],
  rear: [[0.16, 0.06], [0.24, 0], [0.4, 0.01], [0.5, 0.03]],
  taper: [[-1, 1], [-0.1, 1], [0.35, 0.9], [0.7, 0.86], [1, 0.9]],
  cowl: 0.94,
  cabin: {
    base: 0.8, cowl: 1.04, header: 0.74, rearHeader: -1.3, rearBase: -1.36, baseHalf: 0.62, roofHalf: 0.6,
    planFront: 3.4, planRear: 7, edge: 0.08, crown: 0.05, bowFront: 0.02, bowRear: 0, roof: [[-1, 1.6], [0, 1.66], [1, 1.63]],
  },
  pillars: [-0.42], door: { front: 0.42, split: -0.34, rear: -0.34 }, glassRear: 0.3, dloEnd: -1.1,
  lamp: [[0.2, 0.6], [0.2, 0.72], [0.31, 0.73], [0.36, 0.7], [0.36, 0.62], [0.31, 0.6]], roundLamps: true,
  grille: { y: 0.5, w: 0.13, h: 0.028, bars: 2 }, intake: { y: 0.66, w: 0.1, h: 0.03 },
  tail: [[0.46, 0.52], [0.46, 0.7], [0.56, 0.705], [0.63, 0.7], [0.65, 0.68], [0.63, 0.52]],
  bumperY: 0.46, rearBumperY: 0.44, lid: { w: 0.4, y: 0.47 }, plateRear: 0.6, plateFront: 0.4,
  seats: [0.2, -0.78], seatY: 0.52, wheelY: 0.95,
};

export const CLASSES = {
  tuk_tuk: rickshaw,
  hatchback, sedan, taxi_modern: taxi, suv, sport_coupe: coupe, police_sedan: police, pickup, jeep_4x4: jeep, van, ambulance, bus,
  firetruck: lorry(8.2, 4.6, 2.95, 0.48, { box: 'fire' }),
  garbage_truck: lorry(7.75, 4.35, 2.86, 0.47, { box: 'refuse' }),
};
/** Default paint, used only by tools that show the raw file. */
export const PAINT = { tuk_tuk: '#15803d', taxi_modern: '#eab308', police_sedan: '#111827', ambulance: '#f8fafc', firetruck: '#b91c1c', garbage_truck: '#15803d', bus: '#0284c7' };
