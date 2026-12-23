import type { RoadPath } from '../game/roadPath';

/** Side of a cell of the map in metres. */
const CELL = 4;
/** The player gets this far from the middle of a street that belongs to the game. */
const REACH = 26;

/**
 * Lines [x, z, x, z] around everything that can be driven to, seen from outside: gaps between
 * streets, such as parks, stay open.
 */
export function cityEdge(paths: readonly Pick<RoadPath, 'length' | 'poseAt'>[], half: number): { runs: [number, number, number, number][]; beyond: (x: number, z: number) => boolean } {
  const n = Math.ceil((half * 2) / CELL);
  const open = new Uint8Array(n * n);
  const reach = Math.ceil(REACH / CELL);
  for (const path of paths) {
    for (let d = 0; d <= path.length + CELL; d += CELL) {
      const p = path.poseAt(Math.min(d, path.length));
      const cx = Math.floor((p.x + half) / CELL);
      const cz = Math.floor((p.z + half) / CELL);
      for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
        if (Math.hypot(dx, dz) * CELL > REACH) continue;
        const [x, z] = [cx + dx, cz + dz];
        if (x > 0 && z > 0 && x < n - 1 && z < n - 1) open[z * n + x] = 1;
      }
    }
  }
  // What can be reached from the rim without crossing an open cell lies outside
  const outside = new Uint8Array(n * n);
  const queue = [0];
  outside[0] = 1;
  while (queue.length) {
    const k = queue.pop()!;
    const [x, z] = [k % n, Math.floor(k / n)];
    for (const [a, b] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const q = b * n + a;
      if (outside[q] || open[q]) continue;
      outside[q] = 1;
      queue.push(q);
    }
  }
  const runs: [number, number, number, number][] = [];
  const at = (i: number) => i * CELL - half;
  for (const along of [true, false]) for (let line = 1; line < n; line++) {
    let start = -1;
    for (let i = 0; i <= n; i++) {
      const [p, q] = along ? [(line - 1) * n + i, line * n + i] : [i * n + line - 1, i * n + line];
      const edge = i < n && outside[p] !== outside[q];
      if (edge && start < 0) start = i;
      if (!edge && start >= 0) {
        runs.push(along ? [at(start), at(line), at(i), at(line)] : [at(line), at(start), at(line), at(i)]);
        start = -1;
      }
    }
  }
  const beyond = (x: number, z: number) => {
    const [cx, cz] = [Math.floor((x + half) / CELL), Math.floor((z + half) / CELL)];
    return cx < 0 || cz < 0 || cx >= n || cz >= n || outside[cz * n + cx] === 1;
  };
  return { runs, beyond };
}
