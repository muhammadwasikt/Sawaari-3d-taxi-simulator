import * as THREE from 'three';
import { look } from './look';

/** Kinds of surface, as in scripts/city/shapes.py. */
const GLSL_KINDS = `
#define KIT_WALL 0
#define KIT_STONE 1
#define KIT_PAINT 2
#define KIT_WINDOW 3
#define KIT_SHOP 4
#define KIT_SIGN 5
#define KIT_LAMP 6
#define KIT_CLOTH 7
`;

const VERTEX_HEAD = `
varying vec3 vKitPos;
varying vec3 vKitDir;
varying vec3 vKitNormal;
varying vec2 vKitUv;
varying float vKitKind;
varying vec4 vKitInst;
varying float vKitWorldY;
`;

const FRAGMENT_HEAD = `
${GLSL_KINDS}
varying vec3 vKitPos;
varying vec3 vKitDir;
varying vec3 vKitNormal;
varying vec2 vKitUv;
varying float vKitKind;
varying vec4 vKitInst;
varying float vKitWorldY;
uniform sampler2D kitBrick;
uniform sampler2D kitPlaster;
uniform sampler2D kitSigns;
uniform sampler2D kitGoods;
uniform vec3 kitBrickMean;
uniform vec3 kitPlasterMean;
uniform vec3 kitCloth[8];
uniform float kitNight;

float kitHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** A room behind the glass: the line of sight is followed to a wall, the floor or the ceiling. */
vec3 kitRoom(vec3 p, vec3 d, vec3 size, float seed, bool shop, float trade) {
  d.z = min(d.z, -1e-3);
  vec3 far = vec3(d.x > 0.0 ? size.x : 0.0, d.y > 0.0 ? size.y : 0.0, -size.z);
  vec3 t = (far - p) / (d + vec3(equal(d, vec3(0.0))) * 1e-4);
  float s = min(t.x, min(t.y, t.z));
  vec3 q = p + d * s;
  float depth = clamp(-q.z / size.z, 0.0, 1.0);
  vec3 wall = mix(vec3(0.62, 0.55, 0.45), vec3(0.5, 0.56, 0.58), kitHash(vec2(seed, 3.0)));
  if (kitHash(vec2(seed, 5.0)) > 0.75) wall = vec3(0.55, 0.38, 0.3);
  vec3 c;
  if (s == t.y) c = d.y > 0.0 ? vec3(0.78, 0.76, 0.7) : vec3(0.27, 0.19, 0.13);
  else {
    c = wall;
#if KIT_LEVEL == 2
    if (shop) {
      // The goods go with the word over the door: books, flowers, folded cloth, jars and boxes
      bool books = trade == 3.0;
      bool cloth = trade >= 6.0;
      bool flowers = trade == 4.0;
      bool food = trade == 0.0 || trade == 5.0;
      vec2 size1 = books ? vec2(0.055, 0.4) : cloth ? vec2(0.42, 0.17) : flowers ? vec2(0.3, 0.6) : vec2(0.15, 0.36);
      vec2 shelf = floor(q.xy / size1);
      vec2 at = fract(q.xy / size1);
      float kind = kitHash(shelf + seed);
      vec3 dye = 0.45 + 0.3 * cos(6.283 * (kitHash(shelf + seed + 7.0) + vec3(0.0, 0.33, 0.67)));
      if (s == t.z && !food && q.y < 2.15 && q.y > 0.3) {
        c = vec3(0.3, 0.23, 0.17);
        if (flowers) {
          float r = length((at - vec2(0.5, 0.62)) * vec2(1.0, 1.4));
          float dots = kitHash(floor(q.xy * 26.0));
          c = r < 0.36 ? (dots > 0.55 ? dye * 1.3 : vec3(0.16, 0.33, 0.13)) : at.y < 0.34 && abs(at.x - 0.5) < 0.2 ? vec3(0.45, 0.42, 0.38) : wall * 0.8;
        } else if (books) {
          if (at.y > 0.08 && at.y < 0.62 + kind * 0.28) c = mix(dye, vec3(dot(dye, vec3(0.33))), 0.35) * (at.x < 0.12 ? 0.55 : 1.0);
        } else if (cloth) {
          if (at.x > 0.08 && at.x < 0.92 && at.y > 0.12) c = mix(dye, vec3(0.6, 0.57, 0.5), 0.5) * (at.y < 0.28 ? 0.7 : 1.0);
        } else {
          // Jars with lids, and cartons between them
          bool jar = kind > 0.45;
          float half1 = jar ? (at.y > 0.58 ? 0.16 : 0.32) : 0.44;
          if (abs(at.x - 0.5) < half1 && at.y > 0.08 && at.y < 0.5 + kind * 0.3) c = at.y > 0.24 && at.y < 0.42 ? vec3(0.72, 0.7, 0.64) : mix(dye, vec3(0.62), 0.45);
        }
      }
      if (s == t.z && food) {
        // A menu board over the counter
        if (abs(q.x - 2.0) < 1.2 && abs(q.y - 2.2) < 0.32) c = kitHash(floor(q.xy * vec2(9.0, 14.0))) > 0.6 ? vec3(0.66, 0.63, 0.55) : vec3(0.09, 0.1, 0.09);
        else if (q.y < 1.1) c = mix(vec3(0.33, 0.24, 0.16), vec3(0.6, 0.52, 0.4), step(1.02, q.y));
      }
      // A counter across the room
      if (s != t.z && q.y < 1.0 && q.z < -1.6) c = vec3(0.3, 0.22, 0.16);
    } else if (s == t.z) {
      // A picture or a cupboard on the back wall
      vec2 m = abs(q.xy - vec2(0.7 + 1.8 * kitHash(vec2(seed, 11.0)), 1.55));
      if (m.x < 0.42 && m.y < 0.3) c *= 0.4 + 0.5 * kitHash(vec2(seed, 13.0));
      if (q.y < 0.85 && kitHash(vec2(seed, 17.0)) > 0.4) c = vec3(0.2, 0.15, 0.12);
    }
#endif
  }
  // Light falls in through the window, and from the ceiling when it is on
  return c * mix(1.0, 0.3, depth);
}
`;

const VERTEX_BODY = `
#ifdef USE_BATCHING
  // three.js has the colours only once a part has been given one
  #ifdef USE_BATCHING_COLOR
  vKitInst = getBatchingColor(getIndirectIndex(gl_DrawID));
  #else
  vKitInst = vec4(1.0);
  #endif
  mat4 kitMatrix = modelMatrix * batchingMatrix;
#else
  vKitInst = vec4(1.0);
  mat4 kitMatrix = modelMatrix;
#endif
  vec3 kitScale = vec3(length(kitMatrix[0].xyz), length(kitMatrix[1].xyz), length(kitMatrix[2].xyz));
  vKitPos = position * kitScale;
  vKitWorldY = (kitMatrix * vec4(position, 1.0)).y;
  vec3 kitView = (kitMatrix * vec4(position, 1.0)).xyz - cameraPosition;
  kitScale = max(kitScale, vec3(1e-4));
  vKitDir = vec3(dot(kitMatrix[0].xyz, kitView) / kitScale.x, dot(kitMatrix[1].xyz, kitView) / kitScale.y, dot(kitMatrix[2].xyz, kitView) / kitScale.z);
  vKitNormal = normal;
  vKitUv = uv;
  vKitKind = floor(color.a * 255.0 / 8.0 + 0.001);
`;

/** Rain and soot: darker towards the street, with runs below ledges, and no two houses quite alike. */
const KIT_DIRT = `
    float kitGrey = dot(kitBase, vec3(0.3, 0.59, 0.11));
    kitBase = mix(vec3(kitGrey), kitBase, 0.82) * (0.86 + 0.24 * kitHash(vec2(kitSeed, 21.0)));
    float kitRun = kitHash(vec2(floor(vKitPos.x * 9.0), kitSeed)) * 0.6 + kitHash(vec2(floor(vKitPos.x * 23.0), kitSeed + 2.0)) * 0.4;
    kitBase *= 1.0 - 0.24 * smoothstep(0.45, 0.95, kitRun) * smoothstep(0.0, 1.4, vKitPos.y);
    kitBase *= mix(0.68, 1.0, smoothstep(0.0, 2.6, vKitWorldY));
`;

const FRAGMENT_BODY = `
  int kitKind = int(vKitKind + 0.5);
  float kitCode = floor(vKitInst.a + 0.5);
  bool kitIsBrick = mod(kitCode, 2.0) > 0.5;
  float kitCell = mod(floor(kitCode / 2.0), 8.0);
  float kitSeed = floor(kitCode / 16.0);
  float kitRough = 0.85;
  float kitMetal = 0.0;
  float kitRelief = 0.0;
  vec3 kitGlow = vec3(0.0);
  vec3 kitBase = vColor.rgb;
  // The photo lies on whichever way the surface faces
  vec3 kitN = abs(vKitNormal);
  vec2 kitFlat = kitN.z > 0.6 ? vKitPos.xy : kitN.x > kitN.y ? vKitPos.zy : vKitPos.xz;
  if (kitKind == KIT_WALL) {
    vec3 photo = kitIsBrick ? texture2D(kitBrick, kitFlat / 3.2).rgb / kitBrickMean : texture2D(kitPlaster, kitFlat / 3.2).rgb / kitPlasterMean;
    kitBase *= vKitInst.rgb * min(photo, vec3(1.7));
    kitRough = 0.9;
    ${look.hd ? 'kitRelief = dot(photo, vec3(0.33)) * (kitIsBrick ? 0.02 : 0.008);' : ''}
    ${look.next ? KIT_DIRT : ''}
  } else if (kitKind == KIT_STONE) {
#if KIT_LEVEL > 0
    kitBase *= mix(vec3(1.0), texture2D(kitPlaster, kitFlat / 1.7).rgb / kitPlasterMean, 1.4);
#endif
    kitRough = 0.82;
    ${look.next ? KIT_DIRT : ''}
  } else if (kitKind == KIT_PAINT) {
    kitRough = 0.5;
    kitMetal = 0.15;
  } else if (kitKind == KIT_CLOTH) {
    kitBase *= kitCloth[int(mod(kitSeed + kitCell, 8.0))];
    kitRough = 0.75;
  } else if (kitKind == KIT_LAMP) {
    kitGlow = kitBase * (0.25 + 2.4 * kitNight);
  } else if (kitKind == KIT_SIGN) {
    kitBase *= texture2D(kitSigns, vec2((kitCell + (8.0 + vKitUv.x * 240.0) / 256.0) / 8.0, 1.0 - (16.0 + (1.0 - vKitUv.y) * 52.0) / 512.0)).rgb;
    // A white board gives as much light as a coloured one, not three times as much
    // Boards give part of their colour themselves, so that a low red sun does not repaint them
    kitGlow = kitBase * (0.22 + 0.94 * kitNight) / (1.0 + 2.6 * kitNight * dot(kitBase, vec3(0.3, 0.59, 0.11)));
    kitBase *= 0.62;
    kitRough = 0.45;
  } else {
    bool shop = kitKind == KIT_SHOP;
    float room = kitSeed;
    // Without a room, or too far away to look into one: light that fades towards the floor
    vec3 inside = mix(vec3(0.2, 0.17, 0.14), vec3(0.5, 0.46, 0.38), vKitUv.y) * (0.75 + 0.5 * fract(room * 0.37));
#if KIT_LEVEL > 0
    float away = max(length(vKitDir), 1e-3);
    float reach = KIT_LEVEL == 2 ? 58.0 : 15.0;
    if (away < reach) inside = mix(kitRoom(vKitPos, vKitDir / away, shop ? vec3(4.0, 3.4, 4.2) : vec3(3.2, 3.0, 3.4), room, shop && kitSeed < 4095.5, kitCell), inside, smoothstep(reach * 0.75, reach, away));
#endif
    float on = shop ? 1.0 : step(kitHash(vec2(room, 1.0)), 0.42);
    float glow = shop ? 0.36 + 0.66 * kitNight : on * 1.15 * kitNight;
    float lit = shop ? 0.5 : 0.3;
    if (shop && kitSeed < 4095.5) {
      // The display right behind the pane, with the shop to be seen past it
      vec4 goods = texture2D(kitGoods, vec2((kitCell + clamp(vKitUv.x, 0.006, 0.994)) / 8.0, clamp(vKitUv.y * 4.0 / 3.0, 0.01, 0.99)));
      inside = mix(inside * vec3(0.8, 0.76, 0.7), goods.rgb * 0.92, goods.a);
      lit = mix(0.42, 0.72, goods.a);
    }
    if (!shop) {
      // Curtains and blinds hang right behind the pane
      float kind = kitHash(vec2(room, 2.0));
      vec3 fabric = mix(vec3(0.72, 0.69, 0.62), vec3(0.5, 0.52, 0.5), kitHash(vec2(room, 4.0)));
      float edge = min(vKitUv.x, 1.0 - vKitUv.x);
      bool hung = kind < 0.4 ? edge < 0.1 + 0.16 * kitHash(vec2(room, 6.0)) : kind < 0.75 ? vKitUv.y > 0.35 + 0.6 * kitHash(vec2(room, 8.0)) : false;
      if (hung) {
        float fold = kind < 0.4 ? 0.82 + 0.18 * sin(vKitPos.x * 62.0) : 0.86 + 0.14 * step(0.18, fract(vKitPos.y * 19.0));
        inside = fabric * fold * vec3(1.0, 0.9, 0.74);
        lit = 0.62;
        glow *= 0.6;
      }
    }
    kitBase = inside * lit * vColor.rgb;
    kitGlow = inside * vec3(1.0, 0.86, 0.64) * glow * 0.75;
    kitRough = 0.05;
    kitMetal = 0.0;
  }
  diffuseColor.rgb = kitBase;
`;

export interface KitMaterial extends THREE.MeshStandardMaterial {
  setNight(darkness: number): void;
  /** 0 plain panes, 1 simple rooms nearby, 2 furnished rooms. */
  setLevel(level: number): void;
}

/** Average colour of a picture, so that it can be shifted to any tone. */
function meanOf(tex: THREE.Texture): THREE.Vector3 {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(tex.image as CanvasImageSource, 0, 0, 16, 16);
  const data = ctx.getImageData(0, 0, 16, 16).data;
  const sum = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < data.length; i += 4) {
    c.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace);
    sum.add(new THREE.Vector3(c.r, c.g, c.b));
  }
  return sum.divideScalar(data.length / 4).clampScalar(0.02, 1);
}

/** One material for the whole kit: masonry, metal, cloth, signs, and glass with rooms behind it. */
export function createKitMaterial(photos: { brick: THREE.Texture; plaster: THREE.Texture }, signs: THREE.Texture, goods: THREE.Texture, cloth: string[]): KitMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }) as KitMaterial;
  const night = { value: 0 };
  const uniforms = {
    kitBrick: { value: photos.brick },
    kitPlaster: { value: photos.plaster },
    kitSigns: { value: signs },
    kitGoods: { value: goods },
    kitBrickMean: { value: meanOf(photos.brick) },
    kitPlasterMean: { value: meanOf(photos.plaster) },
    kitCloth: { value: Array.from({ length: 8 }, (_, i) => new THREE.Color(cloth[i % cloth.length])) },
    kitNight: night,
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <color_vertex>', 'vColor = vec4(color.rgb, 1.0);')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', FRAGMENT_BODY)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kitRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kitMetal;')
      // Panes reflect more of the sky than plaster does
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif (kitKind == KIT_WINDOW || kitKind == KIT_SHOP) { material.specularColor = vec3(kitKind == KIT_SHOP ? 0.1 : 0.2); material.specularColorBlended = material.specularColor; }')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += kitGlow;')
      // Mortar lies deeper than brick: the slope comes from the brightness of the photo
      .replace('#include <normal_fragment_maps>', look.hd ? `#include <normal_fragment_maps>
  {
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    float hx = clamp(dFdx(kitRelief), -0.006, 0.006), hy = clamp(dFdy(kitRelief), -0.006, 0.006);
    vec3 r1 = cross(py, normal), r2 = cross(normal, px);
    float det = dot(px, r1);
    vec3 slope = sign(det) * (hx * r1 + hy * r2);
    normal = normalize(abs(det) * normal - slope * (1.0 - smoothstep(12.0, 30.0, vViewPosition.z)));
  }` : '#include <normal_fragment_maps>');
  };
  material.userData.keep = true;
  material.defines = { ...material.defines, KIT_LEVEL: 2 };
  material.customProgramCacheKey = () => 'city-kit';
  material.setLevel = (level) => {
    if (material.defines!.KIT_LEVEL === level) return;
    material.defines!.KIT_LEVEL = level;
    material.needsUpdate = true;
  };
  material.setNight = (darkness) => {
    night.value = darkness;
  };
  return material;
}
