import * as THREE from 'three';

/** How much of each a quality step draws. */
export interface RainAmount {
  streaks: number;
  splashes: number;
  spray: number;
}

const BOX_M = 26;
const HIGH_M = 13;
const SPRAY = 220;

const FALL = `
uniform float uTime;
uniform vec3 uEye;
attribute vec4 aSeed;
float wrap(float v, float m) { return mod(v + m * 0.5, m) - m * 0.5; }
`;

/**
 * Rain that costs the processor nothing: where every drop is follows from the time and the place of the
 * camera, worked out by the graphics chip. Streaks in the air, small crowns on the road and on the
 * taxi's roof, and spray behind the wheels.
 */
export class RainFx {
  readonly group = new THREE.Group();
  private shared = { uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uDark: { value: 0 } };
  private streaks: THREE.LineSegments;
  private crowns: THREE.Points;
  private roof: THREE.Points;
  private spray: THREE.Points;
  private drops: { at: THREE.BufferAttribute; go: THREE.BufferAttribute; next: number; debt: number };
  private bin: { dispose(): void }[] = [];

  constructor() {
    const keep = <T extends { dispose(): void }>(t: T): T => (this.bin.push(t), t);
    const seeds = (n: number, each: number, k = 1): Float32Array => {
      const out = new Float32Array(n * each * 4);
      let s = 7 * k;
      const next = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i++) {
        const four = [next(), next(), next(), next()];
        for (let e = 0; e < each; e++) out.set(four, (i * each + e) * 4);
      }
      return out;
    };
    const material = (vertexShader: string, fragmentShader: string) =>
      keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.shared, uSize: { value: 1 }, uTop: { value: new THREE.Vector4() } }, vertexShader, fragmentShader }));

    // ---- Streaks
    const N = 900;
    const lines = keep(new THREE.BufferGeometry());
    lines.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: N * 6 }, (_, i) => (i % 6 === 4 ? 1 : 0)), 3));
    lines.setAttribute('aSeed', new THREE.BufferAttribute(seeds(N, 2), 4));
    this.streaks = new THREE.LineSegments(lines, material(`${FALL}
varying float vA;
void main() {
  float speed = 9.0 + aSeed.w * 4.0;
  vec3 p = vec3(uEye.x + wrap(aSeed.x * ${BOX_M.toFixed(1)} - uEye.x, ${BOX_M.toFixed(1)}), 0.0, uEye.z + wrap(aSeed.z * ${BOX_M.toFixed(1)} - uEye.z, ${BOX_M.toFixed(1)}));
  p.y = mod(aSeed.y * ${HIGH_M.toFixed(1)} - uTime * speed, ${HIGH_M.toFixed(1)}) + max(0.0, uEye.y - 5.0);
  // A little wind
  p.x += p.y * 0.05;
  p += position.y * vec3(0.02, 0.36 + aSeed.w * 0.2, 0.0);
  vec4 v = viewMatrix * vec4(p, 1.0);
  vA = position.y * smoothstep(0.7, 2.2, -v.z) * smoothstep(${(BOX_M * 0.5).toFixed(1)}, 6.0, -v.z);
  gl_Position = projectionMatrix * v;
}`, `
varying float vA;
uniform float uDark;
void main() { gl_FragColor = vec4(mix(vec3(0.82, 0.87, 0.93), vec3(0.5, 0.54, 0.62), uDark), vA * 0.42); }`));

    // ---- Crowns where drops hit the road
    const spots = (n: number, k: number, vertex: string) => {
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seeds(n, 1, k), 4));
      return new THREE.Points(g, material(`${FALL}uniform float uSize;
uniform vec4 uTop;
varying float vK;
varying float vA;
void main() {
  float life = 0.28 + aSeed.w * 0.14;
  float turn = uTime / life + aSeed.y * 17.0;
  vK = fract(turn);
  float n = floor(turn);
  vec2 other = fract(vec2(sin(n * 12.9 + aSeed.x * 78.2), sin(n * 39.3 + aSeed.z * 23.7)) * 4375.5);
${vertex}
  vec4 v = viewMatrix * vec4(p, 1.0);
  vA = smoothstep(0.4, 1.4, -v.z) * (1.0 - smoothstep(9.0, 15.0, -v.z));
  gl_PointSize = vA > 0.0 ? uSize * (0.035 + 0.075 * vK) / -v.z : 0.0;
  gl_Position = projectionMatrix * v;
}`, `
varying float vK;
varying float vA;
uniform float uDark;
void main() {
  // A ring that widens, flat on the ground, and a small jet in its middle
  vec2 q = (gl_PointCoord - 0.5) * 2.0;
  float ring = 1.0 - smoothstep(0.1, 0.24, abs(length(vec2(q.x, (q.y - 0.45) * 2.4)) - (0.25 + 0.5 * vK)));
  float jet = (1.0 - smoothstep(0.05, 0.16, abs(q.x) * (1.4 - q.y))) * step(-0.8 * sin(vK * 3.14), q.y) * step(q.y, 0.5);
  float a = max(ring * 0.7, jet) * (1.0 - vK) * vA;
  if (a < 0.02) discard;
  gl_FragColor = vec4(mix(vec3(0.86, 0.9, 0.95), vec3(0.42, 0.46, 0.54), uDark), a * 0.6);
}`));
    };
    this.crowns = spots(700, 3, `
  vec3 p = vec3(uEye.x + wrap(other.x * 22.0 + aSeed.x * 22.0 - uEye.x, 22.0), 0.045, uEye.z + wrap(other.y * 22.0 + aSeed.z * 22.0 - uEye.z, 22.0));`);
    this.roof = spots(90, 5, `
  vec3 p = (modelMatrix * vec4((other.x - 0.5) * uTop.x, uTop.y, uTop.w + (other.y - 0.5) * uTop.z, 1.0)).xyz;`);

    // ---- Spray behind the wheels
    const g = keep(new THREE.BufferGeometry());
    const at = new THREE.BufferAttribute(new Float32Array(SPRAY * 4).fill(-99), 4);
    const go = new THREE.BufferAttribute(new Float32Array(SPRAY * 3), 3);
    at.setUsage(THREE.DynamicDrawUsage);
    go.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPRAY * 3), 3));
    g.setAttribute('aAt', at);
    g.setAttribute('aGo', go);
    this.spray = new THREE.Points(g, material(`
uniform float uTime, uSize;
attribute vec4 aAt;
attribute vec3 aGo;
varying float vA;
void main() {
  float t = uTime - aAt.w;
  vec3 p = aAt.xyz + aGo * t * (1.0 - 0.45 * t) + vec3(0.0, -2.2 * t * t, 0.0);
  float k = t / 0.65;
  vA = k < 0.0 || k > 1.0 || p.y < 0.0 ? 0.0 : (1.0 - k) * smoothstep(0.0, 0.08, k);
  vec4 v = viewMatrix * vec4(p, 1.0);
  gl_PointSize = vA > 0.0 ? uSize * (0.1 + 0.5 * k) / max(0.4, -v.z) : 0.0;
  gl_Position = projectionMatrix * v;
}`, `
varying float vA;
uniform float uDark;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.1, 1.0, d)) * vA * 0.2;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(vec3(0.8, 0.84, 0.88), vec3(0.34, 0.37, 0.43), uDark), a);
}`));
    this.drops = { at, go, next: 0, debt: 0 };
    for (const o of [this.streaks, this.crowns, this.roof, this.spray]) {
      o.frustumCulled = false;
      o.renderOrder = 5;
      this.group.add(o);
    }
    this.group.visible = false;
  }

  /** The place of the crowns on the taxi's roof: width, height, length and middle, in the car's axes. */
  setCar(car: THREE.Object3D, cabin: { roofHalf: number; roof: number; header: number; rearHeader: number }): void {
    car.add(this.roof);
    (this.roof.material as THREE.ShaderMaterial).uniforms.uTop.value.set(cabin.roofHalf * 1.7, cabin.roof + 0.03, cabin.header - cabin.rearHeader, (cabin.header + cabin.rearHeader) / 2);
  }

  setAmount({ streaks, splashes, spray }: RainAmount): void {
    this.streaks.geometry.setDrawRange(0, streaks * 2);
    this.crowns.geometry.setDrawRange(0, splashes);
    this.roof.geometry.setDrawRange(0, Math.round(splashes / 8));
    this.spray.userData.share = spray;
  }

  set visible(on: boolean) {
    this.group.visible = this.roof.visible = on;
  }
  get visible(): boolean {
    return this.group.visible;
  }

  /** `wheels` throw up water once they turn fast enough. */
  update(dt: number, eye: THREE.Vector3, pixelsHigh: number, fovDeg: number, dark: number, wheels: readonly THREE.Vector3[], velocity: { x: number; z: number }): void {
    const { shared, drops } = this;
    shared.uTime.value = (shared.uTime.value + dt) % 600;
    shared.uEye.value.copy(eye);
    shared.uDark.value = dark;
    // Pixels that one metre covers at a distance of one metre
    const size = pixelsHigh / (2 * Math.tan((fovDeg * Math.PI) / 360));
    for (const o of [this.crowns, this.roof, this.spray]) (o.material as THREE.ShaderMaterial).uniforms.uSize.value = size;
    const speed = Math.hypot(velocity.x, velocity.z);
    const share = (this.spray.userData.share as number | undefined) ?? 1;
    drops.debt = Math.min(24, drops.debt + dt * share * Math.max(0, speed - 5) * 16);
    if (drops.debt < 1 || wheels.length === 0) return;
    const now = shared.uTime.value;
    while (drops.debt >= 1) {
      drops.debt--;
      const i = drops.next++ % SPRAY;
      const w = wheels[i % wheels.length];
      const back = Math.random() * dt;
      drops.at.setXYZW(i, w.x - velocity.x * back + (Math.random() - 0.5) * 0.2, 0.08 + Math.random() * 0.1, w.z - velocity.z * back + (Math.random() - 0.5) * 0.2, now - back);
      const drag = 0.35 + Math.random() * 0.3;
      drops.go.setXYZ(i, velocity.x * drag + (Math.random() - 0.5) * 1.6, 0.5 + speed * 0.055 * (0.5 + Math.random()), velocity.z * drag + (Math.random() - 0.5) * 1.6);
    }
    drops.at.needsUpdate = drops.go.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.roof.removeFromParent();
    this.bin.forEach((b) => b.dispose());
  }
}
