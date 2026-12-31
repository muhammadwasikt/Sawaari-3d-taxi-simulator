import * as THREE from 'three';

/** Columns of steam over the covers in the road, as they stand over the heating pipes of Manhattan. One draw for all. */
export class Steam {
  readonly mesh: THREE.Mesh;
  private uniforms = { uSeconds: { value: 0 }, uLight: { value: 1 } };

  constructor(vents: readonly { x: number; z: number }[]) {
    const EACH = 9;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const at = new Float32Array(vents.length * EACH * 4);
    vents.forEach((v, i) => {
      for (let k = 0; k < EACH; k++) at.set([v.x, v.z, k / EACH, (i * 0.618 + k * 0.37) % 1], (i * EACH + k) * 4);
    });
    geometry.setAttribute('aVent', new THREE.InstancedBufferAttribute(at, 4));
    geometry.instanceCount = vents.length * EACH;
    const material = new THREE.ShaderMaterial({
      name: 'steam', transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
attribute vec4 aVent;
uniform float uSeconds;
varying vec2 vAt;
varying float vA;
void main() {
  float age = fract(uSeconds * 0.17 + aVent.z);
  vec3 p = vec3(aVent.x, 0.1 + 3.4 * pow(age, 0.8), aVent.y);
  // It leans with the wind and wavers
  p.xz += age * age * vec2(1.3, 0.7) + 0.16 * age * vec2(sin(uSeconds * 1.3 + aVent.w * 20.0), cos(uSeconds * 1.1 + aVent.w * 31.0));
  vec4 v = viewMatrix * vec4(p, 1.0);
  float size = 0.22 + 1.05 * age;
  float a = aVent.w * 6.283 + age * 1.2;
  v.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * size;
  vAt = position.xy;
  // Gone before one drives into it, and not worth drawing far away
  vA = smoothstep(0.0, 0.12, age) * (1.0 - age) * (1.0 - age) * smoothstep(2.0, 6.0, -v.z) * (1.0 - smoothstep(60.0, 95.0, -v.z));
  gl_Position = vA < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
}`,
      fragmentShader: /* glsl */ `
uniform float uLight;
varying vec2 vAt;
varying float vA;
void main() {
  float r = length(vAt);
  float soft = max(0.0, 1.0 - r);
  gl_FragColor = vec4(vec3(0.92, 0.94, 0.97) * uLight, soft * soft * (3.0 - 2.0 * soft) * vA * 0.95);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'steam';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.onBeforeRender = () => { this.uniforms.uSeconds.value = (performance.now() / 1000) % 1000; };
  }

  /** At night it catches the lamps and stays pale against the dark road. */
  set darkness(k: number) {
    this.uniforms.uLight.value = 1 - 0.6 * k;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
