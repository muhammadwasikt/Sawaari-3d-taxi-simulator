import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Clip } from '../people/actor.ts';
import type { Colour } from '../world/layers.ts';

interface Lod { v: number; at: number; idx: number; i: number }
type Part = 'body' | 'steer' | 'wheel' | 'glass';
export interface CarKind {
  /** x, y, z, steers */ wheels: [number, number, number, number][]; r: number; /** the steering axis: height, z */ axis?: [number, number]; /** z of the upright line the front wheel turns about, if another */ fork?: number;
  /** half width, half height, half length */ size: [number, number, number];
  /** how one sits, and where the hips are: x, y, z. The first drives */ seats: [Clip, number, number, number][];
  /** where one stands to get in: x beside, z */ door: [number, number];
  parts: Record<Part, Lod[] | undefined>;
}
export type CarTable = Record<string, CarKind>;

export interface CarPose { kind: string; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; steer: number; spin: number; dye: Colour }

const ROOM = 64;
interface Set { mesh: Mesh; m: Float32Array; dye: Float32Array; n: number; size: number }

/** Draws all vehicles of a kind with a few calls. Filled anew in every frame. */
export class Fleet {
  private sets = new Map<string, Partial<Record<Part, Set[]>>>();
  private a = new Matrix(); private b = new Matrix(); private c = new Matrix();

  constructor(scene: Scene, readonly table: CarTable, blob: ArrayBuffer, paint: StandardMaterial, glass: StandardMaterial) {
    const engine = scene.getEngine();
    for (const [name, kind] of Object.entries(table)) {
      const parts: Partial<Record<Part, Set[]>> = {};
      for (const [part, lods] of Object.entries(kind.parts) as [Part, Lod[] | undefined][]) {
        if (!lods) continue;
        parts[part] = lods.map((l, i) => {
          const mesh = new Mesh(`${name}-${part}${i}`, scene);
          mesh.setVerticesBuffer(new VertexBuffer(engine, new Float32Array(blob, l.at, l.v * 3), VertexBuffer.PositionKind, false));
          mesh.setVerticesBuffer(new VertexBuffer(engine, new Float32Array(blob, l.at + l.v * 12, l.v * 2), VertexBuffer.UVKind, false));
          mesh.setVerticesBuffer(new VertexBuffer(engine, new Int8Array(blob, l.at + l.v * 20, l.v * 4), VertexBuffer.NormalKind, false, false, 4, false, 0, 3, VertexBuffer.BYTE, true, true));
          mesh.setVerticesBuffer(new VertexBuffer(engine, new Uint8Array(blob, l.at + l.v * 24, l.v * 4), VertexBuffer.ColorKind, false, false, 4, false, 0, 4, VertexBuffer.UNSIGNED_BYTE, true, true));
          mesh.setIndices(new Uint16Array(blob, l.idx, l.i), l.v);
          mesh.setBoundingInfo(new BoundingInfo(new Vector3(-1, 0, -2), new Vector3(1, 2, 2)));
          mesh.material = part === 'glass' ? glass : paint;
          mesh.hasVertexAlpha = false;
          mesh.alwaysSelectAsActiveMesh = mesh.doNotSyncBoundingInfo = mesh.receiveShadows = true;
          mesh.isPickable = false;
          const size = part === 'wheel' ? ROOM * kind.wheels.length : ROOM;
          const set: Set = { mesh, m: new Float32Array(16 * size), dye: new Float32Array(4 * size).fill(1), n: 0, size };
          mesh.thinInstanceSetBuffer('matrix', set.m, 16, false);
          mesh.thinInstanceSetBuffer('cDye', set.dye, 4, false);
          mesh.setEnabled(false);
          return set;
        });
      }
      this.sets.set(name, parts);
    }
  }

  begin(): void { for (const p of this.sets.values()) for (const l of Object.values(p)) for (const s of l) s.n = 0; }

  add(v: CarPose, away: number): void {
    const parts = this.sets.get(v.kind)!, kind = this.table[v.kind], lod = away < 16 ? 0 : away < 48 ? 1 : 2, { a, b, c } = this;
    Matrix.RotationYawPitchRollToRef(v.yaw, v.pitch, v.roll, a);
    a.setTranslationFromFloats(v.x, v.y, v.z);
    this.put(parts.body![lod], a, v.dye);
    if (parts.glass) this.put(parts.glass[lod], a, v.dye);
    if (parts.steer) {
      Matrix.RotationYToRef(v.steer, b);
      const z = kind.axis![1];
      b.setTranslationFromFloats(0, 0, 0);
      Matrix.TranslationToRef(0, 0, -z, c); c.multiplyToRef(b, b);
      b.addTranslationFromFloats(0, 0, z);
      b.multiplyToRef(a, c);
      this.put(parts.steer[lod], c, v.dye);
    }
    for (const [x, y, z, turns] of kind.wheels) {
      const flip = x < 0 ? Math.PI : 0;
      Matrix.RotationXToRef(flip ? -v.spin : v.spin, b);
      Matrix.RotationYToRef((turns ? v.steer : 0) + flip, c);
      b.multiplyToRef(c, b);
      if (kind.axis && turns) { const o = kind.fork ?? kind.axis[1], d = z - o; b.setTranslationFromFloats(Math.sin(v.steer) * d, y, o + Math.cos(v.steer) * d); } else b.setTranslationFromFloats(x, y, z);
      b.multiplyToRef(a, c);
      this.put(parts.wheel![lod], c, v.dye);
    }
  }

  private put(s: Set, m: Matrix, dye: Colour): void {
    if (s.n >= s.size) return;
    m.copyToArray(s.m, s.n * 16);
    s.dye[s.n * 4] = dye[0]; s.dye[s.n * 4 + 1] = dye[1]; s.dye[s.n * 4 + 2] = dye[2];
    s.n++;
  }

  end(): void {
    for (const p of this.sets.values()) for (const l of Object.values(p)) for (const s of l) {
      s.mesh.setEnabled(s.n > 0);
      if (!s.n) continue;
      s.mesh.thinInstanceCount = s.n;
      s.mesh.thinInstanceBufferUpdated('matrix'); s.mesh.thinInstanceBufferUpdated('cDye');
    }
  }
}
