import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Frustum } from '@babylonjs/core/Maths/math.frustum';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3, Vector4, type Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { FINE, have, sky as photo, SUN } from './fine.ts';
import { L } from './layers.ts';
import { air, FILM } from './surface.ts';

type V = [number, number, number];
interface Light { sun: V; sunPower: number; dome: V; domePower: number; earth: V; top: V; low: V; cloud: number; exposure: number; night: number }

const NOON: Light = { sun: [1, 0.93, 0.8], sunPower: 0.72, dome: [0.72, 0.86, 1], domePower: 0.27, earth: [0.42, 0.34, 0.25], top: [0.2, 0.38, 0.68], low: [0.62, 0.66, 0.69], cloud: 0.35, exposure: 1.6, night: 0 };
const GREY: Light = { sun: [1, 0.97, 0.93], sunPower: 0.34, dome: [0.97, 0.98, 1], domePower: 0.5, earth: [0.3, 0.245, 0.185], top: [0.62, 0.63, 0.67], low: [0.7, 0.69, 0.685], cloud: 1, exposure: 1.5, night: 0 };
const DUSK: Light = { sun: [1, 0.6, 0.32], sunPower: 0.55, dome: [0.75, 0.72, 0.9], domePower: 0.24, earth: [0.4, 0.3, 0.24], top: [0.2, 0.26, 0.46], low: [0.95, 0.6, 0.36], cloud: 0.5, exposure: 1.65, night: 0.35 };
const NIGHT: Light = { sun: [0.55, 0.66, 1], sunPower: 0.07, dome: [0.55, 0.62, 0.9], domePower: 0.1, earth: [0.3, 0.26, 0.24], top: [0.008, 0.012, 0.03], low: [0.05, 0.045, 0.05], cloud: 0.3, exposure: 1.9, night: 1 };

/** Strength of the sun beside a sky that gives a white floor 1 */
const FINE_SUN = 10;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function blend(a: Light, b: Light, t: number): Light {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a) as (keyof Light)[]) {
    const x = a[k], y = b[k];
    out[k] = Array.isArray(x) ? x.map((v, i) => mix(v, (y as V)[i], t)) : mix(x, y as number, t);
  }
  return out as unknown as Light;
}
const ramp = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

Effect.ShadersStore.domeVertexShader = 'precision highp float; attribute vec3 position; uniform mat4 viewProjection; uniform vec3 eye; varying vec3 vDir; void main() { vDir = position; vec4 p = viewProjection * vec4(position * 50.0 + eye, 1.0); gl_Position = p.xyww; }';
if (FINE) Effect.ShadersStore.domeFragmentShader = `precision highp float; varying vec3 vDir; uniform vec4 uAir; uniform vec4 uHaze; uniform vec4 sun; uniform sampler2D sSeen;
${FILM}
void main() { vec3 d = normalize(vDir); float u = atan(d.z, d.x) / 6.2831853 + 0.5, v = (0.5 - asin(d.y) / 3.14159265) / 0.515625;
  vec3 c = textureLod(sSeen, vec2(u, min(v, 0.999)), 0.0).rgb; c = pow(c, vec3(2.2)); c = 1.6 * c / max(1.0 - c, 0.03); // the picture is squeezed in tools/bake-sky.py
  c = mix(c, uHaze.rgb, 1.0 - smoothstep(-0.01, 0.13, d.y)); gl_FragColor = vec4(film(c), 1.0); }`;
else Effect.ShadersStore.domeFragmentShader = `precision highp float; precision highp sampler2DArray;
varying vec3 vDir; uniform vec4 uAir; uniform vec4 uHaze; uniform vec3 top; uniform vec3 low; uniform vec4 sun; uniform vec3 sunC; uniform float cloud; uniform sampler2DArray sColour;
${FILM}
void main() {
  vec3 d = normalize(vDir); float h = max(d.y, 0.0);
  vec3 c = mix(low, top, pow(h, 0.55));
  float s = max(dot(d, sun.xyz), 0.0);
  c += sunC * (pow(s, 900.0) * 9.0 + pow(s, 24.0) * 0.22) * sun.w;
  if (d.y > 0.01) {
    vec2 p = d.xz / (d.y + 0.22) * 0.16 + uAir.z * 0.0006;
    float n = texture(sColour, vec3(p, ${L.CLOUDS}.0)).r * 0.6 + texture(sColour, vec3(p * 2.7 + 0.3, ${L.CLOUDS}.0)).b * 0.28 + texture(sColour, vec3(p * 0.45, ${L.CLOUDS}.0)).b * 0.3;
    float k = smoothstep(0.78 - 0.55 * cloud, 1.05 - 0.35 * cloud, n) * smoothstep(0.0, 0.2, d.y);
    vec3 cc = mix(low * 1.04, low * 0.66 + top * 0.12, smoothstep(0.45, 1.0, n));
    c = mix(c, cc, k * (0.45 + 0.5 * cloud));
    float star = step(0.9975, fract(sin(dot(floor(d * 210.0), vec3(12.9, 78.2, 37.7))) * 43758.5));
    c += star * uAir.y * (1.0 - k) * 0.5 * smoothstep(0.6, 1.0, uAir.y);
  }
  c = mix(c, uHaze.rgb, 1.0 - smoothstep(-0.02, 0.16, d.y));
  gl_FragColor = vec4(film(c), 1.0);
}`;

/** Sun, sky and air for an hour of the day, clear or overcast as in the monsoon */
export class Sky {
  hour = 9;
  grey = 0.15;

  /** An hour of the town takes two minutes; clouds come and go over some hours */
  pass(dt: number): void {
    this.hour = (this.hour + dt / 120) % 24;
    const want = 0.5 + 0.5 * Math.sin(this.hour * 0.7 + 4.4);
    this.grey += (want - this.grey) * Math.min(1, dt / 90);
    this.apply();
  }

  private dome: HemisphericLight;
  private sun: DirectionalLight;
  private ball: Mesh;
  private paint: ShaderMaterial;
  shadows: CascadedShadowGenerator | null = null;

  constructor(private scene: Scene, noise: BaseTexture) {
    scene.imageProcessingConfiguration.isEnabled = FINE;
    scene.imageProcessingConfiguration.applyByPostProcess = FINE; // or Babylon bends the colours of its PBR surfaces before our film does
    scene.ambientColor = Color3.Black();
    this.dome = new HemisphericLight('dome', new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
    this.dome.specular = this.sun.specular = Color3.Black();
    this.ball = CreateSphere('sky', { diameter: 2, segments: 12, sideOrientation: 1 }, scene);
    this.paint = new ShaderMaterial('sky', scene, 'dome', { attributes: ['position'], uniforms: ['viewProjection', 'eye', 'uAir', 'uHaze', 'top', 'low', 'sun', 'sunC', 'cloud'], samplers: ['sColour', 'sSeen'] });
    if (FINE) this.paint.setTexture('sSeen', photo.seen!); else this.paint.setTexture('sColour', noise);
    this.paint.backFaceCulling = false;
    this.paint.disableDepthWrite = true;
    this.ball.material = this.paint;
    this.ball.isPickable = false;
    this.ball.alwaysSelectAsActiveMesh = true;
    this.ball.onBeforeRenderObservable.add(() => this.paint.setVector3('eye', scene.activeCamera!.globalPosition));
    this.apply();
  }

  /** n cascades; 0 leaves only the baked shade */
  setShadows(n: number, far: number): void {
    this.shadows?.dispose();
    this.shadows = null;
    if (!n) return;
    const g = new CascadedShadowGenerator(FINE ? have.dots : n > 1 ? 2048 : 1024, this.sun);
    g.numCascades = FINE ? have.cascades : Math.max(2, n);
    g.shadowMaxZ = far;
    g.lambda = 0.8;
    g.stabilizeCascades = true;
    g.bias = FINE ? 0.0025 : 0.012; g.normalBias = FINE ? 0.008 : 0.02; // near faces a generous one lets the sun into mouths and ears
    g.filteringQuality = n > 1 ? CascadedShadowGenerator.QUALITY_MEDIUM : CascadedShadowGenerator.QUALITY_LOW;
    g.usePercentageCloserFiltering = true;
    g.autoCalcDepthBounds = false;
    const { scene } = this, map = g.getShadowMap()!, keep: AbstractMesh[][] = Array.from({ length: g.numCascades }, () => []);
    map.getCustomRenderList = (layer, list) => {
      if (!list) return null;
      const out = keep[layer], space = g.getCascadeTransformMatrix(layer);
      out.length = 0;
      // The scene's own planes are the light's while shadows are drawn
      Frustum.GetPlanesToRef(scene.activeCamera!.getTransformationMatrix(), this.seen);
      for (const m of list) if (this.reaches(m, space)) out.push(m);
      return out;
    };
    this.shadows = g;
    this.apply();
  }

  private corner = new Vector3();
  private seen = Array.from({ length: 6 }, () => new Plane(0, 0, 0, 0));
  /** Can the shadow of this one fall on something the eye sees, and does it lie on this map? Two thirds of the work were shadows that nobody could see. */
  private reaches(m: AbstractMesh, space: Matrix | null): boolean {
    if (m.alwaysSelectAsActiveMesh) return true; // many in one mesh
    const box = m.getBoundingInfo().boundingBox, a = box.minimumWorld, b = box.maximumWorld, l = this.sun.direction, planes = this.seen;
    const long = (b.y + 0.5) / Math.max(0.1, -l.y); // so far a shadow goes before it lies on the ground
    for (let i = 0; i < planes.length; i++) {
      const { normal: n, d } = planes[i];
      const best = (n.x > 0 ? b.x : a.x) * n.x + (n.y > 0 ? b.y : a.y) * n.y + (n.z > 0 ? b.z : a.z) * n.z + d;
      if (best + Math.max(0, n.x * l.x + n.y * l.y + n.z * l.z) * long < 0) return false;
    }
    if (!space || space.m[15] === 0) return true;
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (let i = 0; i < 8; i++) {
      const c = Vector3.TransformCoordinatesFromFloatsToRef(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z, space, this.corner);
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y);
    }
    return x1 > -1.05 && x0 < 1.05 && y1 > -1.05 && y0 < 1.05;
  }

  cast(m: AbstractMesh, on: boolean): void {
    if (!this.shadows) return;
    if (on) this.shadows.addShadowCaster(m, false); else this.shadows.removeShadowCaster(m, false);
  }

  apply(): void {
    if (FINE) { // one hour only, that of the photographed sky
      const dir = new Vector3(-SUN[0], -SUN[1], -SUN[2]).normalize(), p = this.paint;
      this.sun.direction = dir; this.sun.diffuse = this.sun.specular = new Color3(1, 0.915, 0.79); this.sun.intensity = FINE_SUN; this.dome.intensity = 0;
      air.haze = [0.86, 0.94, 1.02]; air.sky = [0.9, 0.95, 1]; air.exposure = 1.0; air.night = 0; air.wet = 0;
      p.setVector4('uAir', new Vector4(air.exposure, 0, 0, 0)); p.setVector4('uHaze', new Vector4(...(air.haze as V), air.far));
      return;
    }
    const h = this.hour, day = ramp(5.6, 7.8, h) * (1 - ramp(17.2, 19.2, h)), red = Math.max(ramp(5.4, 6.4, h) * (1 - ramp(6.8, 8.6, h)), ramp(16, 17.8, h) * (1 - ramp(18.6, 19.4, h)));
    let l = blend(NIGHT, blend(NOON, GREY, this.grey), day);
    l = blend(l, blend(DUSK, GREY, this.grey * 0.6), red * 0.85);
    const a = ((h - 6) / 12) * Math.PI, high = Math.sin(a);
    const dir = high > 0.05 ? new Vector3(-Math.cos(a) * 0.9, -Math.max(0.22, high), 0.42) : new Vector3(0.4, -0.8, 0.3);
    this.sun.direction = dir.normalize();
    this.sun.diffuse = new Color3(...l.sun); this.sun.intensity = l.sunPower;
    this.dome.diffuse = new Color3(...l.dome); this.dome.intensity = l.domePower; this.dome.groundColor = new Color3(...l.earth);
    air.haze = l.low.map((v, i) => v * 0.93 + [0.02, 0.012, 0][i]); air.sky = l.top.map((v, i) => (v + l.low[i]) / 2); air.exposure = l.exposure; air.night = l.night; air.wet = this.grey;
    const p = this.paint;
    p.setVector4('uAir', new Vector4(air.exposure, air.night, air.time, air.wet)); p.setVector4('uHaze', new Vector4(air.haze[0], air.haze[1], air.haze[2], air.far));
    p.setVector3('top', new Vector3(...l.top)); p.setVector3('low', new Vector3(...l.low)); p.setFloat('cloud', Math.max(l.cloud, this.grey));
    p.setVector4('sun', new Vector4(-dir.x, -dir.y, -dir.z, (1 - this.grey) * (1 - l.night))); p.setVector3('sunC', new Vector3(...l.sun));
  }
}
