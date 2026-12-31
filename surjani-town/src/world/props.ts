import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import type { Material } from '@babylonjs/core/Materials/material';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Kit } from './kit.ts';
import { frame, Sink } from './sink.ts';

/** One part of the kit that moves about: what the player carries */
export class Prop {
  readonly mesh: Mesh;
  constructor(scene: Scene, kit: Kit, part: string, skin: Material) {
    const s = new Sink(kit), w: [number, number, number] = [1, 1, 1];
    s.part(part, frame(0, 0, 0, 0), 0, 0, 0, [w, w, w, w]);
    const d = s.done(), e = scene.getEngine(), m = (this.mesh = new Mesh(part, scene));
    m.setVerticesBuffer(new VertexBuffer(e, d.pos, VertexBuffer.PositionKind, false));
    m.setVerticesBuffer(new VertexBuffer(e, d.nor, VertexBuffer.NormalKind, false, false, 4, false, 0, 3, VertexBuffer.BYTE, true, true));
    m.setVerticesBuffer(new VertexBuffer(e, d.uv, VertexBuffer.UVKind, false));
    m.setVerticesBuffer(new VertexBuffer(e, d.col, VertexBuffer.ColorKind, false, false, 4, false, 0, 4, VertexBuffer.UNSIGNED_BYTE, true, true));
    m.setIndices(d.idx, d.pos.length / 3);
    m.hasVertexAlpha = false; m.material = skin; m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
    m.setEnabled(false);
  }
}

Effect.ShadersStore.markVertexShader = `precision highp float; attribute vec3 position; attribute vec4 world0, world1, world2, world3; uniform mat4 viewProjection; varying vec3 q; varying float k;
void main() { q = position; k = world3.w; gl_Position = viewProjection * vec4((mat4(world0, world1, world2, world3) * vec4(position, 0.0)).xyz + world3.xyz, 1.0); }`;
Effect.ShadersStore.markFragmentShader = `precision highp float; varying vec3 q; varying float k; uniform float time;
void main() {
  vec3 hue = k > 1.5 ? vec3(0.2, 0.75, 0.66) : vec3(1.0, 0.69, 0.12); float a = min(k, 1.0); // teal for side jobs
  if (q.y < 0.5) { float r = length(q.xz), ring = smoothstep(0.06, 0.0, abs(r - 0.92)) + smoothstep(0.05, 0.0, abs(r - fract(time * 0.6))) * (1.0 - r) * 0.8; if (r > 1.0) discard; gl_FragColor = vec4(hue, (ring + 0.10) * a); return; }
  vec3 n = normalize(cross(dFdx(q), dFdy(q))); float l = 0.62 + 0.38 * abs(n.x * 0.8 + n.y * 0.6);
  gl_FragColor = vec4(hue * l, a); }`;

const ROOM = 8;
/** A lozenge from the truck painter's stock over a head, and a ring on the ground: here is something to do */
export class Marks {
  private mesh: Mesh;
  private m = new Float32Array(16 * ROOM);
  private n = 0;
  private skin: ShaderMaterial;
  constructor(scene: Scene) {
    const mesh = (this.mesh = new Mesh('marks', scene));
    const y = 2, pos = [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1, 0, y + 0.34, 0, 0, y - 0.34, 0, 0.19, y, 0, 0, y, 0.19, -0.19, y, 0, 0, y, -0.19];
    mesh.setVerticesData(VertexBuffer.PositionKind, pos);
    mesh.setIndices([0, 1, 2, 0, 2, 3, ...[6, 7, 8, 9].flatMap((a, i, l) => [4, a, l[(i + 1) % 4], 5, l[(i + 1) % 4], a])]);
    this.skin = new ShaderMaterial('mark', scene, 'mark', { attributes: ['position', 'world0', 'world1', 'world2', 'world3'], uniforms: ['viewProjection', 'time'], needAlphaBlending: true });
    this.skin.backFaceCulling = false; this.skin.disableDepthWrite = true; this.skin.alphaMode = Constants.ALPHA_COMBINE;
    mesh.material = this.skin; mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false;
    mesh.thinInstanceSetBuffer('matrix', this.m, 16, false);
  }
  begin(): void { this.n = 0; }
  /** `away` from the eye: far marks grow, so that one finds them */
  add(x: number, y: number, z: number, time: number, away: number, shown = 1): void {
    if (this.n >= ROOM) return;
    const o = this.n++ * 16, c = Math.cos(time * 1.7), s = Math.sin(time * 1.7), k = Math.max(1, away / 22), m = this.m;
    m.set([c * k, 0, -s * k, 0, 0, k, 0, 0, s * k, 0, c * k, 0, x, y + 0.05 + Math.sin(time * 2.6) * 0.04, z, shown], o);
  }
  end(time: number): void { this.mesh.setEnabled(this.n > 0); this.mesh.thinInstanceCount = this.n; this.skin.setFloat('time', time); if (this.n) this.mesh.thinInstanceBufferUpdated('matrix'); }
}
