import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { SectorPack } from './pack.ts';

/** As in tools/pack-sector.py. The base class asks for the code before the fields are filled, so it cannot come from the pack. */
const GREY_PER_METRE = "20.0";

/** Mixes asphalt, sand and grass by the ground picture: distances to road, strip and wall in metres. */
class GroundPlugin extends MaterialPluginBase {
  constructor(material: StandardMaterial, private pack: SectorPack, private picture: Texture) {
    super(material, 'Ground', 200, { GROUND_PICTURE: false }, true, true);
  }
  override getClassName(): string { return 'GroundPlugin'; }
  override getSamplers(samplers: string[]): void { samplers.push('groundPicture'); }
  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
    return { ubo: [{ name: 'groundBox', size: 4, type: 'vec4' }], fragment: 'uniform vec4 groundBox;' };
  }
  override isReadyForSubMesh(): boolean { return this.picture.isReady(); }
  override bindForSubMesh(ubo: UniformBuffer): void {
    const [x0, z0, x1, z1] = this.pack.bounds;
    ubo.updateFloat4('groundBox', x0, z0, 1 / (x1 - x0), 1 / (z1 - z0));
    ubo.setTexture('groundPicture', this.picture);
  }
  override getCustomCode(type: string): Record<string, string> | null {
    if (type !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
uniform sampler2D groundPicture;
float gHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
vec2 gp = vPositionW.xz;
vec3 gd = (texture2D(groundPicture, (gp - groundBox.xy) * groundBox.zw).rgb * 255.0 - 128.0) / ${GREY_PER_METRE};
float gn = gNoise(gp * 0.35) * 0.6 + gNoise(gp * 1.7) * 0.4;
float road = smoothstep(-0.25, 0.5, gd.r + (gn - 0.5) * 1.6);
float strip = smoothstep(-0.1, 0.3, gd.g + (gn - 0.5) * 0.6);
vec3 gc = mix(vec3(0.60, 0.52, 0.41), vec3(0.67, 0.59, 0.47), gn);
gc = mix(gc, mix(vec3(0.42, 0.40, 0.375), vec3(0.55, 0.50, 0.43), gn), road * 0.85);
gc = mix(gc, mix(vec3(0.26, 0.33, 0.13), vec3(0.50, 0.45, 0.30), gn), strip);
gc *= 1.0 - 0.35 * smoothstep(-1.2, 0.2, gd.b);
baseColor.rgb = gc;`,
    };
  }
}

export async function makeGround(scene: Scene, pack: SectorPack, pictureUrl: string): Promise<Mesh> {
  const data = new VertexData();
  const { v, f } = pack.ground;
  const pos = new Float32Array(v.length);
  for (let i = 0; i < v.length; i += 3) { pos[i] = v[i]; pos[i + 1] = v[i + 2]; pos[i + 2] = v[i + 1]; }
  data.positions = pos;
  data.indices = f;
  const nor: number[] = [];
  VertexData.ComputeNormals(pos, f, nor);
  if (nor[1] < 0) { // the map's sense of turning is not the game's
    data.indices = f.map((_, i) => f[i - (i % 3) + [0, 2, 1][i % 3]]);
    for (let i = 0; i < nor.length; i++) nor[i] = -nor[i];
  }
  data.normals = nor;
  const mesh = new Mesh('ground', scene);
  data.applyToMesh(mesh);
  const picture = await new Promise<Texture>((resolve, reject) => {
    const t: Texture = new Texture(pictureUrl, scene, { noMipmap: true, invertY: true, samplingMode: Texture.BILINEAR_SAMPLINGMODE, onLoad: () => resolve(t), onError: (m) => reject(new Error(m)) });
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  });
  const material = new StandardMaterial('ground', scene);
  material.specularColor = Color3.Black();
  new GroundPlugin(material, pack, picture);
  mesh.material = material;
  mesh.receiveShadows = true;
  mesh.freezeWorldMatrix();
  mesh.isPickable = false;
  return mesh;
}
