import * as THREE from 'three';
import { look } from '../look';

/**
 * What a car mirrors in a street. The picture of the sky knows no houses, so lacquer showed nothing but sky and looked
 * like plastic. Here the ray that comes off the surface is followed to the two rows of houses beside the road: walls
 * with windows, lit shops below, sky above their roofs. It is worked out from the place alone, so the houses glide over
 * the bonnet as the taxi passes them, and nothing is drawn a second time.
 */
const uniforms = {
  /** Middle of what is mirrored, and how far the taxi has come along the street. */
  mirrorAt: { value: new THREE.Vector3() },
  mirrorAlong: { value: new THREE.Vector2(0, 1) },
  /** Light on the walls. */
  mirrorLight: { value: new THREE.Color(0.4, 0.4, 0.4) },
  mirrorRoad: { value: new THREE.Color(0.1, 0.1, 0.1) },
  /** How many windows burn, and how bright shops are. */
  mirrorNight: { value: 0 },
  /** 0 in the garage, where no street is near. */
  mirrorOn: { value: 1 },
  /** Boards above the shops, in the colours of the city's own signs but paler: lacquer takes the strength out of them. */
  mirrorSigns: { value: Array.from({ length: 6 }, () => new THREE.Color(0.4, 0.38, 0.34)) },
  mirrorTones: { value: Array.from({ length: 4 }, () => new THREE.Color(0.4, 0.36, 0.3)) },
};

const HEAD = /* glsl */ `
uniform vec3 mirrorAt;
uniform vec2 mirrorAlong;
uniform vec3 mirrorLight;
uniform vec3 mirrorRoad;
uniform float mirrorNight;
uniform float mirrorOn;
uniform vec3 mirrorTones[4];
uniform vec3 mirrorSigns[6];
float mirrorHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 mirrorStreet(vec3 at, vec3 way, vec3 sky) {
  if (mirrorOn < 0.5) return sky;
  vec2 across = vec2(mirrorAlong.y, -mirrorAlong.x);
  float side = dot(way.xz, across);
  float run = dot(way.xz, mirrorAlong);
  float s = side < 0.0 ? -1.0 : 1.0;
  vec2 from = at.xz - mirrorAt.xz;
  // The road, darker right below the car
  float down = way.y < -0.02 ? max(at.y, 0.05) / -way.y : 1e4;
  float t = (s * 10.5 - dot(from, across)) / (abs(side) < 0.02 ? s * 0.02 : side);
  if (down < t) return mirrorRoad * mix(0.35, 1.0, smoothstep(0.3, 2.5, down));
  float y = at.y + way.y * t;
  float z = mirrorAt.y + dot(from, mirrorAlong) + run * t;
  float house = floor(z / 14.0);
  float pick = mirrorHash(vec2(house, s * 7.0 + 11.0));
  float top = 10.0 + 17.0 * pick;
  // Roofs are soft: what is as smooth as lacquer still blurs over two metres
  float soft = 0.25 + t * 0.012;
  float wall = 1.0 - smoothstep(top - soft, top + soft, y);
  if (wall <= 0.0) return sky;
  vec3 c = mirrorTones[int(pick * 3.99)] * mirrorLight * (s > 0.0 ? 1.0 : 0.7);
  float far = smoothstep(26.0, 85.0, t);
  if (y > 4.3) {
    vec2 cell = vec2(z / 2.9, (y - 4.3) / 3.4);
    vec2 in1 = abs(fract(cell) - vec2(0.5, 0.55));
    float pane = (1.0 - smoothstep(0.2, 0.26, in1.x)) * (1.0 - smoothstep(0.26, 0.33, in1.y)) * (1.0 - far);
    float burns = step(0.62, mirrorHash(floor(cell) + s * 3.0)) * mirrorNight;
    c = mix(c, sky * 0.25 + vec3(1.0, 0.76, 0.46) * burns * 0.7, pane * 0.85);
  } else {
    // Shops: panes with a coloured board above
    float shop = floor(z / 4.0);
    float hue = mirrorHash(vec2(shop, s + 5.0));
    vec3 board = mirrorSigns[int(hue * 5.99)];
    // Seen at a flat angle, as over the bonnet, single shops run together into one band
    float merge = smoothstep(9.0, 30.0, t);
    board = mix(board, vec3(0.42, 0.39, 0.34), merge);
    float edge = mix(1.0 - smoothstep(0.40, 0.48, abs(fract(z / 4.0) - 0.5)), 0.85, merge);
    vec3 lit = mix(vec3(0.9, 0.74, 0.52) * (0.12 * dot(mirrorLight, vec3(1.0)) + mirrorNight * 0.6) * edge, board * (mirrorLight * 0.8 + mirrorNight * 0.5), smoothstep(3.2 - soft * 0.6, 3.2 + soft * 0.6, y));
    c = mix(lit, c * 0.7, far);
  }
  return mix(sky, c, wall * (1.0 - 0.55 * smoothstep(60.0, 170.0, t)));
}
`;

/** `which`: the layer that mirrors, the clear coat of a lacquer or the pane itself. */
export function mirrorsStreet(material: THREE.MeshPhysicalMaterial, which: 'clearcoatRadiance' | 'radiance'): void {
  if (!look.next || look.lean) return;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const [normal, guard] = which === 'radiance' ? ['geometryNormal', 'USE_ENVMAP'] : ['geometryClearcoatNormal', 'USE_CLEARCOAT'];
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( ${guard} )
  ${which} = ${which === 'clearcoatRadiance' ? '1.55' : '1.0'} * mirrorStreet( cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz, inverseTransformDirection( reflect( - geometryViewDir, ${normal} ), viewMatrix ), ${which} );
#endif`);
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-mirror`;
}

const last = new THREE.Vector2(1e9, 0);

/** Follows the taxi. The street turns slowly with it, so that the houses do not whirl round in a bend. */
export function moveMirror(x: number, z: number, headingRad: number, dt: number): void {
  const { mirrorAt: { value: at }, mirrorAlong: { value: along } } = uniforms;
  const [sin, cos] = [Math.sin(headingRad), Math.cos(headingRad)];
  const [dx, dz] = [x - last.x, z - last.y];
  last.set(x, z);
  const jumped = Math.hypot(dx, dz) > 20;
  const k = jumped ? 1 : 1 - Math.exp(-1.4 * dt);
  // A street has no front and back: driving back along it turns nothing
  const s = along.x * sin + along.y * cos < 0 && !jumped ? -1 : 1;
  along.set(along.x + (sin * s - along.x) * k, along.y + (cos * s - along.y) * k).normalize();
  if (!jumped) at.y = (at.y + dx * along.x + dz * along.y) % 7000;
  at.x = x;
  at.z = z;
}

export function mirrorIndoors(on: boolean): void {
  uniforms.mirrorOn.value = on ? 0 : 1;
}

/** The boards of the city that is built now. */
export function signMirror(colours: readonly string[]): void {
  uniforms.mirrorSigns.value.forEach((c, i) => {
    c.set(colours[i % colours.length]);
    const grey = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    c.lerp(new THREE.Color(grey, grey, grey), 0.4);
  });
}

/** The houses of the city and the light on them. */
export function lightMirror(tones: readonly string[], light: THREE.Color, darkness: number): void {
  uniforms.mirrorTones.value.forEach((c, i) => c.set(tones[i % tones.length]));
  uniforms.mirrorLight.value.copy(light);
  uniforms.mirrorRoad.value.copy(light).multiplyScalar(0.2);
  uniforms.mirrorNight.value = darkness;
}
