import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';

Effect.ShadersStore.blobVertexShader = `precision highp float; attribute vec3 position; attribute vec4 world0, world1, world2, world3; uniform mat4 viewProjection; varying vec2 p; varying float k;
void main() { mat4 w = mat4(world0, world1, world2, world3); p = position.xz; k = world3.w; vec4 q = vec4((w * vec4(position, 0.0)).xyz + world3.xyz, 1.0); gl_Position = viewProjection * q; gl_Position.z -= 0.0008 * gl_Position.w; }`;
Effect.ShadersStore.blobFragmentShader = 'precision highp float; varying vec2 p; varying float k; void main() { vec2 q = abs(p); float d = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 0.3333); gl_FragColor = vec4(0.05, 0.035, 0.02, k * smoothstep(1.0, 0.25, d)); }';

const ROOM = 128;

/** Soft dark patches under people and vehicles, at every level of quality */
export class Blobs {
  private mesh: Mesh;
  private m = new Float32Array(16 * ROOM);
  private n = 0;
  constructor(scene: Scene) {
    const mesh = (this.mesh = new Mesh('blobs', scene));
    mesh.setVerticesData(VertexBuffer.PositionKind, [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
    mesh.setIndices([0, 1, 2, 0, 2, 3]);
    const s = new ShaderMaterial('blob', scene, 'blob', { attributes: ['position', 'world0', 'world1', 'world2', 'world3'], uniforms: ['viewProjection'], needAlphaBlending: true });
    s.backFaceCulling = false; s.disableDepthWrite = true; s.alphaMode = Constants.ALPHA_COMBINE;
    mesh.material = s;
    mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false;
    mesh.thinInstanceSetBuffer('matrix', this.m, 16, false);
  }
  begin(): void { this.n = 0; }
  /** Half width across, half length along the way it looks */
  add(x: number, y: number, z: number, yaw: number, wide: number, long: number, dark: number): void {
    if (this.n >= ROOM) return;
    const o = this.n++ * 16, m = this.m, c = Math.cos(yaw), s = Math.sin(yaw);
    m[o] = c * wide; m[o + 1] = 0; m[o + 2] = -s * wide; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * long; m[o + 9] = 0; m[o + 10] = c * long; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y + 0.02; m[o + 14] = z; m[o + 15] = dark;
  }
  end(): void { this.mesh.setEnabled(this.n > 0); this.mesh.thinInstanceCount = this.n; if (this.n) this.mesh.thinInstanceBufferUpdated('matrix'); }
}
