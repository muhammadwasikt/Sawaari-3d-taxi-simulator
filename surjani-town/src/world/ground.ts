import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { SectorPack } from './pack.ts';
import type { Surfaces } from './surface.ts';

export async function makeGround(scene: Scene, pack: SectorPack, pictureUrl: string, surfaces: Surfaces): Promise<Mesh> {
  const data = new VertexData();
  const { v, f } = pack.ground;
  const pos = new Float32Array(v.length), up = new Float32Array(v.length);
  for (let i = 0; i < v.length; i += 3) { pos[i] = v[i]; pos[i + 1] = v[i + 2]; pos[i + 2] = v[i + 1]; up[i + 1] = 1; }
  data.positions = pos;
  data.normals = up; // slopes are gentle; one light for all hides the seams
  const nor: number[] = [];
  VertexData.ComputeNormals(pos, f, nor);
  data.indices = nor[1] < 0 ? f.map((_, i) => f[i - (i % 3) + [0, 2, 1][i % 3]]) : f; // the map's sense of turning is not the game's
  const mesh = new Mesh('ground', scene);
  data.applyToMesh(mesh);
  const picture = await new Promise<Texture>((resolve, reject) => {
    const t: Texture = new Texture(pictureUrl, scene, { noMipmap: true, invertY: true, samplingMode: Texture.BILINEAR_SAMPLINGMODE, onLoad: () => resolve(t), onError: (m) => reject(new Error(m)) });
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  });
  mesh.material = surfaces.ground(pack, picture);
  mesh.receiveShadows = true;
  mesh.freezeWorldMatrix();
  mesh.isPickable = false;
  return mesh;
}
