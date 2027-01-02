import * as THREE from 'three';
import { look } from '../look';
import palette from './trimPalette.json';
import { mirrorsStreet } from './streetMirror';

/** Weather and light shared by every vehicle; updating it costs nothing per car. */
const conditions = { uWet: { value: 0 } };

interface Swatch {
  color: number[];
  metal: number;
  rough: number;
  glow?: number[];
}

function paletteTexture(pick: (s: Swatch) => number[], srgb: boolean): THREE.DataTexture {
  const swatches = Object.values(palette) as Swatch[];
  const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const data = new Uint8Array(swatches.length * 4);
  swatches.forEach((s, i) => {
    pick(s).forEach((v, c) => (data[i * 4 + c] = Math.round((srgb ? encode(v) : v) * 255)));
    data[i * 4 + 3] = 255;
  });
  const texture = new THREE.DataTexture(data, swatches.length, 1);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

let sharedTrim: { near: THREE.MeshStandardMaterial; far: THREE.MeshStandardMaterial } | null = null;

/**
 * One material for all rubber, plastic, chrome and cabin parts of all cars. The
 * colour comes from a swatch in trimPalette.json, chosen by the model's UVs.
 */
export function trimMaterials(): { near: THREE.MeshStandardMaterial; far: THREE.MeshStandardMaterial } {
  if (!sharedTrim) {
    const map = paletteTexture((s) => s.color, true);
    const surface = paletteTexture((s) => [1, s.rough, s.metal], false);
    const near = new THREE.MeshStandardMaterial({ name: 'trim', map, roughnessMap: surface, metalnessMap: surface, roughness: 1, metalness: 1 });
    // Below a clear sky the small mirror picture is all blue in the shade; rims are grey metal, not blue
    near.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( STANDARD )\n  radiance = mix(vec3(dot(radiance, vec3(0.3, 0.59, 0.11))), radiance, 0.2);\n#endif'
      );
    };
    const far = near.clone();
    far.name = 'far_trim';
    // The simple shapes of a distant car have holes; one sees their inner side there and not the street
    far.side = THREE.DoubleSide;
    far.emissiveMap = paletteTexture((s) => s.glow ?? [0, 0, 0], true);
    far.emissive.set(0xffffff);
    sharedTrim = { near, far };
  }
  return sharedTrim;
}

/** Applies weather and time of day to all cars at once. */
export function setVehicleConditions(wet: boolean, lampsOn: boolean): void {
  conditions.uWet.value = wet ? 1 : 0;
  trimMaterials().far.emissiveIntensity = lampsOn ? 2.6 : 0.15;
}

/** Metal shows only what it mirrors; where nothing is mirrored rims and wing mirrors would be black. */
export function setPlainMetal(plain: boolean): void {
  const { near, far } = trimMaterials();
  near.metalness = far.metalness = plain ? 0.35 : 1;
}

export const PAINT_ROUGHNESS = 0.4;

/** Clear-coated paint with fine metal flake, road dirt low on the body and a wet film in rain. */
export function createPaint(color: THREE.ColorRepresentation, light: boolean): THREE.MeshPhysicalMaterial {
  const paint = new THREE.MeshPhysicalMaterial({
    name: 'paint_body',
    color,
    metalness: 0.22,
    roughness: PAINT_ROUGHNESS,
    clearcoat: light ? 0.6 : 1,
    clearcoatRoughness: 0.06,
  });
  paint.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, conditions);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaintLocal;\nvarying float vPaintHeight;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPaintLocal = position;\nvPaintHeight = abs((modelMatrix * vec4(position, 1.0)).y);'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWet;
varying vec3 vPaintLocal;
varying float vPaintHeight;
float paintHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float paintNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(paintHash(i), paintHash(i + vec3(1,0,0)), f.x), mix(paintHash(i + vec3(0,1,0)), paintHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(paintHash(i + vec3(0,0,1)), paintHash(i + vec3(1,0,1)), f.x), mix(paintHash(i + vec3(0,1,1)), paintHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float flakeFade = 1.0 - smoothstep(2.0, 9.0, vViewPosition.z);
diffuseColor.rgb *= 1.0 + (paintHash(floor(vPaintLocal * 420.0)) - 0.5) * ${look.hd ? '0.0' : '0.16'} * flakeFade;
float roadDirt = smoothstep(0.68, 0.16, vPaintHeight) * (0.35 + 0.65 * paintNoise(vPaintLocal * vec3(5.0, 9.0, 3.0))) * mix(${look.hd ? '0.2, 0.14' : '0.42, 0.22'}, uWet);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.1, 0.082), roadDirt);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.85, roadDirt);
roughnessFactor *= 1.0 - 0.35 * uWet;`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - roadDirt * 0.9 * (1.0 - uWet);
float beads = paintNoise(vPaintLocal * 95.0) * uWet;
material.clearcoatRoughness = clamp(material.clearcoatRoughness + smoothstep(0.62, 0.8, beads) * 0.22, 0.03, 1.0);
#endif`
      )
      // A street lamp overhead should glint on the paint, not flood the picture with bloom
      .replace('#include <opaque_fragment>', look.hd
        ? 'float most = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));\n// Bright paint rolls off like on film and keeps its colour\nfloat over = max(most - 0.55, 0.0);\noutgoingLight *= (min(most, 0.55) + over / (1.0 + over * 2.3)) / max(most, 0.001);\n#include <opaque_fragment>'
        : 'outgoingLight = min(outgoingLight, vec3(1.6));\n#include <opaque_fragment>');
  };
  paint.customProgramCacheKey = () => 'vehicle-paint';
  if (look.next) {
    // The street mirrors itself in the lacquer
    paint.metalness = 0.12;
    paint.roughness = 0.3;
    paint.envMapIntensity = 1;
  }
  if (look.hd) {
    paint.metalness = 0.05;
    paint.roughness = 0.42;
    paint.clearcoat = 1;
    paint.clearcoatRoughness = 0.04;
    if (!light) mirrorsStreet(paint, 'clearcoatRadiance');
  }
  return paint;
}

/**
 * The dark layer seen through the joints between panels. From a distance a joint is
 * thinner than a pixel and would break up into dots, so there it takes on the paint: the more,
 * the more of the car one pixel covers.
 */
export function createSeam(paint: THREE.Color): THREE.MeshStandardMaterial {
  const seam = new THREE.MeshStandardMaterial({ name: 'seam', roughness: 0.95 });
  // The same colour object as the paint, so a respray reaches it too
  seam.color = paint;
  seam.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.03 + 0.62 * smoothstep(0.0008, 0.0045, length(vec2(length(dFdx(vViewPosition.xy)), length(dFdy(vViewPosition.xy)))) * 0.7);');
  };
  seam.customProgramCacheKey = () => 'vehicle-seam';
  return seam;
}

/** Cloth of a hood: matt, with a weave one sees from close by, faded and dusty in patches. */
export function createCanvas(): THREE.MeshStandardMaterial {
  const cloth = new THREE.MeshStandardMaterial({ name: 'canopy', roughness: 1, metalness: 0 });
  cloth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCloth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCloth;').replace('#include <color_fragment>', `#include <color_fragment>
      vec3 thread = vCloth * 1250.0;
      float seen = 1.0 - smoothstep(0.9, 2.4, length(fwidth(thread)));
      float weave = sin(thread.y + thread.x * 0.5) * sin(thread.z + thread.x * 0.5);
      float worn = sin(vCloth.x * 5.1 + vCloth.z * 3.7) * sin(vCloth.y * 6.3 - vCloth.z * 4.9) + 0.5 * sin(vCloth.x * 13.0 + vCloth.y * 17.0 + vCloth.z * 11.0);
      diffuseColor.rgb *= 1.0 + 0.3 * weave * seen + 0.13 * worn;`);
  };
  cloth.customProgramCacheKey = () => 'vehicle-canvas';
  return cloth;
}

/** `inner` is the side towards the cabin, which hides nothing but still is seen as a pane. */
export function createGlass(inner = false): THREE.MeshPhysicalMaterial {
  const glass = new THREE.MeshPhysicalMaterial({
    name: inner ? 'glass_inner' : 'glass_tinted',
    color: 0x06090b,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: inner ? 0.2 : look.hd ? 0.42 : 0.5,
    envMapIntensity: inner ? 1 : 1.5,
    depthWrite: false,
  });
  if (look.hd && !inner) {
    // One looks through a pane from the front, and at it from the side
    glass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a = mix(diffuseColor.a, 0.94, pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 2.6));\n#include <opaque_fragment>');
    };
    glass.customProgramCacheKey = () => 'vehicle-glass';
    mirrorsStreet(glass, 'radiance');
  }
  return glass;
}

/** `red` is the cover of a tail lamp: dark red glass, lit from within. */
export function createLens(red = false): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    name: 'lens',
    color: red ? 0x4a0206 : 0xe8f0f6,
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    opacity: red ? 0.62 : 0.14,
    envMapIntensity: 1.4,
    depthWrite: false,
  });
}

let signTexture: THREE.CanvasTexture | null = null;

/** The lettering on the roof sign, the same for every taxi. */
export function taxiSignTexture(): THREE.CanvasTexture {
  if (signTexture) return signTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff4d2';
  ctx.fillRect(0, 0, 256, 72);
  ctx.fillStyle = '#16181c';
  ctx.font = '800 50px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAXI', 128, 39);
  signTexture = new THREE.CanvasTexture(canvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  signTexture.anisotropy = 4;
  return signTexture;
}
