import * as THREE from 'three';
import type { Side } from './actor';

/**
 * Hands that can close. The figures carry three bones for every finger and two more along the forearm, but nobody
 * who only walks past needs them: `foldHands` takes them out of a figure, so that fingers hang on the hand and cost
 * nothing, and `Hands` gives them back to somebody whose hands are looked at.
 */

/** What `scripts/fit-grip.mjs` has worked out for a hand: fifteen turns, thumb first, for each posture. */
interface HandNumbers {
  rest: number[];
  open: number[];
  grip: number[];
  /** The middle of the notes and how they lie, seen from the hand. Their long side points away from it, their top to the thumb. */
  at: number[];
  turn: number[];
}

interface FineBone {
  index: number;
  name: string;
  parent: string;
  at: THREE.Vector3;
  inverse: THREE.Matrix4;
}

export interface FineHands {
  bones: FineBone[];
  numbers: Record<Side, HandNumbers>;
}

/** The near mesh of a figure. */
function skinOf(root: THREE.Object3D): THREE.SkinnedMesh | null {
  let mesh: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && m.name !== 'person_far') mesh ??= m;
  });
  return mesh;
}

const known = new WeakMap<THREE.Object3D, FineHands | null>();

/** Once for a loaded figure, before anybody is made of it. */
export function foldHands(scene: THREE.Object3D): FineHands | null {
  const before = known.get(scene);
  if (before !== undefined) return before;
  const numbers = scene.userData.hands as FineHands['numbers'] | undefined;
  delete scene.userData.hands;
  const mesh = skinOf(scene);
  let fine: FineHands | null = null;
  if (numbers && mesh) {
    const { bones, boneInverses } = mesh.skeleton;
    fine = { bones: [], numbers };
    bones.forEach((bone, index) => {
      const m = /^(finger|twist)\d+_([lr])$/.exec(bone.name);
      if (m) fine!.bones.push({ index, name: bone.name, parent: bone.parent!.name, at: bone.position.clone(), inverse: boneInverses[index].clone() });
    });
    for (const { index, name } of fine.bones) {
      const stem = `${name.startsWith('finger') ? 'hand' : 'forearm'}_${name.at(-1)}`;
      const to = bones.findIndex((b) => b.name === stem);
      bones[index].removeFromParent();
      bones[index] = bones[to];
      boneInverses[index] = boneInverses[to];
    }
  }
  known.set(scene, fine);
  return fine;
}

const _q = new THREE.Quaternion();
const _g = new THREE.Quaternion();

/** The fingers of one person, given back. */
export class Hands {
  private bones = new Map<string, THREE.Bone>();
  private shut: Record<Side, { open: number; grip: number }> = { l: { open: 0, grip: 0 }, r: { open: 0, grip: 0 } };
  /** From straight, as they were before, to at rest. */
  private ease = 0;

  constructor(body: THREE.Object3D, private fine: FineHands) {
    const { skeleton } = skinOf(body)!;
    // The list is shared by everybody of this figure
    skeleton.boneInverses = skeleton.boneInverses.slice();
    for (const { index, name, parent, at, inverse } of fine.bones) {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.copy(at);
      (this.bones.get(parent) ?? body.getObjectByName(parent))!.add(bone);
      this.bones.set(name, bone);
      skeleton.bones[index] = bone;
      skeleton.boneInverses[index] = inverse;
    }
  }

  /** How far a hand is open for something, and how far it has closed on it; 0 and 0 is a hand at rest. */
  set(side: Side, open: number, grip: number): void {
    this.shut[side].open = THREE.MathUtils.clamp(open, 0, 1);
    this.shut[side].grip = THREE.MathUtils.clamp(grip, 0, 1);
  }

  /** The place of the notes in a hand that holds them. */
  held(side: Side, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const n = this.fine.numbers[side];
    at.fromArray(n.at);
    turn.fromArray(n.turn);
  }

  /** The skin of the forearm goes along with a turn of the hand, a little at the elbow and all of it at the wrist. */
  twist(side: Side, axis: THREE.Vector3, angle: number): void {
    this.bones.get(`twist1_${side}`)?.quaternion.setFromAxisAngle(axis, angle / 2);
    this.bones.get(`twist2_${side}`)?.quaternion.setFromAxisAngle(axis, angle);
  }

  update(dt: number): void {
    for (const side of ['l', 'r'] as const) for (const k of [1, 2]) this.bones.get(`twist${k}_${side}`)?.quaternion.identity();
    this.ease = Math.min(1, this.ease + dt / 0.4);
    for (const side of ['l', 'r'] as const) {
      const { rest, open, grip } = this.fine.numbers[side];
      const to = this.shut[side];
      for (let i = 0; i < 15; i++) {
        const bone = this.bones.get(`finger${Math.floor(i / 3)}${i % 3}_${side}`);
        if (!bone) continue;
        _q.identity().slerp(_g.fromArray(rest, i * 4), this.ease).slerp(_g.fromArray(open, i * 4), to.open).slerp(_g.fromArray(grip, i * 4), to.grip);
        bone.quaternion.copy(_q);
      }
    }
  }
}
