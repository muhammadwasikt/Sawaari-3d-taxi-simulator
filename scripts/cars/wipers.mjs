/**
 * Where the wipers of a car sit, how long they are and how far they turn, found by trying: as much of the
 * glass as possible, and first of all what lies before the driver. The glass is laid flat: x across with the
 * driver's side positive, y up along it, in metres; angles from +x, anticlockwise.
 */
const R0 = 0.1;

/** The windscreen as src/3d/cockpit.ts draws it. */
export function glassOf(c) {
  const [y0, y1, z0, z1] = [c.base + 0.02, c.roofFront - 0.035, c.cowl - 0.03, c.header];
  return { low: c.baseHalf * 0.93, top: c.roofHalf * 0.93, high: Math.hypot(y1 - y0, z1 - z0), driver: c.seatX };
}
const widthAt = (g, y) => g.low + (g.top - g.low) * (y / g.high);

/** Whether a blade passes over a point. */
export const wipes = (b, x, y) => {
  if (b.slide) return Math.abs(x) < b.slide + 0.02 && y > b.y && y < b.y + b.long;
  const [dx, dy] = [x - b.x, y - b.y];
  const r = Math.hypot(dx, dy);
  const a = Math.atan2(dy, dx);
  return r > R0 && r < b.long && a > b.to && a < b.from;
};

/** The black edge that is printed on every windscreen; nobody looks through there. */
const EDGE = 0.035;

/** Share of the glass that is wiped, and of the part before the driver's eyes. */
export function covered(g, blades) {
  let [all, wet, eyes, blind] = [0, 0, 0, 0];
  for (let y = EDGE; y < g.high - EDGE; y += 0.02) for (let x = -widthAt(g, y) + EDGE; x < widthAt(g, y) - EDGE; x += 0.02) {
    const clear = blades.some((b) => wipes(b, x, y));
    all++;
    if (!clear) wet++;
    if (Math.abs(x - g.driver) < 0.34 && y > g.high * 0.18 && y < g.high * 0.86) { eyes++; if (!clear) blind++; }
  }
  return { glass: 1 - wet / all, eyes: 1 - blind / Math.max(1, eyes) };
}

/** The least angle a blade may turn to before its tip leaves the glass at the pillar. */
function endOf(g, x, y, long) {
  for (let a = 1.2; a < 2.4; a += 0.01) {
    let ok = true;
    for (const r of [0.5, 0.75, 1]) {
      const [px, py] = [x + Math.cos(a) * long * r, y + Math.sin(a) * long * r];
      if (px > widthAt(g, Math.min(g.high, py)) - 0.015) ok = false;
    }
    if (ok) return a;
  }
  return 2.4;
}

export function wipersOf(cabin, rickshaw = false) {
  const g = glassOf(cabin);
  // A single upright blade that runs from one side to the other, like that of a bus
  if (rickshaw) {
    const blades = [{ x: 0, y: 0.03, long: g.high - 0.06, slide: Math.min(g.low, g.top) - 0.035 }];
    return { ...g, blades, ...covered(g, blades) };
  }
  const y = -0.035;
  const from = Math.PI - 0.07;
  const reach = g.high - y - 0.02;
  let best = null;
  for (let x1 = g.low * 0.62; x1 <= g.low * 0.96; x1 += g.low * 0.034) for (const l1 of [0.88, 0.94, 1]) {
    const one = { x: x1, y, long: reach * l1, from: from - 0.05 };
    one.to = endOf(g, x1, y, one.long);
    for (let x2 = -g.low * 0.4; x2 <= g.low * 0.35; x2 += g.low * 0.05) for (const l2 of [0.8, 0.88, 0.94, 1]) {
      const long = Math.min(reach * l2, g.low + x2 - 0.02);
      const two = { x: x2, y, long, from, to: Math.max(0.6, from - (from - one.to) * 1.4) };
      const c = covered(g, [one, two]);
      const score = c.glass + Math.min(c.eyes, 0.985) * 1.5;
      if (!best || score > best.score) best = { score, blades: [one, two], ...c };
    }
  }
  return { ...g, blades: best.blades, glass: best.glass, eyes: best.eyes };
}
