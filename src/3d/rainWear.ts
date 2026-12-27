import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { reachWith } from './riders';

const CLOTHS = [0x23303d, 0x7c1f2b, 0x24563f, 0xc9a227, 0x2f4f8a, 0x3a3a3c, 0x8a4a6d, 0xb5532a];
const CAPES = [0xd8b21e, 0x2c6d8f, 0x3c7a4a, 0xb8452f];
const RADIUS = 0.5;
/** From the grip to the top. */
const SHAFT = 0.82;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _a = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _colour = new THREE.Color();
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);

const tinted = (g: THREE.BufferGeometry, v: number): THREE.BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count * 3).fill(v), 3));
  return flat;
};

/** An open umbrella, its grip at the origin: eight panels, a shaft, a handle. */
function umbrella(): THREE.BufferGeometry {
  const cap = new THREE.SphereGeometry(0.62, 8, 4, 0, Math.PI * 2, 0, 0.94).translate(0, SHAFT - 0.62, 0);
  const at = cap.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const r = Math.hypot(at.getX(i), at.getZ(i));
    // The cloth hangs a little between the ribs at the edge, and the whole is flatter than a ball
    at.setY(i, SHAFT - (SHAFT - at.getY(i)) * 0.9 + (r > 0.4 ? -0.015 : 0));
  }
  cap.computeVertexNormals();
  return mergeGeometries([
    tinted(cap, 1),
    tinted(new THREE.CylinderGeometry(0.007, 0.007, SHAFT + 0.04, 5).translate(0, SHAFT / 2, 0), 0.12),
    tinted(new THREE.CylinderGeometry(0.015, 0.017, 0.13, 6).translate(0, -0.02, 0), 0.05),
  ])!;
}

/** A cape from the neck to the hips with a hood that leaves the face free; its origin is at the neck. */
function cape(): THREE.BufferGeometry {
  // Over the shoulders and wide enough for arms and elbows
  const body = new THREE.LatheGeometry([[0.09, 0.03], [0.17, -0.02], [0.27, -0.09], [0.315, -0.22], [0.33, -0.42], [0.37, -0.68]].map(([r, y]) => new THREE.Vector2(r, y)), 14).scale(1, 1, 0.74);
  const hood = new THREE.SphereGeometry(0.15, 12, 8, Math.PI * 0.86, Math.PI * 1.28, 0, Math.PI * 0.72).rotateY(Math.PI).translate(0, 0.17, -0.005).scale(1, 1.12, 1.08);
  return mergeGeometries([tinted(body, 1), tinted(hood, 0.92)])!;
}

export interface Dressed {
  root: THREE.Object3D;
  /** The bones that are asked for again and again. */
  bones?: Record<string, THREE.Object3D | undefined>;
}

const BONES = ['arm_r', 'forearm_r', 'hand_r', 'arm_l', 'forearm_l', 'hand_l', 'neck', 'chest'];
const bonesOf = (who: Dressed): Record<string, THREE.Object3D | undefined> => (who.bones ??= Object.fromEntries(BONES.map((n) => [n, who.root.getObjectByName(n)])));

/** Umbrellas and capes for everybody on foot, each kind in one draw call. */
export class RainWear {
  readonly group = new THREE.Group();
  private umbrellas: THREE.InstancedMesh;
  private capes: THREE.InstancedMesh;
  private used = [0, 0];

  constructor(private most: number) {
    const cloth = new THREE.MeshStandardMaterial({ name: 'rain_wear', vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
    this.umbrellas = new THREE.InstancedMesh(umbrella(), cloth, most);
    this.capes = new THREE.InstancedMesh(cape(), cloth, most);
    for (const [mesh, colours] of [[this.umbrellas, CLOTHS], [this.capes, CAPES]] as const) {
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      for (let i = 0; i < most; i++) {
        mesh.setMatrixAt(i, NONE);
        mesh.setColorAt(i, _colour.set(colours[(i * 5 + 1) % colours.length]));
      }
      mesh.count = 0;
      this.group.add(mesh);
    }
    this.group.visible = false;
  }

  begin(): void {
    this.used = [0, 0];
  }

  /**
   * An umbrella in the right hand (or the left), opened by `open`; the arm is bent to carry it.
   * `room` below 1 for narrow places, `lift` so that two umbrellas pass over each other.
   */
  carry(id: number, who: Dressed, open: number, room = 1, lift = 0, side: 'l' | 'r' = 'r'): void {
    if (open < 0.02) return;
    const b = bonesOf(who);
    const [upper, lower, hand] = [b[`arm_${side}`], b[`forearm_${side}`], b[`hand_${side}`]];
    if (!upper || !lower || !hand) return;
    const s = side === 'r' ? -1 : 1;
    const { root } = who;
    root.updateWorldMatrix(true, true);
    const goal = root.localToWorld(_a.set(s * 0.15, 1.17 + lift * 0.4, 0.27)).clone();
    reachWith(upper, lower, hand, goal, _pole.set(s * 0.35, -1, -0.15).applyQuaternion(root.quaternion));
    hand.localToWorld(_p.set(s * -0.03, -0.045, 0.035));
    // Leans over the shoulder, against the rain
    root.getWorldQuaternion(_q).multiply(_r.setFromAxisAngle(_pole.set(-0.35, 0, s * 0.95).normalize(), -0.17));
    const wide = (0.14 + 0.86 * open) * room * (RADIUS / 0.5);
    this.put(this.umbrellas, 0, id, _m.compose(_p, _q, _s.set(wide, 0.94 + lift * 0.35 + (1 - open) * 0.06, wide)));
  }

  /** A cape with its hood up. */
  wear(id: number, who: Dressed, on: number): void {
    const { neck } = bonesOf(who);
    if (on < 0.5 || !neck) return;
    who.root.updateWorldMatrix(true, true);
    neck.getWorldPosition(_p);
    who.root.getWorldQuaternion(_q);
    this.put(this.capes, 1, id, _m.compose(_p, _q, _s.set(1, 1, 1)));
  }

  private put(mesh: THREE.InstancedMesh, kind: 0 | 1, id: number, matrix: THREE.Matrix4): void {
    const slot = this.used[kind];
    if (slot >= this.most) return;
    this.used[kind]++;
    mesh.setMatrixAt(slot, matrix);
    const colours = kind ? CAPES : CLOTHS;
    mesh.setColorAt(slot, _colour.set(colours[(id * 5 + 1) % colours.length]));
  }

  end(): void {
    this.group.visible = this.used[0] + this.used[1] > 0;
    for (const [i, mesh] of [this.umbrellas, this.capes].entries()) {
      mesh.visible = this.used[i] > 0;
      mesh.count = this.used[i];
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.umbrellas.geometry.dispose();
    this.capes.geometry.dispose();
    (this.umbrellas.material as THREE.Material).dispose();
    this.umbrellas.dispose();
    this.capes.dispose();
  }
}
