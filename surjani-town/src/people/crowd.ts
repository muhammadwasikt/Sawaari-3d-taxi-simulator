import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Actor, Clip, Kind, PeopleTable } from './actor.ts';
import { peopleSurface } from '../world/surface.ts';

const ROOM = 32;

function half(h: number): number {
  const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1;
  return s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024));
}

export class Crowd {
  readonly kinds: string[];
  private sets = new Map<string, { kind: Kind; lods: { mesh: Mesh; m: Float32Array; move: Float32Array; dye: Float32Array; n: number }[] }>();

  constructor(scene: Scene, readonly table: PeopleTable, blob: ArrayBuffer) {
    this.kinds = Object.keys(table.people);
    const wide = table.bones * 3, lines = Math.ceil(table.rows / 2);
    const moves = new Uint16Array(wide * 2 * lines * 4), src = this.film = new Uint16Array(blob, table.moves, table.rows * wide * 4);
    for (let r = 0; r < table.rows; r++) moves.set(src.subarray(r * wide * 4, (r + 1) * wide * 4), ((r >> 1) * 2 + (r & 1)) * wide * 4);
    const film = new RawTexture(moves, wide * 2, lines, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Texture.NEAREST_SAMPLINGMODE, Constants.TEXTURETYPE_HALF_FLOAT);
    const skin = new Texture('/textures/people.webp', scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    skin.anisotropicFilteringLevel = 4;
    const material = peopleSurface(scene, skin, film, wide);
    const engine = scene.getEngine();
    for (const [name, kind] of Object.entries(table.people)) {
      this.sets.set(name, {
        kind,
        lods: kind.lods.map((l, i) => {
          const mesh = new Mesh(`${name}${i}`, scene);
          const add = (at: number, n: number, k: string, type: number, unit: boolean) => {
            const T = type === VertexBuffer.SHORT ? Int16Array : type === VertexBuffer.UNSIGNED_SHORT ? Uint16Array : type === VertexBuffer.BYTE ? Int8Array : Uint8Array;
            mesh.setVerticesBuffer(new VertexBuffer(engine, new T(blob, at, l.v * n), k, false, false, n * T.BYTES_PER_ELEMENT, false, 0, n, type, unit, true));
          };
          add(l.pos, 4, VertexBuffer.PositionKind, VertexBuffer.SHORT, false);
          add(l.nor, 4, VertexBuffer.NormalKind, VertexBuffer.BYTE, true);
          add(l.uv, 2, VertexBuffer.UVKind, VertexBuffer.UNSIGNED_SHORT, true);
          add(l.col, 4, VertexBuffer.ColorKind, VertexBuffer.UNSIGNED_BYTE, true);
          add(l.bone, 4, 'pBone', VertexBuffer.UNSIGNED_BYTE, false);
          add(l.weight, 4, 'pWeight', VertexBuffer.UNSIGNED_BYTE, true);
          mesh.setBoundingInfo(new BoundingInfo(new Vector3(-1, 0, -1), new Vector3(1, 2, 1)));
          mesh.setIndices(new Uint16Array(blob, l.idx, l.i), l.v);
          mesh.material = material;
          mesh.hasVertexAlpha = false;
          mesh.alwaysSelectAsActiveMesh = true;
          mesh.doNotSyncBoundingInfo = true;
          mesh.receiveShadows = true;
          mesh.isPickable = false;
          const set = { mesh, m: new Float32Array(16 * ROOM), move: new Float32Array(4 * ROOM), dye: new Float32Array(4 * ROOM), n: 0 };
          mesh.thinInstanceSetBuffer('matrix', set.m, 16, false);
          mesh.thinInstanceSetBuffer('pMove', set.move, 4, false);
          mesh.thinInstanceSetBuffer('pDye', set.dye, 4, false);
          mesh.setEnabled(false);
          return set;
        }),
      });
    }
  }

  /** At most so many people in full detail; where more stand round one, the circle of detail gets smaller */
  full = 6;
  private circle = 9;
  private film!: Uint16Array;
  /** Where a bone's own point (metres, in the pose of binding) is for somebody now. For things in the hand; fading is not counted. */
  hold(a: Actor, bone: number, p: [number, number, number], out: { x: number; y: number; z: number }): void {
    const { kind } = this.sets.get(a.kind)!, [from, count, pace, rate] = kind.clips[a.clip];
    const f = Math.floor(a.clip === 'jump' ? Math.min(count - 1, a.t * rate) : ((((pace ? a.t / pace : a.t) * rate) % count) + count) % count);
    const o = ((kind.row + from + f) * this.table.bones + bone) * 12, m = (i: number) => half(this.film[o + i]);
    const [x, y, z] = [0, 4, 8].map((r) => (m(r) * p[0] + m(r + 1) * p[1] + m(r + 2) * p[2] + m(r + 3)) * a.size), c = Math.cos(a.heading), s = Math.sin(a.heading);
    out.x = a.x + x * c + z * s; out.y = a.y + y; out.z = a.z - x * s + z * c;
  }

  begin(): void {
    let n = 0;
    for (const s of this.sets.values()) n += s.lods[0].n;
    this.circle = n > this.full ? Math.max(1.2, this.circle * 0.94) : Math.min(9, this.circle * 1.01);
    for (const s of this.sets.values()) for (const l of s.lods) l.n = 0;
  }

  /** `away` is the distance to the eye */
  add(a: Actor, away: number): void {
    const s = this.sets.get(a.kind)!, l = s.lods[away < this.circle ? 0 : away < 22 ? 1 : 2];
    if (l.n >= ROOM) return;
    const n = l.n++, c = Math.cos(a.heading) * a.size, d = Math.sin(a.heading) * a.size, m = l.m, o = n * 16, ca = Math.cos(a.lean ?? 0), sa = Math.sin(a.lean ?? 0);
    m[o] = c * ca; m[o + 1] = a.size * sa; m[o + 2] = -d * ca; m[o + 3] = 0; m[o + 4] = -c * sa; m[o + 5] = a.size * ca; m[o + 6] = d * sa; m[o + 7] = 0;
    m[o + 8] = d; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0; m[o + 12] = a.x; m[o + 13] = a.y; m[o + 14] = a.z; m[o + 15] = 1;
    const row = (clip: Clip, t: number, near: boolean): [number, number, number] => {
      const [from, count, pace, rate] = s.kind.clips[clip];
      const f = clip === 'jump' ? Math.min(count - 1.001, t * rate) : ((((pace ? t / pace : t) * rate) % count) + count) % count;
      const i = Math.floor(f);
      return near ? [s.kind.row + from + (Math.round(f) % count), 0, 0] : [s.kind.row + from + i, s.kind.row + from + ((i + 1) % count), f - i];
    };
    if (a.fade > 0.01) {
      l.move[n * 4] = row(a.clip, a.t, true)[0]; l.move[n * 4 + 1] = row(a.from, a.fromT, true)[0]; l.move[n * 4 + 2] = a.fade;
    } else l.move.set(row(a.clip, a.t, false), n * 4);
    l.move[n * 4 + 3] = a.skin;
    l.dye[n * 4] = a.dye[0]; l.dye[n * 4 + 1] = a.dye[1]; l.dye[n * 4 + 2] = a.dye[2]; l.dye[n * 4 + 3] = a.second;
  }

  end(): void {
    for (const s of this.sets.values()) for (const l of s.lods) {
      l.mesh.setEnabled(l.n > 0);
      if (!l.n) continue;
      l.mesh.thinInstanceCount = l.n;
      l.mesh.thinInstanceBufferUpdated('matrix'); l.mesh.thinInstanceBufferUpdated('pMove'); l.mesh.thinInstanceBufferUpdated('pDye');
    }
  }
}
