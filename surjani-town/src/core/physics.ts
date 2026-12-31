import RAPIER from '@dimforge/rapier3d-compat';
import { Heights } from '../world/height.ts';
import { planHouse } from '../world/house.ts';
import { readPlot, type SectorPack } from '../world/pack.ts';

const CELL = 24;
const NEAR = 60;
/** The ground comes in tiles: a flat one is a box, one with a strip in it a field of heights. */
const TILE = 32;
const DOTS = 64;

/** A still box: middle, half sizes, turn about the upright axis as an angle of the map (east to north). */
export interface Block { x: number; y: number; z: number; hx: number; hy: number; hz: number; a: number }

/** Colliders exist only around the player; the rest of the sector waits as plain numbers. */
export class Physics {
  world: RAPIER.World;
  private cells = new Map<number, Block[]>();
  private live = new Map<number, RAPIER.Collider[]>();
  readonly heights: Heights;
  private tiles = new Map<number, RAPIER.Collider>();
  private at = [Infinity, Infinity];

  static async load(): Promise<void> { await RAPIER.init(); }

  constructor(pack: SectorPack) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.heights = new Heights(pack);
    for (const row of pack.plots) {
      const h = planHouse(readPlot(row));
      this.add({ x: h.plot.x, z: h.plot.z, y: h.height / 2, hx: h.plot.w / 2, hy: h.height / 2, hz: h.plot.d / 2, a: h.plot.face + Math.PI / 2 });
    }
    // Edge of the sector: block walls on open ground, road works on roads
    for (const [list, high, thick] of [[pack.walls, 2.4, 0.12], [pack.blocks, 2.4, 0.3]] as const) {
      for (const [x0, y0, x1, y1] of list) {
        this.add({ x: (x0 + x1) / 2, z: (y0 + y1) / 2, y: high / 2, hx: Math.hypot(x1 - x0, y1 - y0) / 2 + 0.1, hy: high / 2, hz: thick, a: Math.atan2(y1 - y0, x1 - x0) });
      }
    }
  }

  private key(x: number, z: number): number { return Math.floor(x / CELL) * 4096 + Math.floor(z / CELL); }

  add(b: Block): void {
    // Long walls are listed at every cell they may touch, by pieces
    const n = Math.max(1, Math.ceil((2 * b.hx) / CELL));
    if (n > 1) {
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n - 0.5) * 2 * b.hx;
        this.add({ ...b, x: b.x + Math.cos(b.a) * t, z: b.z + Math.sin(b.a) * t, hx: b.hx / n });
      }
      return;
    }
    const k = this.key(b.x, b.z);
    const cell = this.cells.get(k);
    if (cell) cell.push(b); else this.cells.set(k, [b]);
  }

  /** Call often; it does work only after the player went some way. */
  focus(x: number, z: number): void {
    if (Math.hypot(x - this.at[0], z - this.at[1]) < CELL / 3) return;
    this.at = [x, z];
    const want = new Set<number>();
    for (let dx = -NEAR; dx <= NEAR; dx += CELL) for (let dz = -NEAR; dz <= NEAR; dz += CELL) want.add(this.key(x + dx, z + dz));
    for (const [k, list] of this.live) {
      if (want.has(k)) continue;
      for (const c of list) this.world.removeCollider(c, false);
      this.live.delete(k);
    }
    for (const k of want) {
      const blocks = this.cells.get(k);
      if (!blocks || this.live.has(k)) continue;
      this.live.set(k, blocks.map((b) => this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: -Math.sin(b.a / 2), z: 0, w: Math.cos(b.a / 2) }),
      )));
    }
    this.ground(x, z);
    this.world.step(); // the new colliders are found only after a step
  }

  private ground(x: number, z: number): void {
    const cx = Math.floor(x / TILE), cz = Math.floor(z / TILE);
    const want = new Set<number>();
    for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) want.add((i + 2048) * 4096 + j + 2048);
    for (const [k, c] of this.tiles) if (!want.has(k)) { this.world.removeCollider(c, false); this.tiles.delete(k); }
    for (const k of want) {
      if (this.tiles.has(k)) continue;
      const x0 = (Math.floor(k / 4096) - 2048) * TILE, z0 = ((k % 4096) - 2048) * TILE;
      let desc = RAPIER.ColliderDesc.cuboid(TILE / 2, 2, TILE / 2).setTranslation(x0 + TILE / 2, -2, z0 + TILE / 2);
      if (this.heights.touches(x0, z0, x0 + TILE, z0 + TILE)) {
        const h = new Float32Array((DOTS + 1) ** 2);
        // Rapier wants columns along x, each running through z
        for (let c = 0; c <= DOTS; c++) for (let r = 0; r <= DOTS; r++) h[c * (DOTS + 1) + r] = this.heights.at(x0 + (c / DOTS) * TILE, z0 + (r / DOTS) * TILE);
        desc = RAPIER.ColliderDesc.heightfield(DOTS, DOTS, h, { x: TILE, y: 1, z: TILE }).setTranslation(x0 + TILE / 2, 0, z0 + TILE / 2);
      }
      this.tiles.set(k, this.world.createCollider(desc.setFriction(0.9)));
    }
  }

  step(): void { this.world.step(); }

  get count(): number { return this.world.colliders.len(); }
}
