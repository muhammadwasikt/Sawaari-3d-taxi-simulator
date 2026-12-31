import { slice, timed } from './pace';
import * as THREE from 'three';
import { loadAndBuildHumanRig, type HumanRig } from './humanBuilder';
import type { TextureBundle } from './textures';
import type { VehicleModelInstance } from './vehicleBuilder';

/** Where a person sits, in the vehicle's own axes. */
interface Figure {
  hip: [number, number, number];
  /** Of the left hand and foot; the right ones mirror them. Null leaves them as they are when sitting. */
  hands: [number, number, number] | null;
  feet: [number, number, number] | null;
  /** How far the chest is ahead of the hips, in metres. */
  lean: number;
  /** How far the knees point outwards. */
  knees: number;
  /** -1 for somebody who sits facing back. */
  face?: number;
  /** Height and place of a bicycle's cranks. */
  crank?: [number, number];
}

/** Those of the people who are dressed for it: casual clothes and overalls. */
const RIDERS = [0, 6];
const PASSENGERS = [1, 8, 5, 4, 3, 7];
const CRANK_M = 0.17;
/** Positions of the pedals that are kept ready. */
const PEDAL_STEPS = 24;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** Radius of a grip, and from the bone of a hand to the middle of the bar it holds: ahead of the wrist and under it. */
const BAR = { ahead: 0.078, under: 0.036, least: 0.02 };
/** From the axes of a palm (y to the wrist, z out of the palm) to those of the hand bone in the rest pose. */
const PALM = { l: palmOf(1), r: palmOf(-1) };
function palmOf(s: number): THREE.Matrix4 {
  const y = new THREE.Vector3(-0.45 * s, 0.85, -0.3).normalize();
  const z = new THREE.Vector3(-0.88 * s, -0.45, 0.045);
  z.addScaledVector(y, -z.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z);
}
/** Hands lie level on the bar, fingers ahead. */
const LEVEL = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0));

/** What a helmet leaves of a head: an egg that no hair looks out of. */
interface Shell {
  at: THREE.Vector3;
  size: THREE.Vector3;
  /** Only above this height. */
  from: number;
}

function swing(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  _q.setFromUnitVectors(_a.copy(from).normalize(), _b.copy(to).normalize());
  bone.getWorldQuaternion(_p);
  bone.parent!.getWorldQuaternion(_s).invert();
  bone.quaternion.copy(_s.multiply(_q.multiply(_p)));
  bone.updateWorldMatrix(false, true);
}

/** Bends an arm or a leg so that its end meets `target`; the joint in between points towards `pole`. */
export function reachWith(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3): void {
  const from = upper.getWorldPosition(new THREE.Vector3());
  const joint = lower.getWorldPosition(new THREE.Vector3());
  const tip = end.getWorldPosition(new THREE.Vector3());
  const [l1, l2] = [from.distanceTo(joint), joint.distanceTo(tip)];
  const line = new THREE.Vector3().subVectors(target, from);
  const far = THREE.MathUtils.clamp(line.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.003);
  line.normalize();
  const cos = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far);
  const out = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
  const bent = out.multiplyScalar(l1 * Math.sqrt(Math.max(0, 1 - cos * cos))).addScaledVector(line, l1 * cos);
  swing(upper, _c.subVectors(joint, from), bent);
  lower.getWorldPosition(joint);
  end.getWorldPosition(tip);
  swing(lower, _c.subVectors(tip, joint), new THREE.Vector3().copy(from).addScaledVector(line, far).sub(joint));
}

/** Sits a person down and returns the pose of the head. */
function pose(rig: HumanRig, figure: Figure, crankAngle: number | null): THREE.Matrix4 {
  const { root } = rig;
  const bone = (name: string) => root.getObjectByName(name)!;
  for (const action of Object.values(rig.actions)) action.stop();
  rig.actions.sit.reset().play();
  rig.mixer.setTime(0.1);
  root.position.set(0, 0, 0);
  root.rotation.set(0, figure.face === -1 ? Math.PI : 0, 0);
  root.updateWorldMatrix(true, true);
  const hips = bone('hips').getWorldPosition(new THREE.Vector3());
  root.position.set(...figure.hip).sub(hips);
  let angle = Math.asin(Math.min(0.9, figure.lean / 0.42));
  if (figure.hands) {
    // Arms that would be too short: the rider leans on a little
    const arm = bone('arm_l').getWorldPosition(new THREE.Vector3()).sub(hips);
    const length = 0.93 * (bone('forearm_l').getWorldPosition(_a).distanceTo(bone('arm_l').getWorldPosition(_b)) + bone('hand_l').getWorldPosition(_c).distanceTo(_a));
    const far = (a: number) => Math.hypot(figure.hip[0] + arm.x - figure.hands![0], figure.hip[1] + arm.y * Math.cos(a) - arm.z * Math.sin(a) - figure.hands![1], figure.hip[2] + arm.z * Math.cos(a) + arm.y * Math.sin(a) - figure.hands![2] + 0.075);
    while (far(angle) > length && angle < 1) angle += 0.04;
  }
  if (angle > 0.05) {
    bone('spine').quaternion.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), angle * 0.6));
    bone('chest').quaternion.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), angle * 0.4));
    // Eyes on the road
    bone('neck').quaternion.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), -angle * 0.8));
  }
  root.updateWorldMatrix(true, true);
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    if (figure.hands) {
      const [x, y, z] = figure.hands;
      // The wrist stays behind the grip and a little over it, with the palm on it
      const hand = bone(`hand_${side}`);
      reachWith(bone(`arm_${side}`), bone(`forearm_${side}`), hand, new THREE.Vector3(s * (x - 0.045), y + BAR.under, z + 0.008 - BAR.ahead), new THREE.Vector3(s * 0.7, -1, -0.2));
      hand.parent!.getWorldQuaternion(_s).invert();
      hand.quaternion.copy(_s.multiply(_q.setFromRotationMatrix(_m.copy(PALM[side]).invert().premultiply(LEVEL))));
      hand.updateWorldMatrix(false, true);
    }
    if (!figure.hands) {
      // Whoever only sits along has the hands on the thighs
      const hand = bone(`hand_${side}`);
      const hip = bone(`thigh_${side}`).getWorldPosition(new THREE.Vector3());
      const along = bone(`shin_${side}`).getWorldPosition(new THREE.Vector3()).sub(hip);
      const out = s * (figure.face === -1 ? -1 : 1);
      reachWith(bone(`arm_${side}`), bone(`forearm_${side}`), hand, hip.addScaledVector(along, 0.45).add(_a.set(out * 0.015, 0.095, 0)), new THREE.Vector3(out * 0.6, -1, 0));
      const y = along.clone().negate().normalize();
      const z = new THREE.Vector3(0, -1, 0);
      z.addScaledVector(y, -z.dot(y)).normalize();
      hand.parent!.getWorldQuaternion(_s).invert();
      hand.quaternion.copy(_s.multiply(_q.setFromRotationMatrix(_m.copy(PALM[side]).invert().premultiply(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)))));
      hand.updateWorldMatrix(false, true);
    }
    let foot = figure.feet && new THREE.Vector3(s * figure.feet[0], figure.feet[1] + 0.1, figure.feet[2] - 0.03);
    if (figure.crank && crankAngle !== null) {
      const a = crankAngle + (s > 0 ? 0 : Math.PI);
      foot = new THREE.Vector3(s * 0.13, figure.crank[0] - Math.cos(a) * CRANK_M + 0.115, figure.crank[1] - Math.sin(a) * CRANK_M - 0.1);
    }
    if (foot) {
      reachWith(bone(`thigh_${side}`), bone(`shin_${side}`), bone(`foot_${side}`), foot, new THREE.Vector3(s * figure.knees, 0.7, 1));
      // Sole level, toes ahead
      const ankle = bone(`foot_${side}`);
      ankle.parent!.getWorldQuaternion(_s).invert();
      const level = ankle.userData.level as THREE.Quaternion;
      ankle.quaternion.copy(_s.multiply(level));
      ankle.updateWorldMatrix(false, true);
    }
  }
  root.updateWorldMatrix(true, true);
  return bone('head').matrixWorld.clone();
}

/** Lays the fingers of a hand round the bar it is on: what reaches past the middle of the bar goes on along its curve. */
function closeOn(v: THREE.Vector3, hand: THREE.Matrix4, back: THREE.Matrix4): void {
  v.applyMatrix4(back);
  const past = -v.y - BAR.ahead;
  if (past > 0) {
    const r = Math.max(BAR.least, BAR.under - v.z);
    const turn = Math.min(3.6, past / 0.031);
    v.y = -(BAR.ahead + Math.sin(turn) * r);
    v.z = BAR.under - Math.cos(turn) * r;
  }
  v.applyMatrix4(hand);
}

/** Freezes the skin in its present pose, so that a rider costs no more than a parcel. */
function bake(mesh: THREE.SkinnedMesh, grips: boolean, shell: Shell | null): THREE.BufferGeometry {
  // Also tells the skin where it hangs now, which the shorter update leaves out
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
  const { position, normal, uv } = mesh.geometry.attributes;
  const at = new Float32Array(position.count * 3);
  const facing = new Float32Array(position.count * 3);
  const { bones } = mesh.skeleton;
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const hands = bones.map((b) => {
    if (!grips || !/^hand_[lr]$/.test(b.name)) return null;
    const hand = LEVEL.clone().setPosition(b.getWorldPosition(_c));
    return { hand, back: hand.clone().invert() };
  });
  for (let i = 0; i < position.count; i++) {
    _a.fromBufferAttribute(position, i);
    _b.fromBufferAttribute(normal, i).multiplyScalar(0.01).add(_a);
    mesh.applyBoneTransform(i, _a);
    mesh.applyBoneTransform(i, _b);
    _a.applyMatrix4(mesh.matrixWorld);
    _b.applyMatrix4(mesh.matrixWorld);
    let most = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, most)) most = k;
    const bone = skinIndex.getComponent(i, most);
    const grip = hands[bone];
    if (grip) for (const v of [_a, _b]) closeOn(v, grip.hand, grip.back);
    if (shell && bones[bone].name === 'head' && _a.y > shell.from) {
      const out = _c.copy(_a).sub(shell.at).divide(shell.size).length();
      if (out > 1) {
        _b.sub(_a);
        _a.sub(shell.at).divideScalar(out).add(shell.at);
        _b.add(_a);
      }
    }
    _b.sub(_a).normalize();
    _a.toArray(at, i * 3);
    _b.toArray(facing, i * 3);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(at, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(facing, 3));
  out.setAttribute('uv', uv);
  out.setIndex(mesh.geometry.index);
  out.computeBoundingSphere();
  return out;
}

/** Puts real people in place of the plain figures that a model comes with. */
const seated = new Map<string, THREE.BufferGeometry>();

export async function seatPeople(model: VehicleModelInstance, seed: number, textures: TextureBundle): Promise<void> {
  const places: THREE.Object3D[] = [];
  model.chassisGroup.traverse((o) => o.userData.figure && places.push(o));
  let gone = false;
  const dispose = model.dispose;
  model.dispose = () => {
    gone = true;
    dispose();
  };
  for (const [i, place] of places.entries()) {
    const figure = place.userData.figure as Figure;
    const rig = await loadAndBuildHumanRig(figure.hands ? RIDERS[seed % RIDERS.length] : PASSENGERS[(seed + i) % PASSENGERS.length], textures);
    if (gone) return rig.dispose();
    const skin = rig.root.getObjectByName('person_far') as THREE.SkinnedMesh;
    // Standing, the feet are level: that is how they rest on a peg or a pedal
    rig.actions.idle.play();
    rig.mixer.setTime(0);
    rig.root.updateWorldMatrix(true, true);
    for (const side of ['l', 'r']) {
      const foot = rig.root.getObjectByName(`foot_${side}`)!;
      foot.userData.level = foot.getWorldQuaternion(new THREE.Quaternion());
    }
    const head = pose(rig, figure, figure.crank ? 0 : null);
    // Everybody of this figure on this kind of seat sits alike: bent once, and the shape is kept
    const helmet = figure.hands ? model.chassisGroup.getObjectByName('helmet') : undefined;
    let shell: Shell | null = null;
    if (helmet) {
      // Middle of the skull, a little above the joint of the neck
      helmet.position.setFromMatrixPosition(head).add(_a.set(0, figure.crank ? 0.05 : 0.03, 0.02));
      helmet.rotation.x = 0.06;
      if (!figure.crank) helmet.scale.set(1, 1.14, 1.06);
      // Inside the shells of scripts/cars/bikes.mjs: an open one of a cyclist, or a closed one
      shell = figure.crank
        ? { at: helmet.position.clone().add(_a.set(0, 0.045, 0)), size: new THREE.Vector3(0.102, 0.112, 0.142), from: helmet.position.y + 0.055 }
        : { at: helmet.position.clone(), size: new THREE.Vector3(0.116, 0.152, 0.148), from: helmet.position.y - 0.05 };
    }
    const kind = `${skin.geometry.uuid}:${JSON.stringify(figure)}:${Boolean(helmet)}:${place.matrix.elements.map((v) => v.toFixed(3)).join()}`;
    const shape = async (step: string): Promise<THREE.BufferGeometry> => {
      const known = seated.get(`${kind}:${step}`);
      if (known) return known;
      await slice();
      const made = timed('rider', () => bake(skin, figure.hands !== null, shell));
      seated.set(`${kind}:${step}`, made);
      return made;
    };
    const person = new THREE.Mesh(await shape('sits'), skin.material);
    if (gone) return rig.dispose();
    person.castShadow = person.receiveShadow = true;
    // Whoever sits on two wheels falls off when it is hit
    if (figure.hands) person.name = 'rider';
    if (figure.crank) {
      const steps: THREE.BufferGeometry[] = [];
      for (let k = 0; k < PEDAL_STEPS; k++) {
        if (!seated.has(`${kind}:${k}`)) pose(rig, figure, (k / PEDAL_STEPS) * Math.PI * 2);
        steps.push(await shape(String(k)));
      }
      if (gone) return rig.dispose();
      model.turnPedals = (angle) => {
        person.geometry = steps[(((Math.round((angle / (Math.PI * 2)) * PEDAL_STEPS) % PEDAL_STEPS) + PEDAL_STEPS) % PEDAL_STEPS)];
      };
      // The plain legs hung on the cranks' own parts
      for (const leg of model.pedals?.slice(1) ?? []) leg.visible = false;
    }
    place.removeFromParent();
    model.chassisGroup.add(person);
    rig.dispose();
  }
}
