import * as THREE from 'three';
import { joinColours } from './closedCar';
import { look } from './look';

/** Length of a leg from its hinge to the axle, and where it hangs under the bed. */
const LEG = 0.9;
const HINGE = 0.2;
const RAIL = 0.08;
const WHEEL = 0.055;
/** Bed above the ground: for the patient on the road, and high enough to roll straight into the ambulance. */
export const BED_LOW = 0.36;
export const BED_HIGH = 0.99;
/** Where two people who stand can lay somebody down without going on their knees. */
export const BED_MID = 0.6;

/** Height of what lies under the blanket, from the chest (-0.6) to the feet (0.6). */
function lying(z: number): number {
  const s = THREE.MathUtils.smoothstep;
  return 0.225 - 0.035 * s(z, -0.45, -0.1) - 0.05 * s(z, 0, 0.35) + 0.13 * s(z, 0.36, 0.46) - 0.26 * s(z, 0.56, 0.66);
}

/** A cloth over a lying person, from `z0` to `z1`: it follows body and legs, hangs over the edges and has folds. */
function draped(z0: number, z1: number, rows: number, lift = 0): THREE.BufferGeometry {
  const across = 26;
  const g = new THREE.PlaneGeometry(1, 1, across, rows);
  const at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const a = at.getX(i) * Math.PI;
    const z = z0 + (0.5 - at.getY(i)) * (z1 - z0);
    const wide = (0.272 + lift) * (1 - 0.1 * THREE.MathUtils.smoothstep(z, 0, 0.5));
    const x = Math.sign(a) * Math.abs(Math.sin(a)) ** 0.8 * wide;
    const legs = 0.045 * Math.exp(-((x / 0.055) ** 2)) * THREE.MathUtils.smoothstep(z, 0, 0.25);
    const folds = 0.007 * Math.sin(z * 34 + x * 11) * Math.cos(x * 9) + 0.005 * Math.sin(z * 15 - x * 30) + 0.006 * Math.abs(Math.sin(a)) ** 3 * Math.sin(z * 52);
    at.setXYZ(i, x * (1 + folds * 0.9), -0.05 + (lying(z) + 0.05 - legs + folds) * Math.max(0, Math.cos(a)) ** 0.5 + lift, z);
  }
  g.computeVertexNormals();
  return g;
}

/** A stretcher whose legs fold. Its origin is the bed; the head end points backwards (-z). */
export class Stretcher {
  readonly group = new THREE.Group();
  private legs: { pivot: THREE.Group; axle: THREE.Group; end: number }[] = [];
  private blanket: THREE.Mesh;
  private straps: THREE.Mesh[] = [];
  readonly bag = new THREE.Group();
  private bin: { dispose(): void }[] = [];

  constructor() {
    const keep = <T extends { dispose(): void }>(x: T): T => {
      this.bin.push(x);
      return x;
    };
    const paint = (color: number, metalness = 0, roughness = 0.85) => keep(new THREE.MeshStandardMaterial({ color, metalness, roughness }));
    const [steel, pad, sheet, rubber, orange, red, grey] = [paint(0xc2c7cc, 0.8, 0.35), paint(0x24508a), paint(0xf0f2f2, 0, 0.95), paint(0x17181a), paint(0xd9701c), paint(0xb3231d, 0, 0.7), paint(0xd9dde0, 0, 0.6)];
    const blanketStuff = paint(0x9fb2c2, 0, 1);
    blanketStuff.side = orange.side = THREE.DoubleSide;
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.group) => {
      const o = new THREE.Mesh(keep(g), m);
      o.position.set(x, y, z);
      o.castShadow = o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    mesh(new THREE.BoxGeometry(0.54, 0.09, 1.88), pad, 0, -0.045, 0);
    mesh(new THREE.BoxGeometry(0.42, 0.07, 0.3), sheet, 0, 0.03, -0.76);
    for (const s of [-1, 1]) {
      mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.14, 8).rotateX(Math.PI / 2), steel, s * 0.3, -RAIL, 0);
      // Side rail to hold on to
      mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.7, 6).rotateX(Math.PI / 2), steel, s * 0.315, 0.1, -0.1);
      for (const e of [-1, 1]) mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.17, 6), steel, s * 0.315, 0.02, -0.1 + e * 0.33);
    }
    for (const e of [-1, 1]) {
      mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.6, 8).rotateZ(Math.PI / 2), steel, 0, -RAIL, e * 1.07);
      const pivot = new THREE.Group();
      pivot.position.set(0, -RAIL - 0.02, e * HINGE);
      const axle = new THREE.Group();
      for (const s of [-1, 1]) {
        mesh(new THREE.CylinderGeometry(0.013, 0.013, LEG, 8).translate(0, -LEG / 2, 0), steel, s * (e > 0 ? 0.25 : 0.215), 0, 0, pivot);
        mesh(new THREE.CylinderGeometry(WHEEL, WHEEL, 0.03, 14).rotateZ(Math.PI / 2), rubber, s * 0.24, 0, 0, axle);
      }
      mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.5, 8).rotateZ(Math.PI / 2), steel, 0, 0, 0, axle);
      this.group.add(pivot, axle);
      this.legs.push({ pivot, axle, end: e });
    }
    // Over the legs and up to the chest, bulging where somebody lies
    // Falls flat over chest and legs to both edges of the bed
    this.blanket = mesh(draped(-0.6, 0.66, 36), blanketStuff, 0, 0, 0.41);
    for (const z of [0.02, 0.62]) {
      const strap = mesh(draped(z - 0.41 - 0.027, z - 0.41 + 0.027, 2, 0.006), orange, 0, 0, 0.41);
      this.straps.push(strap);
    }
    mesh(new THREE.BoxGeometry(0.42, 0.24, 0.22), red, 0, 0.12, 0, this.bag);
    mesh(new THREE.BoxGeometry(0.43, 0.035, 0.225), grey, 0, 0.14, 0, this.bag);
    mesh(new THREE.TorusGeometry(0.07, 0.01, 5, 12, Math.PI), rubber, 0, 0.24, 0, this.bag);
    // Where every draw call counts, what moves together is one
    if (look.plainest) for (const o of [this.group, this.bag, ...this.legs.flatMap((l) => [l.pivot, l.axle])]) {
      const joined = joinColours(o, [this.blanket, ...this.straps]);
      if (joined) keep(joined);
    }
    this.cover(0);
    this.stand(BED_HIGH, BED_HIGH);
  }

  /** How far below the bed the wheels at the head and at the feet touch something. */
  stand(head: number, feet: number): void {
    for (const { pivot, axle, end } of this.legs) {
      const down = Math.min(LEG * 0.999, Math.max(0.03, (end < 0 ? head : feet) - RAIL - 0.02 - WHEEL));
      const lean = Math.acos(down / LEG);
      pivot.rotation.x = -end * lean;
      axle.position.set(0, pivot.position.y - down, end * (HINGE + Math.sin(lean) * LEG));
    }
  }

  /** Blanket and straps over the patient, from 0 (none) to 1. */
  cover(k: number): void {
    this.blanket.visible = k > 0.02;
    this.blanket.scale.set(1, Math.min(1, 0.35 + k * 2), Math.max(0.05, Math.min(1, k * 1.6)));
    this.blanket.position.z = 0.41 + 0.57 * (1 - Math.min(1, k * 1.6));
    this.straps[1].visible = k > 0.65;
    this.straps[0].visible = k > 0.88;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bag.removeFromParent();
    this.bin.forEach((d) => d.dispose());
  }
}
