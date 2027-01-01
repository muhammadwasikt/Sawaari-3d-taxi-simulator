import { Constants } from '@babylonjs/core/Engines/constants';
import { HDRCubeTexture } from '@babylonjs/core/Materials/Textures/hdrCubeTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { level, LEVELS } from '../core/settings.ts';
import type { House } from './house.ts';

/** The fine picture: light from a photographed sky, physically based surfaces, people from the originals. For now only in the sample (?sample). */
export const SAMPLE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sample');
/** Low keeps the light picture; only the people and the things of the lane are there */
export const FINE = SAMPLE && level() !== 'low';
/** What each level gets of the fine picture. cascades, dots of a shadow map, contact shade, figures in full detail, metres to which people cast */
const HAVE = { low: { cascades: 0, dots: 0, contact: 0, figures: 0 }, medium: { cascades: 2, dots: 2048, contact: 0, figures: 2 }, high: { cascades: 2, dots: 3072, contact: 9, figures: 3 }, ultra: { cascades: 3, dots: 4096, contact: 34, figures: 3 } };
if (FINE) LEVELS.high.detail = 8; // from there on gates and windows are pictures with relief
export const have = HAVE[SAMPLE ? level() : 'low'];

/** Towards the sun of the photographed sky */
export const SUN = [-0.12 * 0.789, 0.614, -0.993 * 0.789] as const;

/** Metres the map of the open sky covers, and its dots */
const SPAN = 180, DOTS = 360;
export const sky = { light: null as BaseTexture | null, seen: null as Texture | null, open: null as RawTexture | null, box: [0, 0, 1 / SPAN] as [number, number, number] };

export async function loadSky(scene: Scene): Promise<void> {
  await Promise.all([
    new Promise<void>((ok, no) => { sky.light = new HDRCubeTexture('/packs/sky/day.hdr', scene, 128, false, true, false, true, () => ok(), (m) => no(new Error(m))); }),
    new Promise<void>((ok, no) => { sky.seen = new Texture('/packs/sky/day.webp', scene, { noMipmap: true, invertY: false, samplingMode: Texture.BILINEAR_SAMPLINGMODE, onLoad: () => ok(), onError: (m) => no(new Error(m)) }); sky.seen.wrapV = Texture.CLAMP_ADDRESSMODE; }),
  ]);
  scene.environmentTexture = sky.light;
}

/** How much of the sky one sees from a place, at four heights: lanes between houses are darker at the bottom. Red 0.5 m, green 3, blue 6.2, alpha 10. */
export function mapSky(scene: Scene, houses: House[], x: number, z: number): void {
  const x0 = x - SPAN / 2, z0 = z - SPAN / 2, m = SPAN / DOTS, high = new Float32Array(DOTS * DOTS);
  for (const h of houses) {
    const { plot: p } = h, c = Math.cos(p.face), s = Math.sin(p.face), r = Math.hypot(p.w, p.d) / 2 + 1.5;
    if (Math.abs(p.x - x) > SPAN / 2 + r || Math.abs(p.z - z) > SPAN / 2 + r) continue;
    for (let j = Math.max(0, Math.floor((p.z - r - z0) / m)); j <= Math.min(DOTS - 1, (p.z + r - z0) / m); j++) for (let i = Math.max(0, Math.floor((p.x - r - x0) / m)); i <= Math.min(DOTS - 1, (p.x + r - x0) / m); i++) {
      const dx = x0 + (i + 0.5) * m - p.x, dz = z0 + (j + 0.5) * m - p.z, u = dx * c + dz * s, v = dz * c - dx * s;
      if (Math.abs(v) < p.w / 2 && u > -p.d / 2 && u < p.d / 2) high[j * DOTS + i] = Math.max(high[j * DOTS + i], h.height + 0.9);
    }
  }
  const out = new Uint8Array(DOTS * DOTS * 4), TURNS = 16, at = [0.5, 3, 6.2, 10], far = [1, 2, 3, 4.5, 6.5, 9, 12, 16, 22, 30, 42].map((d) => d / m);
  for (let j = 0; j < DOTS; j++) for (let i = 0; i < DOTS; i++) for (let k = 0; k < 4; k++) {
    let sum = 0;
    for (let t = 0; t < TURNS; t++) {
      const a = ((t + ((i * 7 + j * 3) % 4) / 4) / TURNS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      let steep = 0;
      for (const d of far) {
        const q = Math.round(i + ca * d), w = Math.round(j + sa * d);
        if (q < 0 || w < 0 || q >= DOTS || w >= DOTS) break;
        steep = Math.max(steep, (high[w * DOTS + q] - at[k]) / (d * m));
      }
      sum += 1 / (1 + steep * steep); // cosine-weighted part of the sky over this horizon
    }
    out[(j * DOTS + i) * 4 + k] = Math.round((sum / TURNS) * 255);
  }
  sky.open?.dispose();
  sky.open = new RawTexture(out, DOTS, DOTS, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  sky.open.wrapU = sky.open.wrapV = Texture.CLAMP_ADDRESSMODE;
  sky.box = [x0, z0, 1 / SPAN];
}

/** Film as it is used for photographs taken by a phone: bright colours lose their colour, shadows keep theirs. After AgX by Troy Sobotka, in Benjamin Wrensch's short form (MIT). */
export const FILM_FINE = `
vec3 film(vec3 c) { c *= uAir.x;
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, 1e-6)) + 12.47393) / 16.5, 0.0, 1.0); vec3 a = c * c, b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + 0.4298 * a + 0.1191 * c - 0.00232;
  c = pow(max(c, 0.0), vec3(1.34)) * 1.075; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = l + (c - l) * 1.16;
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0); }
vec3 through(vec3 c, float d) { return mix(c, uHaze.rgb, 1.0 - exp(-pow(d / 260.0, 1.7) - pow(d / uHaze.w, 2.7) * 3.4)); }`;

/** Last of all, light that is still linear goes through the air and onto the film */
export const DEVELOP = 'finalColor.rgb = film(through(finalColor.rgb, length(vEyePosition.xyz - vPositionW)));';

/** Sky light that reaches a place, for all surfaces of the fine picture */
export const OPEN = `
uniform sampler2D sOpen;
float openAt(vec3 p, vec3 n) { vec4 o = texture2D(sOpen, (p.xz + n.xz * 0.9 - uOpen.xy) * uOpen.z); float y = p.y;
  float v = y < 3.0 ? mix(o.r, o.g, clamp((y - 0.5) / 2.5, 0.0, 1.0)) : y < 6.2 ? mix(o.g, o.b, (y - 3.0) / 3.2) : mix(o.b, o.a, clamp((y - 6.2) / 3.8, 0.0, 1.0));
  return v; }`;
/** Before the parts of the light are added up: the sky only as far as one sees it, and the warm light that sunlit walls and sand throw into the shade */
export const SHADE = `
{ float o = openAt(vPositionW, normalW); vec3 back = surfaceAlbedo.rgb * vec3(0.36, 0.325, 0.275) * (1.0 - o) * (1.1 - 0.25 * normalW.y);
  finalIrradiance = finalIrradiance * o * 0.92 + back; finalRadianceScaled *= mix(0.25, 1.0, o); }`;
