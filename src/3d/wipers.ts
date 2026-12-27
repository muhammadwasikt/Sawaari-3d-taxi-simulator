import * as THREE from 'three';

/** One blade on the flat glass, as scripts/cars/wipers.mjs has worked it out for each car. */
export interface Blade {
  x: number;
  y: number;
  long: number;
  from?: number;
  to?: number;
  /** An upright blade that runs from side to side so far. */
  slide?: number;
}

export interface WiperPlan {
  low: number;
  top: number;
  high: number;
  blades: Blade[];
}

/** Seconds for once up and back. */
export const WIPE_S = 1.5;
const STEPS = 7;
const WIDE_M = 0.008;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** From the flat glass, driver's side positive, to across (-1 to 1, left positive) and up (0 to 1). */
export function onGlass(plan: WiperPlan, side: number, x: number, y: number): [u: number, v: number] {
  const v = y / plan.high;
  return [(x * side) / (plan.low + (plan.top - plan.low) * Math.min(1, Math.max(0, v))), v];
}

/**
 * The wiper blades of a car, lying on its curved glass at every moment. The drops ask the same plan
 * where a blade has passed, so that what is seen clear is what the rubber has touched.
 */
export class Wipers {
  readonly group = new THREE.Group();
  time = 0;
  private strips: { blade: Blade; mesh: THREE.Mesh; at: THREE.BufferAttribute }[] = [];
  private drawn = -1;

  constructor(
    private plan: WiperPlan,
    /** 1 when the driver sits on the left. */
    private side: 1 | -1,
    /** A point of the glass in the car's axes. */
    private surface: (u: number, v: number, out: THREE.Vector3) => THREE.Vector3,
    private material: THREE.Material
  ) {
    for (const blade of plan.blades) {
      const geometry = new THREE.BufferGeometry();
      const at = new THREE.BufferAttribute(new Float32Array((STEPS + 1) * 4 * 3), 3);
      geometry.setAttribute('position', at);
      const index: number[] = [];
      // A roof-shaped strip: two sides that meet in a ridge away from the glass
      for (let i = 0; i < STEPS; i++) for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) {
        const [a, b, c, d] = [i * 4 + p, i * 4 + q, i * 4 + 4 + p, i * 4 + 4 + q];
        index.push(a, b, d, a, d, c);
      }
      geometry.setIndex(index);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      // After the drops, which lie under it
      material.transparent = true;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.strips.push({ blade, mesh, at });
    }
    this.lay(0);
  }

  /** From rest (0) to the end of the way (1). */
  get phase(): number {
    return 0.5 - 0.5 * Math.cos((this.time / WIPE_S) * Math.PI * 2);
  }

  update(dt: number, raining: boolean): void {
    // Finishes its way before it rests
    if (raining || this.time % WIPE_S > 0.05) this.time += dt;
    else this.time = 0;
    this.lay(this.phase);
  }

  private lay(k: number): void {
    if (Math.abs(k - this.drawn) < 1e-4) return;
    this.drawn = k;
    for (const { blade, mesh, at } of this.strips) {
      const a = blade.slide ? Math.PI / 2 : blade.from! + (blade.to! - blade.from!) * k;
      const x0 = blade.slide ? -blade.slide + 2 * blade.slide * k : blade.x;
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      for (let i = 0; i <= STEPS; i++) {
        const r = (blade.long * i) / STEPS;
        const w = WIDE_M * (i === STEPS ? 0.4 : 1);
        for (const [n, off, up] of [[0, -w, 0.004], [1, w, 0.004], [2, 0, 0.02]] as const) {
          const [u, v] = onGlass(this.plan, this.side, x0 + dx * r - dy * off, blade.y + dy * r + dx * off);
          this.surface(u, v, _a);
          // Away from the cabin, along the slope of the glass
          this.surface(u, v + 0.02, _b).sub(_a).normalize();
          at.setXYZ(i * 4 + n, _a.x, _a.y - _b.z * up, _a.z + _b.y * up);
        }
      }
      at.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
  }

  /**
   * The glass of a car as it is seen from outside: looked up once from the front at a grid of places, so
   * that the blades lie on it whatever its shape.
   */
  static outside(model: THREE.Object3D, cabin: { baseHalf: number; roofHalf: number; base: number; roofFront: number; cowl: number; header: number }): (u: number, v: number, out: THREE.Vector3) => THREE.Vector3 {
    model.updateWorldMatrix(true, true);
    const panes: THREE.Mesh[] = [];
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material).name === 'glass_tinted') panes.push(mesh);
    });
    const [W, H] = [12, 6];
    const ray = new THREE.Raycaster();
    const depth: number[][] = [];
    const place = (u: number, v: number, z: number, out: THREE.Vector3) => out.set(u * THREE.MathUtils.lerp(cabin.baseHalf * 0.96, cabin.roofHalf * 0.96, v), THREE.MathUtils.lerp(cabin.base + 0.03, cabin.roofFront - 0.05, v), z);
    for (let j = 0; j <= H; j++) {
      depth.push([]);
      for (let i = 0; i <= W; i++) {
        const [u, v] = [(i / W) * 2 - 1, j / H];
        const flat = THREE.MathUtils.lerp(cabin.cowl, cabin.header, v) - Math.abs(u) ** 3 * 0.25;
        const from = model.localToWorld(place(u * 0.97, v, cabin.cowl + 1.2, new THREE.Vector3()));
        ray.set(from, new THREE.Vector3(0, 0, -1).transformDirection(model.matrixWorld));
        const hit = ray.intersectObjects(panes, false)[0];
        const z = hit ? model.worldToLocal(hit.point.clone()).z : flat;
        depth[j].push(Math.abs(z - flat) < 0.3 ? z : flat);
      }
    }
    return (u, v, out) => {
      const [x, y] = [THREE.MathUtils.clamp((u + 1) / 2, 0, 1) * W, THREE.MathUtils.clamp(v, 0, 1) * H];
      const [i, j] = [Math.min(W - 1, Math.floor(x)), Math.min(H - 1, Math.floor(y))];
      const [a, b] = [x - i, y - j];
      const z = (depth[j][i] * (1 - a) + depth[j][i + 1] * a) * (1 - b) + (depth[j + 1][i] * (1 - a) + depth[j + 1][i + 1] * a) * b;
      // Below the glass it goes on in the same slope
      return place(u, v, z + (v < 0 ? v * (cabin.header - cabin.cowl) : 0) + 0.012, out);
    };
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const { mesh } of this.strips) mesh.geometry.dispose();
    this.material.dispose();
  }
}
