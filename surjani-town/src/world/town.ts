import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { LEVELS, type Level } from '../core/settings.ts';
import { CHUNK, dealOut, FAR, type Chunk } from './blocks.ts';
import type { SectorPack } from './pack.ts';
import type { MeshData } from './sink.ts';
import type { Sky } from './sky.ts';
import type { Surfaces } from './surface.ts';

type Near = 0 | 1;
interface Square { n: number; c: Chunk; far: Block; mesh: Mesh | null; lod: Near | 2; want: Near | 2; asked: boolean; casts: boolean }
/** 6 by 6 squares seen from far, in one mesh; squares that stand near in detail are left out of it */
interface Block { id: number; x: number; z: number; half: number; list: Square[]; mesh: Mesh | null; parts: number[]; want: boolean; asked: boolean; shown: string }

/** Houses, trees and all that stands still, built in a worker and swapped by distance. */
export class Town {
  readonly plan: ReturnType<typeof dealOut>;
  private squares: Square[];
  private blocks: Block[] = [];
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private busy = 0;
  readonly skin: MultiMaterial;
  private idle: (() => void)[] = [];
  private ready: Promise<void>;
  private near = [0, 0];
  private shade = 0;

  constructor(private scene: Scene, pack: SectorPack, table: unknown, blob: ArrayBuffer, surfaces: Surfaces, private sky: Sky) {
    this.plan = dealOut(pack);
    const by = new Map<string, Block>(), size = CHUNK * FAR;
    this.squares = this.plan.chunks.map((c, n) => {
      const i = Math.floor(c.x / size), j = Math.floor(c.z / size), k = `${i},${j}`;
      let far = by.get(k);
      if (!far) { by.set(k, (far = { id: by.size, x: (i + 0.5) * size, z: (j + 0.5) * size, half: size / 2, list: [], mesh: null, parts: [], want: false, asked: false, shown: '' })); this.blocks.push(far); }
      const s: Square = { n, c, far, mesh: null, lod: 2, want: 2, asked: false, casts: false };
      far.list.push(s);
      return s;
    });
    this.skin = new MultiMaterial('town', scene);
    this.skin.subMaterials = [surfaces.town, surfaces.leaves];
    this.ready = new Promise((ok, bad) => {
      this.worker.onerror = (e) => bad(new Error(`worker: ${e.message}`));
      this.worker.onmessage = ({ data }) => {
        if (data.ready) return ok();
        this.busy--;
        if (data.parts) this.takeFar(this.blocks[data.id], data.mesh, data.parts);
        else this.takeNear(this.squares[data.n], data.lod, data.mesh);
        this.ask();
      };
    });
    this.worker.postMessage({ pack, table, blob });
  }

  /** Chooses the detail of every square for this place and sends for what is missing. */
  update(x: number, z: number, level: Level): void {
    const { sight, detail, plain, shade } = LEVELS[level];
    this.shade = shade;
    const away = (a: number, b: number, half: number) => Math.hypot(Math.max(0, Math.abs(a - x) - half), Math.max(0, Math.abs(b - z) - half));
    this.near = [x, z];
    for (const b of this.blocks) {
      b.want = away(b.x, b.z, b.half) < sight + (b.mesh ? 20 : 0);
      if (!b.want && b.mesh) { b.mesh.dispose(false, false); b.mesh = null; b.shown = ''; }
    }
    for (const s of this.squares) {
      // A square keeps its detail a little longer than it takes to get it, so that nobody walks along a flicker
      const d = away(s.c.x, s.c.z, CHUNK / 2);
      s.want = d < detail + (s.lod === 0 ? Math.min(8, 1.5 + detail) : 0) ? 0 : d < plain + (s.lod < 2 ? 10 : 0) ? 1 : 2;
      if (s.mesh) this.cast(s, d < shade);
      if (s.want === 2 && s.mesh && s.far.mesh) { this.drop(s); this.carve(s.far); }
    }
    this.ask();
  }

  private cast(s: Square, on: boolean): void {
    if (s.casts === on || !s.mesh) return;
    s.casts = on;
    this.sky.cast(s.mesh, on);
  }

  private drop(s: Square): void {
    this.cast(s, false);
    s.mesh?.dispose(false, false);
    s.mesh = null; s.lod = 2;
  }

  private ask(): void {
    while (this.busy < 2) {
      let best: Square | Block | null = null, d = Infinity;
      for (const s of this.squares) {
        if (s.want === s.lod || s.want === 2 || s.asked) continue;
        const e = Math.hypot(s.c.x - this.near[0], s.c.z - this.near[1]) + (s.lod < 2 ? 60 : 0);
        if (e < d) { d = e; best = s; }
      }
      for (const b of this.blocks) {
        if (!b.want || b.mesh || b.asked) continue;
        const e = Math.hypot(b.x - this.near[0], b.z - this.near[1]) * 0.5;
        if (e < d) { d = e; best = b; }
      }
      if (!best) break;
      best.asked = true;
      this.busy++;
      this.worker.postMessage('list' in best ? { id: best.id, far: best.list.map((s) => s.n) } : { n: best.n, lod: best.want });
    }
    if (!this.busy) { for (const f of this.idle) f(); this.idle = []; }
  }

  /** Until all squares stand as wanted */
  async settle(): Promise<void> {
    await this.ready;
    if (this.busy || this.squares.some((s) => s.want !== s.lod && s.want < 2)) await new Promise<void>((r) => { this.idle.push(r); this.ask(); });
  }

  private takeNear(s: Square, lod: Near, d: MeshData): void {
    s.asked = false;
    if (s.want === 2) return;
    this.drop(s);
    s.lod = lod;
    const m = this.mesh(`${s.c.x},${s.c.z}`, d);
    const leaves = d.idx.length - d.leaves, n = d.pos.length / 3;
    if (d.leaves) new SubMesh(0, 0, n, 0, d.leaves, m, undefined, false);
    if (leaves) new SubMesh(1, 0, n, d.leaves, leaves, m, undefined, false);
    for (const p of m.subMeshes) p.setBoundingInfo(m.getBoundingInfo());
    m.receiveShadows = true;
    s.mesh = m;
    this.cast(s, Math.hypot(s.c.x - this.near[0], s.c.z - this.near[1]) < this.shade + CHUNK / 2);
    this.carve(s.far);
  }

  private takeFar(b: Block, d: MeshData, parts: number[]): void {
    b.asked = false;
    if (!b.want) return;
    b.mesh = this.mesh(`far${b.id}`, d);
    b.parts = parts;
    b.shown = '';
    this.carve(b);
  }

  /** Leaves the squares that stand near out of the far mesh; neighbours in the index are drawn in one go */
  private carve(b: Block): void {
    const m = b.mesh;
    if (!m) return;
    const shown = b.list.map((s) => (s.lod === 2 ? 1 : 0)).join('');
    if (shown === b.shown) return;
    b.shown = shown;
    const n = m.getTotalVertices(), runs: [number, number, number][] = [];
    for (const [skin, at] of [[0, 1], [1, 3]]) {
      for (let k = 0; k < b.parts.length; k += 5) {
        if (this.squares[b.parts[k]].lod < 2 || !b.parts[k + at + 1]) continue;
        const last = runs.at(-1);
        if (last && last[0] === skin && last[1] + last[2] === b.parts[k + at]) last[2] += b.parts[k + at + 1];
        else runs.push([skin, b.parts[k + at], b.parts[k + at + 1]]);
      }
    }
    m.releaseSubMeshes();
    m.subMeshes = [];
    for (const [skin, from, count] of runs) new SubMesh(skin, 0, n, from, count, m, undefined, false).setBoundingInfo(m.getBoundingInfo());
    m.setEnabled(runs.length > 0);
  }

  private mesh(name: string, d: MeshData): Mesh {
    const engine = this.scene.getEngine(), m = new Mesh(name, this.scene), n = d.pos.length / 3;
    m.setVerticesBuffer(new VertexBuffer(engine, d.pos, VertexBuffer.PositionKind, false));
    m.setVerticesBuffer(new VertexBuffer(engine, d.nor, VertexBuffer.NormalKind, false, false, 4, false, 0, 3, VertexBuffer.BYTE, true, true));
    m.setVerticesBuffer(new VertexBuffer(engine, d.uv, VertexBuffer.UVKind, false));
    m.setVerticesBuffer(new VertexBuffer(engine, d.col, VertexBuffer.ColorKind, false, false, 4, false, 0, 4, VertexBuffer.UNSIGNED_BYTE, true, true));
    m.setIndices(d.idx, n);
    m.hasVertexAlpha = false;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < d.pos.length; i += 3) {
      const x = d.pos[i], y = d.pos[i + 1], z = d.pos[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    m.setBoundingInfo(new BoundingInfo(n ? new Vector3(x0, y0, z0) : Vector3.Zero(), n ? new Vector3(x1, y1, z1) : Vector3.Zero()));
    m.doNotSyncBoundingInfo = true;
    m.material = this.skin;
    m.subMeshes = [];
    m.isPickable = false;
    m.freezeWorldMatrix();
    return m;
  }

  /** After a change of the shadows */
  recast(): void { for (const s of this.squares) { s.casts = false; if (s.mesh) this.cast(s, Math.hypot(s.c.x - this.near[0], s.c.z - this.near[1]) < this.shade + CHUNK / 2); } }
}
