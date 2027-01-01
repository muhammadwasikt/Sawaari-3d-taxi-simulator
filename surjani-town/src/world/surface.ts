import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { FILM_FINE, FINE, DEVELOP, OPEN, SHADE, sky } from './fine.ts';
import { L, PICTURES } from './layers.ts';
import type { SectorPack } from './pack.ts';

/** Air and light shared by all surfaces; src/world/sky.ts writes it. Colours are linear. */
export const air = { /** 0 when the street has no current */ power: 1,
  haze: [0.8, 0.79, 0.77], far: 400, sky: [0.75, 0.78, 0.82], exposure: 1, night: 0, time: 0, wet: 0,
};

/** Shared by every surface and the sky, so that all meet the same air and the same film */
export const FILM = FINE ? FILM_FINE : `
vec3 film(vec3 c) { c *= uAir.x; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); return mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.14) * vec3(1.015, 0.998, 0.985); }
vec3 through(vec3 c, float d) { float h = 1.0 - exp(-pow(d / uHaze.w, 2.7) * 3.4); return mix(c, uHaze.rgb, h); }`;

/** Dots in a row of bones: 21 bones of three */
const WIDE = 63;

export type Skin = StandardMaterial | PBRMaterial;
const bare = (name: string, scene: Scene): Skin => {
  if (!FINE) { const m = new StandardMaterial(name, scene); m.specularColor = Color3.Black(); return m; }
  const m = new PBRMaterial(name, scene);
  m.metallic = 0; m.roughness = 1;
  return m;
};

type Role = 'town' | 'leaves' | 'ground' | 'people' | 'cars';
const SAMPLES = `
#ifndef S_PEOPLE
uniform highp sampler2DArray sColour;
vec3 pic(vec2 uv, float l) { vec3 c = texture(sColour, vec3(uv, l)).rgb; return c * c; }
#endif`;

class Surface extends MaterialPluginBase {
  constructor(material: Skin, private role: Role, private bumps: boolean, private maps: { colour: BaseTexture; slope: BaseTexture | null; leaves?: BaseTexture; ground?: BaseTexture; moves?: BaseTexture }, private pack?: SectorPack) {
    super(material, 'Surface', 200, { SURFACE: true, S_BUMP: false, S_LEAVES: false, S_GROUND: false, S_PEOPLE: false, S_CARS: false, S_FINE: false }, true, false);
    this._enable(true);
  }
  override getClassName(): string { return 'Surface'; }
  override prepareDefinesBeforeAttributes(d: MaterialDefines): void {
    const defines = d as MaterialDefines & Record<string, boolean>;
    d._needUVs = true; defines.S_FINE = FINE;
    defines.S_BUMP = this.bumps; defines.S_LEAVES = this.role === 'leaves'; defines.S_GROUND = this.role === 'ground'; defines.S_PEOPLE = this.role === 'people'; defines.S_CARS = this.role === 'cars';
  }
  override getSamplers(s: string[]): void { if (FINE) s.push('sOpen'); s.push(...(this.role === 'people' ? ['sLeaves', 'sMoves'] : ['sColour', 'sSlope', 'sLeaves', 'sGround'])); }
  override getAttributes(a: string[]): void { if (this.role === 'people') a.push('pBone', 'pWeight', 'pMove', 'pDye'); if (this.role === 'cars') a.push('cDye'); }
  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; vertex: string; fragment: string } {
    const v = 'uniform vec4 uAir; uniform vec4 uHaze; uniform vec4 uSky; uniform vec4 uBox; uniform vec4 uOpen;';
    return { ubo: ['uAir', 'uHaze', 'uSky', 'uBox', 'uOpen'].map((name) => ({ name, size: 4, type: 'vec4' })), vertex: v, fragment: v };
  }
  override isReadyForSubMesh(): boolean { return this.maps.colour.isReady() && (!this.maps.moves || this.maps.moves.isReady()) && (!this.maps.leaves || this.maps.leaves.isReady()) && (!this.maps.ground || this.maps.ground.isReady()); }
  override bindForSubMesh(u: UniformBuffer, _s: Scene, _e: AbstractEngine, _m: SubMesh): void {
    u.updateFloat4('uAir', air.exposure, air.night, air.time, air.wet);
    u.updateFloat4('uHaze', air.haze[0], air.haze[1], air.haze[2], air.far);
    u.updateFloat4('uSky', air.sky[0], air.sky[1], air.sky[2], 1 - air.power);
    if (this.pack) { const [x0, z0, x1, z1] = this.pack.bounds; u.updateFloat4('uBox', x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)); }
    if (FINE && sky.open) { u.updateFloat4('uOpen', ...sky.box, 0); u.setTexture('sOpen', sky.open); }
    if (this.role !== 'people') u.setTexture('sColour', this.maps.colour);
    if (this.maps.slope) u.setTexture('sSlope', this.maps.slope);
    if (this.maps.leaves) u.setTexture('sLeaves', this.maps.leaves);
    if (this.maps.moves) u.setTexture('sMoves', this.maps.moves);
    if (this.maps.ground) u.setTexture('sGround', this.maps.ground);
  }

  override getCustomCode(type: string): Record<string, string> | null {
    if (type === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: `varying vec2 sUV; varying vec4 sTint;
#ifdef S_CARS
attribute vec4 cDye;
#endif
#ifdef S_PEOPLE
attribute vec4 pBone; attribute vec4 pWeight; attribute vec4 pMove; attribute vec4 pDye; uniform highp sampler2D sMoves;
mat4 boneAt(float row, float b) { ivec2 q = ivec2(int(mod(row, 2.0)) * WIDE + int(b) * 3, int(row) / 2);
  return transpose(mat4(texelFetch(sMoves, q, 0), texelFetch(sMoves, q + ivec2(1, 0), 0), texelFetch(sMoves, q + ivec2(2, 0), 0), vec4(0.0, 0.0, 0.0, 1.0))); }
mat4 poseAt(float row) { mat4 m = boneAt(row, pBone.x) * pWeight.x; if (pWeight.y > 0.0) m += boneAt(row, pBone.y) * pWeight.y;
  if (pWeight.z > 0.0) m += boneAt(row, pBone.z) * pWeight.z; if (pWeight.w > 0.0) m += boneAt(row, pBone.w) * pWeight.w; return m; }
#endif`.replaceAll('WIDE', String(WIDE)),
      CUSTOM_VERTEX_MAIN_BEGIN: `
#ifdef UV1
sUV = uv;
#endif
#ifdef VERTEXCOLOR
sTint = color;
#else
sTint = vec4(1.0);
#endif
#ifdef S_CARS
if (sTint.a * 255.0 > 24.5) sTint.rgb *= cDye.rgb;
#endif
#ifdef S_PEOPLE
{ float slot = floor(color.a * 255.0 + 0.5); vec3 dye = pDye.rgb;
  if (slot > 1.5) dye = pDye.a >= 0.0 ? mix(dye, vec3(0.94, 0.92, 0.88), pDye.a) : dye * (1.0 + pDye.a);
  if (slot < 0.5) dye = vec3(pMove.w);
  sTint = vec4(color.rgb * 1.265 * dye, 1.0); }
#endif`,
      CUSTOM_VERTEX_UPDATE_POSITION: `
#ifdef S_PEOPLE
mat4 pose = poseAt(pMove.x); if (pMove.z > 0.0) pose = pose * (1.0 - pMove.z) + poseAt(pMove.y) * pMove.z;
positionUpdated = (pose * vec4(position * 0.001, 1.0)).xyz;
#endif
#ifdef S_LEAVES
{ float w = uAir.z * 1.3 + position.x * 0.35 + position.z * 0.21;
  positionUpdated.xz += vec2(sin(w), cos(w * 0.8)) * 0.035 * clamp(position.y * 0.35, 0.0, 1.6); }
#endif`,
      CUSTOM_VERTEX_UPDATE_NORMAL: `
#ifdef S_PEOPLE
normalUpdated = mat3(pose) * normal;
#endif`,
    };
    const definitions = `
varying vec2 sUV; varying vec4 sTint;
${SAMPLES}${FILM}
#ifdef S_BUMP
uniform highp sampler2DArray sSlope;
#endif
#if defined(S_LEAVES) || defined(S_PEOPLE)
uniform sampler2D sLeaves;
#endif
#ifdef S_GROUND
uniform sampler2D sGround;
#endif
float shine; float glow; float paved; float warm; vec3 dustC;`, picture = `
shine = 0.0; paved = 0.0; glow = 0.0; warm = 0.0; dustC = vec3(0.43, 0.33, 0.232);
#ifdef S_LEAVES
{ vec4 t = texture2D(sLeaves, sUV); if (t.a < 0.5 || distance(vEyePosition.xyz, vPositionW) < 2.2) discard; // no leaves in the eye
  baseColor.rgb = t.rgb * t.rgb * sTint.rgb * sTint.rgb;
  baseColor.rgb = mix(baseColor.rgb, dustC, 0.16); normalW = normalize(normalW + vec3(0.0, 0.35, 0.0)); }
#elif defined(S_PEOPLE)
{ vec4 t = texture2D(sLeaves, sUV); if (t.a < 0.3) discard; baseColor.rgb = t.rgb * t.rgb * sTint.rgb * sTint.rgb; }
#elif defined(S_GROUND)
{ vec2 p = vPositionW.xz; vec4 g4 = texture2D(sGround, (p - uBox.xy) * uBox.zw); vec3 d = (g4.rgb * 255.0 - 128.0) / 20.0; float laid = smoothstep(0.35, 0.65, (1.0 - g4.a) * 2.0) * smoothstep(-0.15, 0.25, d.r + 0.35);
  vec3 big = texture(sColour, vec3(p / 47.0, ${L.CLOUDS}.0)).rgb, fine = texture(sColour, vec3(p / 9.0, ${L.CLOUDS}.0)).rgb;
  vec2 o = mat2(0.8, 0.6, -0.6, 0.8) * p; vec3 soft = textureLod(sColour, vec3(p / 9.0, ${L.CLOUDS}.0), 5.0).rgb * 0.4 + textureLod(sColour, vec3(o / 31.0, ${L.CLOUDS}.0), 2.5).gbr * 0.6; // two sizes, turned against each other, so that no pattern comes back; // without its hard edges, which look like camouflage on a road
  // Asphalt shows where wheels keep it clean: in the middle of wide roads. Sand creeps in from the edges
  float road = d.r + (soft.b * 0.75 + fine.b * 0.25 - 0.5) * 1.5 + (big.r - 0.5) * 2.2;
  float bare = smoothstep(0.5, 2.0, road) * (0.55 + 0.45 * smoothstep(0.3, 0.6, soft.b)), firm = smoothstep(-0.6, 0.6, road);
  vec3 dirt = pic(p / 2.5, ${L.SAND}.0), dust = pic(p / 2.5 + 0.37, ${L.DUST}.0);
  float waste = smoothstep(0.66, 0.84, fine.r * 0.62 + big.b * 0.38 + 0.10 * smoothstep(-0.3, -2.5, d.r) + 0.12 * smoothstep(-2.5, -0.5, d.b));
  vec3 c = mix(mix(dirt, pic(p / 3.0, ${L.LITTER}.0), waste), dust, firm);
  { vec3 tar = pic(p / 4.0, ${L.ASPHALT}.0), grain = pic(p / 1.7, ${L.SAND}.0); // the picture's own sand flecks would look like camouflage: only a breath of them
    tar = mix(vec3(0.125, 0.115, 0.104), tar, 0.06) * (0.72 + 0.8 * grain.g) * (0.82 + 0.4 * big.g); c = mix(c, mix(tar, dirt * 0.8, 0.14 + 0.45 * smoothstep(0.4, 0.7, soft.r)), min(1.0, bare * 1.25)); }
  { float sandy = smoothstep(0.5, 0.78, fine.b * 0.5 + big.r * 0.5) * 0.75; 
#ifdef S_FINE
    vec3 stone = pic(p / 2.0, ${L.PAVER}.0); float joint = smoothstep(0.30, 0.12, dot(stone, vec3(0.33))); // sand lies in the joints and drifts over the stones
    stone *= 0.88 + 0.24 * textureLod(sColour, vec3(p / 23.0, ${L.CLOUDS}.0), 3.0).g; float drift = smoothstep(0.50, 0.72, fine.b * 0.45 + big.r * 0.4 + 0.22 * smoothstep(0.9, -0.3, d.r)); paved = laid * (1.0 - drift * 0.85);
    c = mix(c, mix(stone, dust, 0.10 + joint * 0.35), paved);
#else
    c = mix(c, pic(p / 1.2, ${L.PAVER}.0) * 1.05, laid * (1.0 - sandy));
#endif
  }
  c *= 0.84 + 0.3 * big.b;
  float green = smoothstep(0.05, 0.75, d.g + (fine.r - 0.5) * 0.9) * smoothstep(0.25, 0.5, big.r * 0.5 + fine.b * 0.5);
#ifdef S_FINE
  green *= 1.0 - paved;
#endif
  { vec3 turf = pic(p / 2.0, ${L.GRASS}.0); c = mix(c, mix(turf * vec3(1.12, 0.98, 0.9), dirt * 0.7, 0.25 + 0.4 * smoothstep(0.4, 0.75, fine.g)), green); }
  float pool = smoothstep(0.80, 0.86, big.r * 0.55 + fine.r * 0.45) * smoothstep(-1.5, 0.5, d.r) * uAir.w;
  c = mix(c, c * 0.42, smoothstep(0.70, 0.84, big.r * 0.55 + fine.r * 0.45) * uAir.w);
  shine = pool * 0.6;
  warm = uAir.y * (1.0 - uSky.w) * 0.5 * exp(min(d.b, 0.0) * 0.34) * (0.35 + big.g);
#ifdef S_FINE
  { float damp = smoothstep(-1.1, -0.1, d.b + (fine.g - 0.5) * 1.1) * smoothstep(0.40, 0.62, big.g * 0.5 + fine.r * 0.5); c *= 1.0 - 0.42 * damp; shine = max(shine, damp * 0.10); } // water that runs along the walls
#endif
  c *= 1.0 - 0.38 * smoothstep(-0.55, 0.1, d.b); // shade where walls meet the ground
#ifdef S_BUMP
  { float l = firm > 0.5 ? ${L.DUST}.0 : ${L.SAND}.0; vec2 n = texture(sSlope, vec3(p / 2.5, l)).rg * 2.0 - 1.0;
#ifdef S_FINE
    n = mix(n * 1.3, (texture(sSlope, vec3(p / 2.0, ${L.PAVER}.0)).rg * 2.0 - 1.0) * 1.6, paved);
#endif
    normalW = normalize(normalW + vec3(n.x, 0.0, n.y) * 0.7 * (1.0 - pool)); }
#endif
  baseColor.rgb = c; }
#else
{ float l = floor(sTint.a * 255.0 + 0.5), pl = l > 21.5 ? 0.0 : l, front = 0.0, own = 0.0, room = 0.0;
#ifndef S_CARS
  if (l == ${L.FRONT}.0) { front = 1.0; pl = 22.0; }
#endif
  vec4 t4 = texture(sColour, vec3(sUV, pl));
  if (front > 0.5) { own = 1.0 - smoothstep(0.78, 0.97, t4.a); room = smoothstep(0.72, 0.55, t4.a); }
  vec3 c = t4.rgb * t4.rgb * mix(sTint.rgb * sTint.rgb, vec3(1.0), own);
  vec3 a = abs(normalW); vec2 q = a.y > 0.6 ? vPositionW.xz : vec2(a.x > a.z ? vPositionW.z : vPositionW.x, vPositionW.y);
  #ifdef S_CARS
  q = sUV * 2.0; // dust travels with the car
#endif
  vec3 cl = texture(sColour, vec3(q / vec2(7.0, 9.0), ${L.CLOUDS}.0)).rgb;
#ifndef S_CARS
  if (l == ${L.BLOCK}.0) { // old plaster still clings to some of the blocks
    float patchy = smoothstep(0.56, 0.62, cl.r * 0.75 + cl.b * 0.25);
    c = mix(c, pic(sUV * 0.8, ${L.PLASTER}.0) * vec3(0.50, 0.44, 0.36), patchy * 0.9); }
#endif
  float bald = 0.0;
#if defined(S_FINE) && !defined(S_CARS)
  if (l == ${L.PLASTER}.0 || l == ${L.GROOVE}.0) { // paint has come off in places, most near the ground, and the cement shows
    vec3 c2 = texture(sColour, vec3(q.yx / 2.3, ${L.CLOUDS}.0)).rgb, c3 = texture(sColour, vec3(q / 0.71, ${L.CLOUDS}.0)).rgb;
    float m = c2.r * 0.5 + cl.b * 0.38 + c3.g * 0.16 + 0.15 * smoothstep(1.6, 0.2, vPositionW.y);
    bald = smoothstep(0.735, 0.745, m); float rim = smoothstep(0.705, 0.735, m) * (1.0 - bald);
    c = mix(c, pic(sUV, ${L.CEMENT}.0) * 0.92, bald) * (1.0 + 0.16 * rim);
    c *= 0.93 + 0.14 * c3.b; }
  if (l == ${L.METAL}.0 || l == ${L.SHUTTER}.0 || l == ${L.IRON}.0 || (front > 0.5 && sUV.y > 0.42)) { // sheet iron: rust from below and in scratches, dust on the lower half, paint bleached above
    vec3 c2 = texture(sColour, vec3(q / 0.9, ${L.CLOUDS}.0)).rgb, c3 = texture(sColour, vec3(q.yx / 0.33, ${L.CLOUDS}.0)).rgb; float low = smoothstep(1.7, 0.15, vPositionW.y);
    float rust = smoothstep(0.66, 0.73, c2.g * 0.6 + c3.r * 0.4 + 0.16 * low - 0.04);
    c = mix(c, vec3(0.45), 0.10 * c2.b * (1.0 - low)); c = mix(c, vec3(0.42, 0.33, 0.24), 0.30 * low * (0.4 + c2.r));
    c = mix(c, mix(vec3(0.10, 0.045, 0.022), vec3(0.24, 0.11, 0.05), c3.g), rust * 0.85); }
#endif
  float up = a.y > 0.6 ? 1.0 : 0.0, plain = (l == ${L.SIGNS}.0 || l == ${L.GOODS}.0 || (l > 21.5 && front < 0.5) || room > 0.5) ? 0.25 : 1.0;
  float foot = smoothstep(1.5, 0.0, vPositionW.y + cl.r * 1.1) * (1.0 - up);
  float run = smoothstep(0.42, 0.85, cl.g) * smoothstep(0.2, 0.7, cl.r) * (1.0 - up);
  c *= mix(1.0, 0.8 + 0.34 * cl.b, plain);
  c = mix(c, c * vec3(0.5, 0.46, 0.42), run * 0.8 * plain);
  c = mix(c, dustC * (0.55 + 0.45 * cl.b), foot * 0.72 * plain + 0.05);
  if (up > 0.5 && normalW.y > 0.0) c = mix(c, dustC, 0.32 * plain);
#ifdef S_BUMP
  { vec3 s = texture(sSlope, vec3(sUV, pl)).rgb; vec2 n = (s.rg * 2.0 - 1.0) * 1.15;
#ifdef S_FINE
    if (bald > 0.0) n = mix(n, texture(sSlope, vec3(sUV, ${L.CEMENT}.0)).rg * 4.0 - 2.0, bald);
    if (l < 6.5) n += (texture(sSlope, vec3(q / 0.55, ${L.CEMENT}.0)).rg * 2.0 - 1.0) * 0.5; // grain for the near eye
#endif
    vec3 t = a.y > 0.6 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-normalW.z, 0.0, normalW.x)), b = a.y > 0.6 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    if (l < 21.5 || front > 0.5) normalW = normalize(normalW + t * n.x + b * n.y); shine = (1.0 - s.b) * 0.12; }
#endif
  if (room > 0.0) shine = room * 0.4;
  if (l == ${L.GLASS}.0 || room > 0.5) { if (front < 0.5) shine = 0.55; vec3 id = floor(vPositionW / vec3(2.6, 3.15, 2.6)); float k = fract(sin(dot(id, vec3(12.98, 78.23, 37.7))) * 43758.5);
    glow = uAir.y * (1.0 - uSky.w) * step(0.42, k) * (0.35 + 0.5 * fract(k * 9.7)); }
  if (l == ${L.PAINT}.0 || (l > 24.5 && front < 0.5)) shine = 0.5;
  if (l == ${L.GLOW}.0) glow = uAir.y * 5.0 * (1.0 - uSky.w);
  if (l == ${L.GOODS}.0) c *= 1.0 + uAir.y * 22.0 * (1.0 - uSky.w);
  if (l == ${L.SIGNS}.0) c *= 1.0 + uAir.y * 5.0 * (1.0 - uSky.w);
#ifndef S_CARS
  // Bulbs over doors and shops: a warm breath on whatever stands low in the street
  warm = uAir.y * (1.0 - uSky.w) * 0.42 * smoothstep(4.6, 1.2, vPositionW.y) * (1.0 - up) * (0.5 + cl.b);
#endif
  baseColor.rgb = c; }
#endif`;
    if (FINE) return {
      CUSTOM_FRAGMENT_DEFINITIONS: definitions + 'float rough;' + OPEN,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `{ vec4 baseColor = vec4(1.0); rough = 0.93; ${picture}
  surfaceAlbedo = baseColor.rgb; rough = mix(rough, 0.07, clamp(shine * 1.9, 0.0, 1.0)); }`,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: 'metallicRoughness.g = rough;',
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: SHADE,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `finalColor.rgb += glow * vec3(1.0, 0.72, 0.38) + surfaceAlbedo.rgb * warm * vec3(1.0, 0.7, 0.4);
${DEVELOP}`,
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: definitions,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: picture,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
{ float d = length(vEyePosition.xyz - vPositionW);
  if (shine > 0.0) { vec3 r = reflect(-viewDirectionW, normalW); float f = 0.06 + 0.94 * pow(1.0 - max(dot(normalW, viewDirectionW), 0.0), 5.0);
    color.rgb += shine * f * mix(uSky.rgb * 0.35, uSky.rgb, smoothstep(-0.2, 0.35, r.y)) * 1.4; }
  color.rgb += glow * vec3(1.0, 0.72, 0.38) + baseColor.rgb * warm * vec3(1.0, 0.7, 0.4);
  color.rgb = film(through(color.rgb, d)); }`,
    };
  }
}

/** Gives a surface that comes ready made, as people from a file do, the light of the lane, the air and the film of the town */
class Air extends MaterialPluginBase {
  constructor(m: PBRMaterial, private kind: 'skin' | 'cloth') { super(m, 'Air', 210, { AIR: true }, true, false); this._enable(true); }
  override getClassName(): string { return 'Air'; }
  override getSamplers(s: string[]): void { s.push('sOpen'); }
  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
    return { ubo: ['uAir', 'uHaze', 'uOpen'].map((name) => ({ name, size: 4, type: 'vec4' })), fragment: 'uniform vec4 uAir; uniform vec4 uHaze; uniform vec4 uOpen;' };
  }
  override bindForSubMesh(u: UniformBuffer): void {
    u.updateFloat4('uAir', air.exposure, air.night, air.time, air.wet);
    u.updateFloat4('uHaze', air.haze[0], air.haze[1], air.haze[2], air.far);
    u.updateFloat4('uOpen', ...sky.box, 0);
    if (sky.open) u.setTexture('sOpen', sky.open);
  }
  override getCustomCode(type: string): Record<string, string> | null {
    return type === 'vertex' ? null : {
      CUSTOM_FRAGMENT_DEFINITIONS: FILM + OPEN,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: SHADE + (this.kind === 'skin' ? 'finalDiffuse.r *= 1.06;' : ''),
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: DEVELOP,
    };
  }
}
export const inAir = (m: PBRMaterial, kind: 'skin' | 'cloth'): void => { new Air(m, kind); };

/** People share the air and the film of the town, but have their own picture and their own table of movements. */
export function peopleSurface(scene: Scene, skin: BaseTexture, moves: BaseTexture, wide: number): Skin {
  if (wide !== WIDE) throw new Error('people.json does not fit surface.ts');
  const m = bare('people', scene);
  m.maxSimultaneousLights = 3;
  new Surface(m, 'people', false, { colour: skin, slope: null, leaves: skin, moves });
  return m;
}

/** Layers with a photographed picture for the fine sort, from tools/pack-fine.py */
const FINER: number[] = [L.CEMENT, L.PAVER];
async function pictures(suffix: string, size: number, onBytes: (n: number) => void): Promise<Uint8Array> {
  const all = new Uint8Array(size * size * 4 * PICTURES), canvas = new OffscreenCanvas(size, size), g = canvas.getContext('2d', { willReadFrequently: true })!;
  const blobs = await Promise.all(Array.from({ length: PICTURES }, async (_, i) => {
    const r = await fetch(`/textures/${FINE && FINER.includes(i) ? 'fine/' : ''}${i}${suffix}.webp`);
    if (!r.ok) throw new Error(`textures/${i}${suffix}: ${r.status}`);
    const b = await r.blob();
    onBytes(b.size);
    return b;
  }));
  for (let i = 0; i < PICTURES; i++) {
    const im = await createImageBitmap(blobs[i], { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    g.setTransform(1, 0, 0, -1, 0, size); // the first row of a texture is the lowest
    g.globalCompositeOperation = 'copy'; // see-through parts must not show the picture before
    g.drawImage(im, 0, 0, size, size);
    all.set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
    im.close();
  }
  return all;
}

export interface Surfaces { town: Skin; leaves: Skin; cars: Skin; glass: Skin; ground: (pack: SectorPack, picture: BaseTexture) => Skin; bytes: number; noise: BaseTexture }

export async function loadSurfaces(scene: Scene, size: number, bumps: boolean, onBytes: (n: number) => void): Promise<Surfaces> {
  const engine = scene.getEngine();
  const array = (data: Uint8Array, n: number) => {
    const t = new RawTexture2DArray(data, n, n, PICTURES, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = bumps ? Math.min(8, engine.getCaps().maxAnisotropy) : 2;
    return t;
  };
  const [colour, slope] = await Promise.all([pictures('', size, onBytes), bumps ? pictures('n', 512, onBytes) : null]);
  const maps = { colour: array(colour, size), slope: slope && array(slope, 512) };
  const make = (role: Role, more: { leaves?: BaseTexture; ground?: BaseTexture } = {}, pack?: SectorPack) => {
    const m = bare(role, scene);
    m.maxSimultaneousLights = 3;
    new Surface(m, role, bumps && role !== 'leaves' && role !== 'cars', { ...maps, ...more }, pack);
    return m;
  };
  const leafPicture = new Texture('/textures/leaves.webp', scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
  leafPicture.anisotropicFilteringLevel = 2;
  const glass = make('cars');
  glass.alpha = 0.42; glass.backFaceCulling = false; glass.disableDepthWrite = true;
  const leaves = make('leaves', { leaves: leafPicture });
  leaves.backFaceCulling = false;
  return { noise: maps.colour, town: make('town'), cars: make('cars'), glass, leaves, ground: (pack, ground) => make('ground', { ground }, pack), bytes: size * size * 4 * PICTURES * 1.33 + (slope ? 512 * 512 * 4 * PICTURES * 1.33 : 0) };
}
