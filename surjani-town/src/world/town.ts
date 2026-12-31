import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { LEVELS, type Level } from '../core/settings.ts';
import { CHUNK, dealOut, type Chunk } from './blocks.ts';
import type { SectorPack } from './pack.ts';
import type { MeshData } from './sink.ts';
import type { Sky } from './sky.ts';
import type { Surfaces } from './surface.ts';

type Lod = 0 | 1 | 2;
interface Square { c: Chunk; mesh: Mesh | null; lod: Lod | -1; want: Lod | -1; asked: Lod | -1 }

/** Houses, trees and all that stands still: one mesh for each square, built in a worker and swapped by distance. */
export class Town {
  readonly plan: ReturnType<typeof dealOut>;
  private squares: Square[];
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private busy = 0;
  private skin: MultiMaterial;
  private idle: (() => void)[] = [];
  private ready!: Promise<void>;

  constructor(private scene: Scene, private pack: SectorPack, table: unknown, blob: ArrayBuffer, surfaces: Surfaces, private sky: Sky) {
    this.plan = dealOut(pack);
    this.squares = this.plan.chunks.map((c) => ({ c, mesh: null, lod: -1, want: -1, asked: -1 }));
    this.skin = new MultiMaterial('town', scene);
    this.skin.subMaterials = [surfaces.town, surfaces.leaves];
    this.ready = new Promise((ok, bad) => {
      this.worker.onerror = (e) => bad(new Error(`worker: ${e.message}`));
      this.worker.onmessage = ({ data }) => {
        if (data.ready) return ok();
        this.busy--;
        this.take(this.squares[data.n], data.lod, data.mesh);
        this.ask();
      };
    });
    this.worker.postMessage({ pack: this.pack, table, blob });
  }

  /** Chooses the detail of every square for this place and sends for what is missing. */
  update(x: number, z: number, level: Level): void {
    const { sight, detail, plain } = LEVELS[level], half = CHUNK / 2;
    for (const s of this.squares) {
      const d = Math.hypot(Math.max(0, Math.abs(s.c.x - x) - half), Math.max(0, Math.abs(s.c.z - z) - half));
      // A square keeps its detail a little longer than it takes to get it, so that nobody walks along a flicker
      const slack = (l: Lod) => (s.lod !== -1 && s.lod <= l ? 8 : 0);
      s.want = d < detail + slack(0) ? 0 : d < plain + slack(1) ? 1 : d < sight + slack(2) ? 2 : -1;
      if (s.want === -1 && s.mesh) { this.sky.cast(s.mesh, false); s.mesh.dispose(false, false); s.mesh = null; s.lod = -1; }
    }
    this.near = [x, z];
    this.ask();
  }
  private near = [0, 0];

  private ask(): void {
    while (this.busy < 2) {
      let best: Square | null = null, d = Infinity;
      for (const s of this.squares) {
        if (s.want === s.lod || s.want === -1 || s.asked !== -1) continue;
        const e = Math.hypot(s.c.x - this.near[0], s.c.z - this.near[1]) + (s.mesh ? 60 : 0);
        if (e < d) { d = e; best = s; }
      }
      if (!best) break;
      best.asked = best.want;
      this.busy++;
      this.worker.postMessage({ n: this.squares.indexOf(best), lod: best.want });
    }
    if (!this.busy) { for (const f of this.idle) f(); this.idle = []; }
  }

  /** Until all squares stand as wanted */
  async settle(): Promise<void> {
    await this.ready;
    if (this.busy || this.squares.some((s) => s.want !== s.lod && s.want !== -1)) await new Promise<void>((r) => { this.idle.push(r); this.ask(); });
  }

  private take(s: Square, lod: Lod, d: MeshData): void {
    s.asked = -1;
    if (s.want === -1) return;
    if (s.mesh) { this.sky.cast(s.mesh, false); s.mesh.dispose(false, false); s.mesh = null; }
    s.lod = lod;
    if (!d.idx.length) return;
    const engine = this.scene.getEngine(), m = new Mesh(`${s.c.x},${s.c.z}`, this.scene), n = d.pos.length / 3;
    m.setVerticesBuffer(new VertexBuffer(engine, d.pos, VertexBuffer.PositionKind, false));
    m.setVerticesBuffer(new VertexBuffer(engine, d.nor, VertexBuffer.NormalKind, false, false, 4, false, 0, 3, VertexBuffer.BYTE, true, true));
    m.setVerticesBuffer(new VertexBuffer(engine, d.uv, VertexBuffer.UVKind, false));
    m.setVerticesBuffer(new VertexBuffer(engine, d.col, VertexBuffer.ColorKind, false, false, 4, false, 0, 4, VertexBuffer.UNSIGNED_BYTE, true, true));
    m.setIndices(d.idx, n);
    m.hasVertexAlpha = false;
    const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < d.pos.length; i += 3) {
      lo.minimizeInPlaceFromFloats(d.pos[i], d.pos[i + 1], d.pos[i + 2]); hi.maximizeInPlaceFromFloats(d.pos[i], d.pos[i + 1], d.pos[i + 2]);
    }
    m.setBoundingInfo(new BoundingInfo(lo, hi));
    m.doNotSyncBoundingInfo = true;
    m.material = this.skin;
    m.subMeshes = [];
    const leaves = d.idx.length - d.leaves;
    if (d.leaves) new SubMesh(0, 0, n, 0, d.leaves, m, undefined, false);
    if (leaves) new SubMesh(1, 0, n, d.leaves, leaves, m, undefined, false);
    for (const p of m.subMeshes) p.setBoundingInfo(m.getBoundingInfo());
    m.isPickable = false;
    m.receiveShadows = lod < 2;
    m.freezeWorldMatrix();
    if (lod < 2) this.sky.cast(m, true);
    s.mesh = m;
    if (s.want !== lod) this.ask();
  }

  /** After a change of the shadows */
  recast(): void { for (const s of this.squares) if (s.mesh && s.lod < 2) this.sky.cast(s.mesh, true); }
}
