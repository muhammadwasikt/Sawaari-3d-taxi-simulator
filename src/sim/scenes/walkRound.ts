export type Point = readonly [x: number, z: number];

/**
 * A way from `from` to `to` that keeps outside a car. All points are in the car's own
 * axes; `halfW` and `halfL` already include the room a person needs.
 */
export function walkRound(from: Point, to: Point, halfW: number, halfL: number): Point[] {
  if (!crosses(from, to, halfW, halfL)) return [to];
  const corners: Point[] = [[halfW, halfL], [halfW, -halfL], [-halfW, -halfL], [-halfW, halfL]];
  let best: Point[] | null = null;
  let bestLength = Infinity;
  // Round the car one way or the other, starting at any corner that can be reached
  for (let start = 0; start < 4; start++) {
    if (crosses(from, corners[start], halfW, halfL)) continue;
    for (const turn of [1, 3]) {
      const path: Point[] = [];
      for (let n = 0; n < 4; n++) {
        const corner = corners[(start + turn * n) % 4];
        path.push(corner);
        if (crosses(corner, to, halfW, halfL)) continue;
        const all = [from, ...path, to];
        const length = all.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - all[i][0], p[1] - all[i][1]), 0);
        if (length < bestLength) [best, bestLength] = [[...path, to], length];
        break;
      }
    }
  }
  return best ?? [to];
}

/** Whether the straight line runs through the inside of the box. Touching its edge is fine. */
function crosses([ax, az]: Point, [bx, bz]: Point, halfW: number, halfL: number): boolean {
  const [w, l] = [halfW - 1e-3, halfL - 1e-3];
  let t0 = 0;
  let t1 = 1;
  for (const [a, d, half] of [[ax, bx - ax, w], [az, bz - az, l]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(a) >= half) return false;
      continue;
    }
    const [u, v] = [(-half - a) / d, (half - a) / d];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}
