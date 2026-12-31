import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { LEVELS, type Level } from '../core/settings.ts';
import { Builder, greyHouse, type MeshData } from './build.ts';
import { readPlot, type Plot, type SectorPack } from './pack.ts';

export const CHUNK = 64;

interface Chunk { x: number; z: number; plots: Plot[]; edges: [number[], boolean][]; mesh?: Mesh }

/** The houses, in squares of 64 metres that are switched on and off by distance. */
export class Town {
  private chunks: Chunk[] = [];
  private material: StandardMaterial;

  constructor(private scene: Scene, pack: SectorPack) {
    const cells = new Map<string, Chunk>();
    const at = (x: number, z: number) => {
      const i = Math.floor(x / CHUNK), j = Math.floor(z / CHUNK), k = `${i},${j}`;
      let c = cells.get(k);
      if (!c) cells.set(k, (c = { x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, plots: [], edges: [] }));
      return c;
    };
    for (const row of pack.plots) { const p = readPlot(row); at(p.x, p.z).plots.push(p); }
    for (const w of pack.walls) at((w[0] + w[2]) / 2, (w[1] + w[3]) / 2).edges.push([w, false]);
    for (const w of pack.blocks) at((w[0] + w[2]) / 2, (w[1] + w[3]) / 2).edges.push([w, true]);
    this.chunks = [...cells.values()];
    this.material = new StandardMaterial('grey', scene);
    this.material.specularColor = Color3.Black();
  }

  update(x: number, z: number, level: Level, all = false): void {
    const sight = LEVELS[level].sight;
    let budget = all ? Infinity : 2;
    for (const c of this.chunks) {
      const near = Math.hypot(c.x - x, c.z - z) < sight + CHUNK;
      if (near && !c.mesh && budget-- > 0) c.mesh = this.make(c);
      c.mesh?.setEnabled(near);
    }
  }

  private make(c: Chunk): Mesh {
    const b = new Builder();
    for (const p of c.plots) greyHouse(b, p);
    for (const [[x0, y0, x1, y1], road] of c.edges) {
      const a = Math.atan2(y1 - y0, x1 - x0), l = Math.hypot(x1 - x0, y1 - y0) / 2;
      if (!road) { b.box((x0 + x1) / 2, (y0 + y1) / 2, 0, 2.4, l, 0.1, a, [0.56, 0.54, 0.5]); continue; }
      const n = Math.max(1, Math.round(l / 1.2));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        b.box(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0, 1.05, l / n - 0.04, 0.25, a, i % 2 ? [0.75, 0.16, 0.1] : [0.85, 0.82, 0.75]);
      }
    }
    return toMesh(`c${c.x},${c.z}`, b.done(), this.material, this.scene);
  }
}

export function toMesh(name: string, d: MeshData, material: StandardMaterial, scene: Scene): Mesh {
  const m = new Mesh(name, scene);
  const v = new VertexData();
  v.positions = d.pos; v.normals = d.nor; v.colors = d.col; v.indices = d.idx;
  v.applyToMesh(m);
  m.material = material;
  m.receiveShadows = true;
  m.isPickable = false;
  m.freezeWorldMatrix();
  m.doNotSyncBoundingInfo = true;
  return m;
}
