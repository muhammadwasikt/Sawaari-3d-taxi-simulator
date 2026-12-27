import * as THREE from 'three';
import type { HumanRig } from './humanBuilder';
import { giveJaw } from './speech';

export type Clip = 'idle' | 'walk' | 'run' | 'hail' | 'sit' | 'lie' | 'kneel';
export type Side = 'l' | 'r';

interface Reach {
  target: THREE.Vector3;
  weight: number;
  wanted: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _p1 = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
/** A sheet lies along the fingers, its face towards the palm. */
const FLAT = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));

/**
 * A person who can act: blends the recorded clips by weight, and on top of them bends
 * the arms so that a hand meets a point in the world, and turns the head to look at one.
 */
export class Actor {
  readonly position = new THREE.Vector3();
  yaw = 0;
  /** Lean of the whole body, for sitting in a car that tilts. */
  tilt = new THREE.Quaternion();
  private mix = new Map<Clip, { weight: number; wanted: number }>();
  private bones: Record<string, THREE.Object3D> = {};
  private reaches: Record<Side, Reach> = {
    l: { target: new THREE.Vector3(), weight: 0, wanted: 0 },
    r: { target: new THREE.Vector3(), weight: 0, wanted: 0 },
  };
  private look: { target: THREE.Vector3; weight: number; wanted: number } = { target: new THREE.Vector3(), weight: 0, wanted: 0 };
  private clean = new Map<THREE.Object3D, THREE.Quaternion>();
  private twists: Record<Side, { now: number; wanted: number }> = { l: { now: 0, wanted: 0 }, r: { now: 0, wanted: 0 } };
  private jaw: ReturnType<typeof giveJaw> = null;
  private says = 0;
  private saysWanted = 0;
  private clock = Math.random() * 9;
  private bow = 0;
  private bowWanted = 0;
  private legTuck = 0;
  private legTuckWanted = 0;

  constructor(readonly rig: HumanRig, clip: Clip = 'idle') {
    rig.root.traverse((o) => {
      if ((o as THREE.Bone).isBone || /^(hips|spine|chest|neck|head|clavicle|arm|forearm|hand|thigh|shin|foot)/.test(o.name)) this.bones[o.name] ??= o;
    });
    for (const name of ['spine', 'chest', 'neck', 'head', 'arm_l', 'forearm_l', 'arm_r', 'forearm_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r']) {
      const bone = this.bones[name];
      if (bone) this.clean.set(bone, bone.quaternion.clone());
    }
    rig.mixer.stopAllAction();
    for (const [name, action] of Object.entries(rig.actions)) {
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(name === clip ? 1 : 0);
      action.play();
      this.mix.set(name as Clip, { weight: name === clip ? 1 : 0, wanted: name === clip ? 1 : 0 });
    }
    // The clips are driven by weight alone from here on
    rig.currentClipName = clip;
  }

  /** Which clips to blend towards; at once when `snap` is set. */
  play(weights: Partial<Record<Clip, number>>, snap = false): this {
    for (const [name, m] of this.mix) {
      m.wanted = weights[name] ?? 0;
      if (snap) m.weight = m.wanted;
    }
    return this;
  }

  place(x: number, y: number, z: number, yaw: number): this {
    this.position.set(x, y, z);
    this.yaw = yaw;
    return this;
  }

  turnTo(yaw: number, dt: number, rate = 9): this {
    let d = yaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * rate);
    return this;
  }

  /** Extends seated legs forward into a car footwell so soles stay above the floorpan. */
  seatLegs(tuck: number): this {
    this.legTuckWanted = THREE.MathUtils.clamp(tuck, 0, 1);
    return this;
  }

  /** Puts a hand on a point in the world. Without a point the arm goes back to the clip. */
  reach(side: Side, target: THREE.Vector3 | null): this {
    const r = this.reaches[side];
    r.wanted = target ? 1 : 0;
    if (target) r.target.copy(target);
    return this;
  }

  lookAt(target: THREE.Vector3 | null): this {
    this.look.wanted = target ? 1 : 0;
    if (target) this.look.target.copy(target);
    return this;
  }

  /** Turns the palm of a reaching hand upwards (1), or back down (-1). */
  palm(side: Side, up: number): this {
    this.twists[side].wanted = up;
    return this;
  }

  /** Lips and head move as in talk while this is on. */
  speak(on: boolean): this {
    if (on && !this.jaw) this.jaw = giveJaw(this.rig.root);
    this.saysWanted = on ? 1 : 0;
    return this;
  }

  /** Between thumb and fingers: where something flat is held, and how it lies there. */
  grip(side: Side, out: THREE.Object3D, past = 0): void {
    const hand = this.bones[`hand_${side}`];
    const s = side === 'l' ? 1 : -1;
    hand.localToWorld(out.position.set(s * 0.014, -0.125 - past, 0.022));
    hand.getWorldQuaternion(out.quaternion).multiply(_s.setFromRotationMatrix(FLAT));
  }

  /** Bends the upper body forward, in radians. */
  bend(angle: number): this {
    this.bowWanted = angle;
    return this;
  }

  hand(side: Side, out = new THREE.Vector3()): THREE.Vector3 {
    // A little past the wrist, in the palm
    return this.bones[`hand_${side}`].localToWorld(out.set(side === 'l' ? 0.03 : -0.03, -0.045, 0.035));
  }

  bone(name: string): THREE.Object3D | undefined {
    return this.bones[name];
  }

  update(dt: number, stride = 0): void {
    this.clock += dt;
    this.says += (this.saysWanted - this.says) * (1 - Math.exp(-12 * dt));
    // Syllables of uneven length, with short stops between words
    const t = this.clock;
    const syllable = Math.max(0, Math.sin(t * 17 + Math.sin(t * 5.3) * 1.7)) * (Math.sin(t * 2.9 + Math.sin(t * 1.1)) > -0.55 ? 1 : 0.1);
    this.jaw?.open(this.says * (0.12 + 0.88 * syllable));
    const ease = 1 - Math.exp(-9 * dt);
    let sum = 0;
    for (const m of this.mix.values()) sum += m.weight += (m.wanted - m.weight) * ease;
    for (const [name, m] of this.mix) {
      const action = this.rig.actions[name];
      action?.setEffectiveWeight(m.weight / (sum || 1));
      if (name === 'walk') action?.setEffectiveTimeScale(stride > 0 ? stride / 1.15 : 1);
    }
    // The mixer writes a bone only when its clip moves it, so what was added last time is taken off first
    for (const [bone, q] of this.clean) bone.quaternion.copy(q);
    this.rig.mixer.update(dt);
    for (const [bone, q] of this.clean) q.copy(bone.quaternion);
    const { root } = this.rig;
    root.position.copy(this.position);
    root.quaternion.setFromAxisAngle(_a.set(0, 1, 0), this.yaw).premultiply(this.tilt);

    this.bow += (this.bowWanted - this.bow) * ease;
    if (Math.abs(this.bow) > 0.003) {
      _q.setFromAxisAngle(_a.set(1, 0, 0), this.bow / 2);
      this.bones.spine?.quaternion.multiply(_q);
      this.bones.chest?.quaternion.multiply(_q);
    }
    this.legTuck += (this.legTuckWanted - this.legTuck) * ease;
    const needsTuck = this.legTuck > 0.005;
    this.look.weight += (this.look.wanted - this.look.weight) * (1 - Math.exp(-5 * dt));
    const rL = this.reaches.l;
    const rR = this.reaches.r;
    rL.weight += (rL.wanted - rL.weight) * (1 - Math.exp(-10 * dt));
    rR.weight += (rR.wanted - rR.weight) * (1 - Math.exp(-10 * dt));
    this.twists.l.now += (this.twists.l.wanted - this.twists.l.now) * (1 - Math.exp(-8 * dt));
    this.twists.r.now += (this.twists.r.wanted - this.twists.r.now) * (1 - Math.exp(-8 * dt));
    if (!needsTuck && this.look.weight <= 0.01 && rL.weight <= 0.01 && rR.weight <= 0.01) return;

    root.updateWorldMatrix(true, true);
    if (needsTuck) this.applyLegTuck(this.legTuck);
    if (this.look.weight > 0.01) this.turnHead();
    if (rL.weight > 0.01) this.bendArm('l', rL.target, rL.weight);
    if (rR.weight > 0.01) this.bendArm('r', rR.target, rR.weight);
  }

  /** Swings seated shins forward and raises knees slightly so feet clear low car floorpans. */
  private applyLegTuck(tuck: number): void {
    const { root } = this.rig;
    const thighLift = -0.22 * tuck;
    const shinForward = -0.98 * tuck;
    const ankleLift = 0.35 * tuck;
    _a.set(1, 0, 0).applyQuaternion(root.quaternion);
    for (const side of ['l', 'r'] as const) {
      const thigh = this.bones[`thigh_${side}`];
      const shin = this.bones[`shin_${side}`];
      const foot = this.bones[`foot_${side}`];
      if (thigh && thigh.parent) {
        _q.setFromAxisAngle(_a, thighLift);
        thigh.getWorldQuaternion(_p).premultiply(_q);
        thigh.parent.getWorldQuaternion(_s).invert();
        thigh.quaternion.copy(_s.multiply(_p));
        thigh.updateWorldMatrix(false, true);
      }
      if (shin && shin.parent) {
        _q.setFromAxisAngle(_a, shinForward);
        shin.getWorldQuaternion(_p).premultiply(_q);
        shin.parent.getWorldQuaternion(_s).invert();
        shin.quaternion.copy(_s.multiply(_p));
        shin.updateWorldMatrix(false, true);
      }
      if (foot && foot.parent) {
        _q.setFromAxisAngle(_a, ankleLift);
        foot.getWorldQuaternion(_p).premultiply(_q);
        foot.parent.getWorldQuaternion(_s).invert();
        foot.quaternion.copy(_s.multiply(_p));
        foot.updateWorldMatrix(false, true);
      }
    }
  }

  private turnHead(): void {
    const { head } = this.bones;
    if (!head) return;
    const { root } = this.rig;
    head.getWorldPosition(_a);
    // Where the target lies as seen from the body
    _b.copy(this.look.target).sub(_a).applyQuaternion(_q.copy(root.quaternion).invert());
    const yaw = THREE.MathUtils.clamp(Math.atan2(_b.x, _b.z), -1.15, 1.15) * this.look.weight;
    const pitch = THREE.MathUtils.clamp(-Math.atan2(_b.y, Math.hypot(_b.x, _b.z)), -0.5, 0.6) * this.look.weight + this.says * (0.045 * Math.sin(this.clock * 4.1) + 0.03 * Math.sin(this.clock * 7.7));
    for (const [bone, share] of [[this.bones.neck, 0.35], [head, 0.65]] as const) {
      if (!bone) continue;
      _q.setFromEuler(_euler.set(pitch * share, yaw * share, this.says * 0.035 * Math.sin(this.clock * 2.3) * share, 'YXZ'));
      bone.quaternion.premultiply(_q);
    }
    this.bones.neck?.updateWorldMatrix(false, true);
  }

  /** Two-bone reach: the elbow hangs down and a little out, as an arm does. */
  private bendArm(side: Side, target: THREE.Vector3, weight: number): void {
    const upper = this.bones[`arm_${side}`];
    const lower = this.bones[`forearm_${side}`];
    const hand = this.bones[`hand_${side}`];
    if (!upper || !lower || !hand) return;
    const shoulder = upper.getWorldPosition(_a);
    const elbow = lower.getWorldPosition(_b);
    const wrist = hand.getWorldPosition(_c);
    const l1 = shoulder.distanceTo(elbow);
    const l2 = elbow.distanceTo(wrist);
    const line = _d.copy(target).sub(shoulder);
    // The palm, not the wrist, has to arrive
    const reach = THREE.MathUtils.clamp(line.length() - 0.07, Math.abs(l1 - l2) + 0.03, l1 + l2 - 0.004);
    line.normalize();
    const out = _e.set(side === 'l' ? 0.45 : -0.45, 0, -0.25).applyQuaternion(this.rig.root.quaternion).add(DOWN);
    out.addScaledVector(line, -out.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), -1, 1);
    const sin = Math.sqrt(1 - cos * cos);
    const newElbow = out.multiplyScalar(l1 * sin).addScaledVector(line, l1 * cos).add(shoulder);
    const newWrist = line.multiplyScalar(reach).add(shoulder);
    this.swing(upper, elbow.sub(shoulder), _p1.copy(newElbow).sub(shoulder), weight);
    upper.updateWorldMatrix(false, true);
    lower.getWorldPosition(_b);
    hand.getWorldPosition(_c);
    this.swing(lower, _c.sub(_b), newWrist.sub(_b), weight);
    lower.updateWorldMatrix(false, true);
    // Forearm and hand share the turn about their own line, as two bones in an arm do
    const twist = this.twists[side];
    if (Math.abs(twist.now) < 0.01) return;
    lower.getWorldPosition(_b);
    const axis = hand.getWorldPosition(_c).sub(_b).normalize();
    for (const [bone, share] of [[lower, 0.45], [hand, 0.55]] as const) {
      const turn = _q.setFromAxisAngle(axis, (side === 'l' ? -1 : 1) * twist.now * share * 1.35 * weight);
      bone.getWorldQuaternion(_p).premultiply(turn);
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(_s).invert().multiply(_p));
      bone.updateWorldMatrix(false, true);
    }
  }

  private swing(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, weight: number): void {
    _q.setFromUnitVectors(from.normalize(), to.normalize());
    bone.getWorldQuaternion(_p);
    bone.parent!.getWorldQuaternion(_s).invert();
    const goal = _s.multiply(_q.multiply(_p));
    bone.quaternion.slerp(goal, weight);
  }

  dispose(): void {
    this.jaw?.dispose();
    this.rig.root.removeFromParent();
    this.rig.dispose();
  }
}
