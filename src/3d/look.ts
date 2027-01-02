import * as THREE from 'three';

/**
 * `?look=old` shows the picture from before December 2026, to compare the two at the same place. Its people and its
 * hatchback are not stored for playing offline.
 */
const old = typeof location !== 'undefined' && new URLSearchParams(location.search).get('look') === 'old';
export const look = {
  /** Weak phones: the ground is worn too, but reckoned with a tenth of the work. */
  lean: false,
  /** The very weakest begin with a city in which everything without a picture of its own is one draw call. */
  plainest: false,
  /** Photographed skies and leaves, finer figures and hatchback, kerbs and bricks with relief. */
  hd: !old,
  /** Lower sun, haze, worn ground, dirt on houses, darker trees, wet reflections. */
  next: !old,
};

/**
 * For the plainest step: the surfaces of a car or a person are reckoned without shine, by a shader a fraction as long.
 * A weak chip takes long to make each of the others, although nothing of them would be seen there. The materials stay
 * the same objects, because paint, lamps and glass are changed while one drives.
 */
export function withoutShine(root: THREE.Object3D): void {
  root.traverse((o) => {
    const { material } = o as THREE.Mesh;
    for (const m of (Array.isArray(material) ? material : material ? [material] : []) as THREE.MeshStandardMaterial[]) {
      if (!m.isMeshStandardMaterial) continue;
      Object.assign(m, { type: 'MeshLambertMaterial', isMeshStandardMaterial: false, isMeshPhysicalMaterial: false, isMeshLambertMaterial: true });
      delete m.defines?.STANDARD;
      delete m.defines?.PHYSICAL;
      m.roughnessMap = m.metalnessMap = null;
      // Dents and the driver's view set the lacquer anew; the short shader knows none
      Object.defineProperty(m, 'clearcoat', { get: () => 0, set: () => {}, configurable: true });
      // What these add is worked out in the shine; without it they share the shader of all the others
      if (/^(paint_body|seam|trim|far_trim)$/.test(m.name)) {
        m.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
        m.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey;
      }
      m.needsUpdate = true;
    }
  });
}

/**
 * Takes some of the mirrored sky off a wall of glass; three.js itself has one strength for the whole scene.
 * Seen along the street such a wall would mirror nothing but bright sky and stand there white, without windows:
 * there it mirrors less, and panes and frames mirror differently.
 */
export function lessSky(material: THREE.MeshStandardMaterial, share: number): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( STANDARD )\n  radiance *= ${share.toFixed(2)} * mix( 0.3, 1.0, smoothstep( 0.02, 0.4, saturate( dot( geometryNormal, geometryViewDir ) ) ) ) * ( 0.45 + 1.5 * min( 0.6, luminance( diffuseColor.rgb ) ) );\n#endif`);
  };
  material.customProgramCacheKey = () => `less-sky-${share}`;
}

const NOISE = /* glsl */ `
varying vec2 vGround;
float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

const ASPHALT = /* glsl */ `
{
  float far = smoothstep(30.0, 90.0, vViewPosition.z);
  // Broad lighter and darker fields, worn by years of traffic
  float field = gNoise(vGround * 0.09) * 0.6 + gNoise(vGround * 0.31 + 7.0) * 0.4;
  diffuseColor.rgb *= 0.74 + 0.5 * field;
  // Mended places with a tarred edge
  vec2 cell = floor(vGround / 9.0);
  vec2 at = fract(vGround / 9.0) * 9.0;
  float pick = gHash(cell);
  if (pick > 0.8) {
    vec2 size = vec2(1.0 + 2.2 * gHash(cell + 3.0), 0.7 + 1.6 * gHash(cell + 5.0));
    vec2 off = abs(at - 4.5) - size;
    float edge = max(off.x, off.y);
    diffuseColor.rgb *= mix(1.0, edge < -0.05 ? 0.66 + 0.1 * pick : 0.42, step(edge, 0.0) * (1.0 - far * 0.6));
  }
  // Cracks filled with tar, and drops of oil
  float crack = abs(gNoise(vGround * 0.55 + 31.0) - 0.5) + 0.25 * abs(gNoise(vGround * 2.3) - 0.5);
  diffuseColor.rgb *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.016, crack - 0.012)) * step(0.5, gNoise(vGround * 0.05 + 3.0)) * (1.0 - far);
  diffuseColor.rgb *= 1.0 - 0.32 * smoothstep(0.7, 0.82, gNoise(vGround * 0.8 + 11.0)) * (1.0 - far);
}`;

const PAVING = /* glsl */ `
{
  float near = 1.0 - smoothstep(14.0, 34.0, vViewPosition.z);
  float field = gNoise(vGround * 0.16) * 0.55 + gNoise(vGround * 0.7 + 5.0) * 0.45;
  diffuseColor.rgb *= mix(vec3(0.68, 0.67, 0.66), vec3(1.02, 1.0, 0.96), field);
  // Single slabs that were laid later
  diffuseColor.rgb *= 0.92 + 0.16 * gHash(floor(vGround / 0.9));
  // Trodden gum and stains
  vec2 c = floor(vGround * 2.2);
  vec2 d = fract(vGround * 2.2) - 0.3 - 0.4 * vec2(gHash(c), gHash(c + 9.0));
  diffuseColor.rgb *= 1.0 - 0.38 * near * step(0.72, gHash(c + 4.0)) * (1.0 - smoothstep(0.05, 0.085, length(d)));
  diffuseColor.rgb *= 1.0 - 0.25 * smoothstep(0.66, 0.85, gNoise(vGround * 0.45 + 17.0));
}`;

const ASPHALT_LEAN = /* glsl */ `
{
  diffuseColor.rgb *= 0.78 + 0.42 * gNoise(vGround * 0.13);
  vec2 cell = floor(vGround / 9.0);
  float pick = gHash(cell);
  vec2 off = abs(fract(vGround / 9.0) * 9.0 - 4.5) - vec2(1.0 + 10.0 * (pick - 0.8), 1.4);
  diffuseColor.rgb *= pick > 0.8 && max(off.x, off.y) < 0.0 ? 0.72 : 1.0;
}`;

const PAVING_LEAN = /* glsl */ `
diffuseColor.rgb *= mix(vec3(0.72, 0.71, 0.7), vec3(1.02, 1.0, 0.96), gNoise(vGround * 0.22));
`;

/** Wear on streets and pavements, worked out from the place alone. */
export function wearGround(material: THREE.MeshStandardMaterial, kind: 'asphalt' | 'paving'): void {
  if (!look.next) return;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>\n${kind === 'asphalt' ? (look.lean ? ASPHALT_LEAN : ASPHALT) : look.lean ? PAVING_LEAN : PAVING}`);
    // Tar stays grey in the evening; orange sun and violet shade together made it plum. What it mirrors keeps its colour
    if (kind === 'asphalt' && !look.lean) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += 0.55 * (vec3(dot(totalDiffuse, vec3(0.2126, 0.7152, 0.0722))) - totalDiffuse);\n#include <opaque_fragment>');
  };
  const { lean } = look;
  material.customProgramCacheKey = () => `worn-${kind}-${lean}`;
}

/** `wear` of a line that lies across the road, so that tyres go over its short side. */
export const ACROSS = 1.125;

/**
 * Paint on a road that tyres have worn: a grey film, scratches and cracks along the way they roll, and thin places through
 * which the asphalt shows, most where the wheels go. `MeshBuffer.strip` tells how much, and measures the paint in metres.
 */
export function wearPaint(material: THREE.MeshStandardMaterial): void {
  if (!look.next || look.lean) return;
  // The road itself shows through, so nothing has a hard edge
  material.transparent = true;
  material.depthWrite = false;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;\nvarying vec2 vPaint;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;\nvPaint = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vPaint;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
{
  float code = floor(vPaint.x * 0.5 + 0.002);
  vec2 p = vec2(vPaint.x - code * 2.0, vPaint.y);
  float wheels = min(code / 8.0, 1.0);
  if (code > 8.5) { p = p.yx; wheels = 0.5; }
  float close = 1.0 - smoothstep(12.0, 45.0, vViewPosition.z);
  // Long fields, and scratches a few centimetres wide and half a metre long
  float field = gNoise(p * vec2(2.4, 0.55) + 3.0);
  float fine = mix(0.5, gNoise(p * vec2(30.0, 2.2)) * 0.6 + gNoise(p * vec2(75.0, 9.0)) * 0.4, close);
  float gone = smoothstep(0.5, 0.95, field * 0.62 + fine * 0.38 + 0.2 * wheels) * (0.3 + 0.5 * wheels);
  // Cracks run with the road and wander a little
  float crack = abs(gNoise(p * vec2(4.0, 0.45) + 41.0) - 0.5);
  gone = max(gone, 0.7 * close * (1.0 - smoothstep(0.006, 0.03, crack)) * smoothstep(0.35, 0.6, gNoise(vGround * 0.4 + 9.0)));
  diffuseColor.a *= 1.0 - gone;
  diffuseColor.rgb *= 0.93 - 0.16 * wheels * field - 0.08 * fine;
}`);
  };
  material.customProgramCacheKey = () => 'worn-paint';
}

/** Kerbs painted black and white in turn, a metre each, with the paint chipped and dusty: as along the main streets of Cairo. */
export function stripedKerb(material: THREE.MeshStandardMaterial): void {
  if (!look.next || look.lean) return;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;\nvarying vec3 vKerbOut;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;\nvKerbOut = vec3(normal.xz, (modelMatrix * vec4(transformed, 1.0)).y);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vKerbOut;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
{
  float faces = length(vKerbOut.xy);
  // Small boxes on the roofs wear the same stone
  if (faces > 0.04 && vKerbOut.z < 0.4) {
    float along = dot(vGround, vec2(vKerbOut.y, -vKerbOut.x) / faces);
    float wide = max(fwidth(along), 0.004);
    float at = abs(fract(along * 0.5) - 0.5) * 2.0;
    float white = smoothstep(0.5 - wide, 0.5 + wide, at);
    vec3 paint = mix(vec3(0.035, 0.035, 0.04), vec3(0.66, 0.63, 0.56), white);
    float chipped = smoothstep(0.6, 0.8, gNoise(vGround * 3.1) * 0.6 + gNoise(vGround * 13.0) * 0.4);
    // Far away the two run together into one grey, or they would flicker
    diffuseColor.rgb = mix(mix(paint, vec3(0.33), smoothstep(0.35, 1.1, wide)), diffuseColor.rgb, chipped * 0.8) * (0.82 + 0.3 * gNoise(vGround * 0.6));
  }
}`);
  };
  material.customProgramCacheKey = () => 'striped-kerb';
}

/** Bright leaves in full sun would come out white: they roll off as on film and keep their green. */
export function softLight(material: THREE.MeshStandardMaterial, from: number): void {
  if (!look.next || look.lean) return;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `// Flat cards of leaves would flash cream where the low sun glances off them; real leaves lie every way
outgoingLight -= totalSpecular * 0.85;
float most = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
float over = max(most - ${from.toFixed(2)}, 0.0);
outgoingLight *= (min(most, ${from.toFixed(2)}) + over / (1.0 + over * 3.0)) / max(most, 0.001);
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `soft-${from}`;
}

/** Soft clouds over the whole sky, worked out once. `size` is the width of the picture. */
export function cloudDome(size: number): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
  const [w, h] = [size, size / 4];
  const grid = (n: number, seed: number) => {
    let s = seed;
    return Float32Array.from({ length: n * n }, () => (s = (s * 16807) % 2147483647) / 2147483647);
  };
  const N = 64;
  const layers = [grid(N, 11), grid(N, 47)];
  const at = (g: Float32Array, x: number, y: number) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - x0, y - y0].map((f) => f * f * (3 - 2 * f));
    const v = (i: number, j: number) => g[((j % N) + N) % N * N + (((i % N) + N) % N)];
    return (v(x0, y0) * (1 - fx) + v(x0 + 1, y0) * fx) * (1 - fy) + (v(x0, y0 + 1) * (1 - fx) + v(x0 + 1, y0 + 1) * fx) * fy;
  };
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    // Row by height over the horizon; far clouds lie flat and close together
    const up = 1 - j / h;
    const flat = 1 / (0.14 + up * 0.9);
    for (let i = 0; i < w; i++) {
      const a = (i / w) * Math.PI * 2;
      const [x, y] = [Math.cos(a) * flat * 3.2, Math.sin(a) * flat * 3.2];
      let n = 0;
      let amp = 0.5;
      for (let o = 0, f = 1; o < 5; o++, f *= 2.03, amp *= 0.52) n += amp * at(layers[o % 2], x * f + 40 + o * 9, y * f + 40);
      // Soft at the edges: a hard line between cloud and sky looks like a stroke of paint
      const c0 = Math.min(1, Math.max(0, (n - 0.44) * 3));
      const cover = c0 * c0 * (3 - 2 * c0);
      const thick = Math.min(1, Math.max(0, (n - 0.58) * 4.5));
      const k = (j * w + i) * 4;
      const light = 255 - thick * 62;
      img.data[k] = light;
      img.data[k + 1] = light + 2;
      img.data[k + 2] = light + 6;
      img.data[k + 3] = 255 * cover * Math.min(1, up * 6) * 0.85;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(880, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
  dome.frustumCulled = false;
  dome.renderOrder = 10;
  return dome;
}

/** Long glints of lamps on a wet street: each lies where the street would mirror its lamp. */
const LAMP = new THREE.Color(0xffd9a0);
const _glow = new THREE.Color();

export class WetGlints {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private from: unknown = null;
  private lookedAt = new THREE.Vector3();
  private around: readonly { at: THREE.Vector3; color: THREE.Color }[] = [];

  constructor(private count = 64) {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(32, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 32; x++) {
      const [u, v] = [(x - 15.5) / 15.5, (y - 63.5) / 63.5];
      // Broken up by the grain of the tarmac
      const grain = 0.9 + 0.1 * Math.sin(y * 1.9 + Math.sin(x * 0.9 + y * 0.35) * 2.2);
      const a = Math.max(0, 1 - Math.abs(u)) ** 2.2 * Math.max(0, 1 - Math.abs(v)) ** 1.3 * grain;
      img.data.set([255, 255, 255, a * 255], (y * 32 + x) * 4);
    }
    ctx.putImageData(img, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
      count
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  update(eye: THREE.Vector3, lamps: readonly THREE.Vector3[], signs: readonly { at: THREE.Vector3; color: THREE.Color }[], strength: number): void {
    this.mesh.visible = strength > 0.02 && eye.y > 0.3;
    if (!this.mesh.visible) return;
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * strength;
    const away = (l: THREE.Vector3) => Math.hypot(l.x - eye.x, l.z - eye.z);
    // A city has thousands of lit signs and shops; which of them are near changes only slowly
    if (this.from !== signs || this.lookedAt.distanceToSquared(eye) > 100) {
      this.from = signs;
      this.lookedAt.copy(eye);
      this.around = signs.filter((s) => away(s.at) < 72);
    }
    const near = lamps.map((l) => ({ l, d: away(l), color: LAMP })).filter((q) => q.d < 95).sort((a, b) => a.d - b.d).slice(0, 26)
      .concat(this.around.map((s) => ({ l: s.at, d: away(s.at), color: s.color })).filter((q) => q.d < 60).sort((a, b) => a.d - b.d).slice(0, this.count - 26));
    this.mesh.count = near.length;
    near.forEach(({ l, d, color }, i) => {
      const k = eye.y / (eye.y + l.y);
      const long = 1.6 + d * k * 0.55 + d * 0.09;
      // A board is a broad patch of colour, a lamp a narrow streak
      const wide = color === LAMP ? 0.42 + d * 0.012 : 1.5 + d * 0.03;
      this.mesh.setColorAt(i, color === LAMP ? color : _glow.copy(color).multiplyScalar(1.7 / Math.max(0.3, color.r + color.g * 1.4 + color.b * 0.6)));
      const [sx, sz] = [(l.x - eye.x) / d, (l.z - eye.z) / d];
      this.m.set(sz * wide, 0, sx * long, eye.x + (l.x - eye.x) * k, 0, 1, 0, color === LAMP ? 0.055 : 0.16, -sx * wide, 0, sz * long, eye.z + (l.z - eye.z) * k, 0, 0, 0, 1);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    (this.mesh.material as THREE.MeshBasicMaterial).map?.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
