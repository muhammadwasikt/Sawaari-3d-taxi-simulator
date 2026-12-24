import * as THREE from 'three';

/**
 * Trees, posts and signs between the camera and what it looks at are dotted away, so that they
 * never hide it. Their shadows stay. All veiled materials share one set of values.
 */
const values = {
  /** What is looked at, from the camera; w is how wide the free view is there, 0 switches it off. */
  veilTo: { value: new THREE.Vector4(0, 0, 0, 0) },
};

const HEAD = 'uniform vec4 veilTo;';
const BODY = /* glsl */ `
if (veilTo.w > 0.0) {
  vec3 veilAt = -vViewPosition;
  float veilFar = length(veilTo.xyz);
  vec3 veilWay = veilTo.xyz / veilFar;
  float veilAlong = dot(veilAt, veilWay);
  float veilOff = length(veilAt - veilWay * veilAlong);
  // A cone with its point behind the lens
  float veilR = mix(0.55, veilTo.w, clamp(veilAlong / veilFar, 0.0, 1.0));
  float veilK = (1.0 - smoothstep(veilR * 0.75, veilR * 1.25, veilOff)) * (1.0 - smoothstep(veilFar - veilTo.w * 1.6, veilFar - veilTo.w * 0.9, veilAlong));
  #ifdef VEIL_LENS
  // Right in front of the lens everything goes, wherever it is in the picture
  veilK = max(veilK, 1.0 - smoothstep(1.6, 3.2, length(veilAt)));
  #endif
  if (veilK > 0.02 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < veilK * 0.94) discard;
}`;

/** Makes a material give way. The plain copy for weak devices takes this over. */
export function veil(material: THREE.Material, lens = true): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.veilTo = values.veilTo;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${BODY}`);
  };
  material.customProgramCacheKey = () => `${key}|veil`;
  if (lens) material.defines = { ...material.defines, VEIL_LENS: 1 };
  material.userData.veiled = true;
}

/** Where the camera looks now; `null` when nothing may be hidden. */
export function setVeil(camera: THREE.Camera, target: THREE.Vector3 | null, wide = 1.3): void {
  const to = values.veilTo.value;
  if (!target) {
    to.set(0, 0, 0, 0);
    return;
  }
  const v = target.clone().applyMatrix4(camera.matrixWorldInverse);
  to.set(v.x, v.y, v.z, wide);
}
